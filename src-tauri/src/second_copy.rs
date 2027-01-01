//! The daily copy once more, in a folder the user chose (Settings, Backup): a USB drive or one
//! that is synchronised. The page gets no rights outside its own folder for that.
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// The same as KEEP.daily in src/store/backupIO.ts.
const KEEP: usize = 7;
/// Told to the page for a folder that is not there, say on a USB drive that was taken out.
const MISSING: &str = "missing";

/// Vellum's daily copies in this folder, by name. Nothing else in it is told.
#[tauri::command]
pub async fn second_copies(
    window: tauri::WebviewWindow,
    folder: PathBuf,
) -> Result<Vec<String>, String> {
    only_main(&window)?;
    off_the_page(move || names_in(&folder)).await
}

/// Puts a daily copy in the folder and deletes the oldest ones beyond the last 7.
#[tauri::command]
pub async fn save_second_copy(
    window: tauri::WebviewWindow,
    folder: PathBuf,
    name: String,
    text: String,
) -> Result<(), String> {
    only_main(&window)?;
    off_the_page(move || save(&folder, &name, &text)).await
}

fn only_main(window: &tauri::WebviewWindow) -> Result<(), String> {
    match window.label() {
        "main" => Ok(()),
        _ => Err("Only the main window makes copies".into()),
    }
}

/// A drive that has to wake up first must not hold up anything else.
async fn off_the_page<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
}

/// Exactly the name copyFileName in src/store/backup.ts gives a daily copy: no path, and no file of anybody else.
fn is_daily(name: &str) -> bool {
    name.strip_prefix("vellum-daily-")
        .and_then(|rest| rest.strip_suffix(".json"))
        .is_some_and(|stamp| {
            stamp.len() == 15
                && stamp.bytes().enumerate().all(|(i, b)| match i {
                    8 => b == b'-',
                    _ => b.is_ascii_digit(),
                })
        })
}

fn names_in(folder: &Path) -> Result<Vec<String>, String> {
    if !folder.is_absolute() {
        return Err("Not a folder".into());
    }
    if !folder.is_dir() {
        return Err(MISSING.into());
    }
    let mut names = vec![];
    for entry in fs::read_dir(folder).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if let Ok(name) = entry.file_name().into_string() {
            if is_daily(&name) && entry.file_type().is_ok_and(|t| t.is_file()) {
                names.push(name);
            }
        }
    }
    Ok(names)
}

fn save(folder: &Path, name: &str, text: &str) -> Result<(), String> {
    if !is_daily(name) {
        return Err("Not the name of a daily copy".into());
    }
    names_in(folder)?;
    // It gets its name only when it is whole: Vellum may end, or the drive go, while it writes.
    let part = folder.join("vellum-daily.part");
    let written = fs::File::create(&part)
        .and_then(|mut file| {
            file.write_all(text.as_bytes())?;
            file.sync_all()
        })
        .and_then(|()| fs::rename(&part, folder.join(name)));
    if let Err(e) = written {
        let _ = fs::remove_file(&part);
        return Err(e.to_string());
    }
    // Best effort. Those of a day after this one are from when the clock was wrong, and go first.
    let mut names = names_in(folder).unwrap_or_default();
    names.sort_by_key(|n| (n.as_str() <= name, n.clone()));
    for old in names.iter().take(names.len().saturating_sub(KEEP)) {
        let _ = fs::remove_file(folder.join(old));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::TempDir;

    fn copy(day: u32) -> String {
        format!("vellum-daily-202701{day:02}-090507.json")
    }
    fn files(dir: &TempDir) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(&dir.0)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn keeps_the_last_seven_and_no_file_of_anybody_else_is_touched() {
        let dir = TempDir::new("second");
        let others = [
            "holiday.jpg",
            "vellum-backup-2027-01-01.json",
            "vellum-daily-20200101-000000.json.bak",
            "vellum-daily-20200101-0000.json",
            "vellum-daily-2020010a-000000.json",
            "vellum-pre-import-20200101-000000.json",
        ];
        for name in others {
            std::fs::write(dir.0.join(name), "mine").unwrap();
        }
        // A folder is no copy, whatever it is called.
        std::fs::create_dir(dir.0.join("vellum-daily-20200102-000000.json")).unwrap();
        for day in 1..=9 {
            save(&dir.0, &copy(day), &format!("day {day}")).unwrap();
        }
        let mut names = names_in(&dir.0).unwrap();
        names.sort();
        assert_eq!(names, (3..=9).map(copy).collect::<Vec<_>>());
        assert_eq!(
            std::fs::read_to_string(dir.0.join(copy(9))).unwrap(),
            "day 9"
        );
        for name in others {
            assert_eq!(std::fs::read_to_string(dir.0.join(name)).unwrap(), "mine");
        }
        assert_eq!(files(&dir).len(), 7 + others.len() + 1, "{:?}", files(&dir));
    }

    #[test]
    fn copies_of_days_to_come_are_the_first_to_go() {
        let dir = TempDir::new("second-clock");
        for day in 11..=17 {
            save(&dir.0, &copy(day), "").unwrap();
        }
        save(&dir.0, &copy(2), "").unwrap();
        let names = names_in(&dir.0).unwrap();
        assert!(names.contains(&copy(2)) && !names.contains(&copy(11)));
        assert_eq!(names.len(), 7);
    }

    #[test]
    fn writes_only_under_the_name_of_a_daily_copy() {
        let dir = TempDir::new("second-name");
        for name in [
            "x.json",
            "../vellum-daily-20270101-090507.json",
            "vellum-daily-20270101-090507.json/../x.json",
            "vellum-daily-20270101-090507.exe",
            "",
        ] {
            assert!(save(&dir.0, name, "x").is_err(), "{name}");
        }
        assert!(files(&dir).is_empty());
    }

    #[test]
    fn a_folder_that_is_not_there_is_told_apart_and_not_made() {
        let dir = TempDir::new("second-gone");
        let gone = dir.0.join("usb");
        assert_eq!(names_in(&gone).unwrap_err(), MISSING);
        assert_eq!(save(&gone, &copy(1), "x").unwrap_err(), MISSING);
        assert!(!gone.exists());
        assert!(save(Path::new("relative"), &copy(1), "x").is_err());
    }

    #[test]
    fn a_copy_that_cannot_be_finished_leaves_the_others_and_nothing_half() {
        let dir = TempDir::new("second-half");
        for day in 1..=7 {
            save(&dir.0, &copy(day), "whole").unwrap();
        }
        // Its name is taken by a folder, so the last step fails.
        std::fs::create_dir(dir.0.join(copy(8))).unwrap();
        assert!(save(&dir.0, &copy(8), "new").is_err());
        assert_eq!(names_in(&dir.0).unwrap().len(), 7);
        assert!(!files(&dir).iter().any(|n| n.ends_with(".part")));
    }
}

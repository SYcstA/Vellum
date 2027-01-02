//! "Update now": downloads the installer of a newer release and lets it take over.
//! The page only says which version, how big it is and its checksum, all from GitHub's answer.

use crate::albums::{fetch_track, http, io_message, FreeTrack, Meter};
use crate::owns_windows_entries;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::{fs, process::Command};
use tauri::{AppHandle, Emitter, Manager};

const BASE_URL: &str = "https://github.com/SYcstA/Vellum/releases/download";
/// Today's is 22 MB. More than this is not Vellum.
const MOST_BYTES: u64 = 200 * 1024 * 1024;

/// The installer that was downloaded and is whole.
#[derive(Default)]
pub struct Ready(Mutex<Option<PathBuf>>);

/// Ends the running download. The page starts only one at a time.
static CANCEL: AtomicBool = AtomicBool::new(false);

/// "0.10.0" as numbers; nothing else becomes part of an address.
fn numbers(version: &str) -> Option<[u32; 3]> {
    let parts: Vec<u32> = version
        .split('.')
        .map(|n| {
            n.bytes()
                .all(|b| b.is_ascii_digit())
                .then(|| n.parse().ok())?
        })
        .collect::<Option<_>>()?;
    parts.try_into().ok()
}

fn fetch_installer(
    base: &str,
    version: &str,
    bytes: u64,
    sha256: &str,
    dir: &Path,
    cancel: &AtomicBool,
    report: &mut dyn FnMut(u64),
) -> Result<PathBuf, String> {
    if numbers(version).is_none()
        || numbers(version) <= numbers(env!("CARGO_PKG_VERSION"))
        || !(1..=MOST_BYTES).contains(&bytes)
    {
        return Err("This is not a newer version".into());
    }
    let name = format!("Vellum_{version}_x64-setup.exe");
    let file = FreeTrack {
        title: String::new(),
        file: name.clone(),
        bytes,
        sha256: sha256.into(),
    };
    fs::create_dir_all(dir).map_err(|e| io_message(&e))?;
    let (part, path) = (dir.join("update.part"), dir.join(name));
    let mut meter = Meter::new(bytes, report);
    meter.add(0);
    let url = format!("{base}/v{version}/{}", file.file);
    http::Client::new()
        .and_then(|client| fetch_track(&client, &url, &file, &part, cancel, &mut meter))
        .and_then(|()| fs::rename(&part, &path).map_err(|e| io_message(&e)))
        .inspect_err(|_| {
            let _ = fs::remove_file(&part);
        })?;
    Ok(path)
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    Ok(data.join("update"))
}

/// At start: the installer that brought this version, or one that was never run.
pub fn remove_old(app: &AppHandle) {
    if let Ok(dir) = folder(app) {
        let _ = fs::remove_dir_all(dir);
    }
}

/// A test copy gets its updates from the test, never from GitHub.
fn base(app: &AppHandle) -> Option<String> {
    if owns_windows_entries(&app.config().identifier) {
        return Some(BASE_URL.into());
    }
    std::env::var("VELLUM_TEST_UPDATES").ok()
}

/// Emits "update-progress" with the bytes that are there.
#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    version: String,
    bytes: u64,
    sha256: String,
) -> Result<(), String> {
    let base = base(&app)
        .filter(|_| !cfg!(debug_assertions))
        .ok_or("Only available in the installed app")?;
    let dir = folder(&app)?;
    CANCEL.store(false, Ordering::SeqCst);
    let sender = app.clone();
    let path = tauri::async_runtime::spawn_blocking(move || {
        let mut report = |done: u64| {
            let _ = sender.emit("update-progress", done);
        };
        fetch_installer(&base, &version, bytes, &sha256, &dir, &CANCEL, &mut report)
    })
    .await
    .map_err(|_| "Download failed")??;
    *app.state::<Ready>().0.lock().unwrap() = Some(path);
    Ok(())
}

/// The running `download_update` call then ends with "Cancelled".
#[tauri::command]
pub fn cancel_update() {
    CANCEL.store(true, Ordering::SeqCst);
}

/// Without questions, and Vellum opens again. Not a test copy: it would open on the user's own desktop.
fn arguments(installed: bool) -> Vec<&'static str> {
    let mut all = vec!["/P", "/UPDATE"];
    if installed {
        all.push("/R");
    }
    all
}

/// Starts what `download_update` brought and ends Vellum. The installer opens it again (see installer.nsh).
#[tauri::command]
pub fn run_update(app: AppHandle) -> Result<(), String> {
    let path = app.state::<Ready>().0.lock().unwrap().take();
    let path = path.ok_or("There is no update to install")?;
    Command::new(path)
        .args(arguments(owns_windows_entries(&app.config().identifier)))
        .spawn()
        .map_err(|e| format!("The installer did not start: {e}"))?;
    crate::kill_app(app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::albums::tests::{Reply, Server};
    use crate::tests::TempDir;
    use sha2::{Digest, Sha256};

    const NEWER: &str = "99.0.1";
    const FILE: &str = "v99.0.1/Vellum_99.0.1_x64-setup.exe";

    fn sha(content: &[u8]) -> String {
        format!("{:x}", Sha256::digest(content))
    }
    fn files(dir: &Path) -> usize {
        fs::read_dir(dir).map_or(0, |d| d.count())
    }

    #[test]
    fn downloads_the_installer_of_that_version_and_reports_how_far() {
        let (dir, content) = (TempDir::new("update"), vec![7u8; 300_000]);
        let server = Server::new(&[(FILE, Reply::File(content.clone()))]);
        let mut seen = Vec::new();
        let path = fetch_installer(
            &server.base,
            NEWER,
            300_000,
            &sha(&content),
            &dir.0,
            &AtomicBool::new(false),
            &mut |n| seen.push(n),
        )
        .unwrap();
        assert_eq!(path, dir.0.join("Vellum_99.0.1_x64-setup.exe"));
        assert_eq!(fs::read(&path).unwrap(), content);
        assert_eq!((seen[0], *seen.last().unwrap()), (0, 300_000));
        assert_eq!(files(&dir.0), 1);
    }

    #[test]
    fn leaves_nothing_of_a_file_that_is_not_the_announced_one() {
        let content = vec![7u8; 1000];
        for (reply, bytes, sum) in [
            (Reply::File(content.clone()), 1000, sha(b"another")),
            (Reply::File(content.clone()), 999, sha(&content)),
            (Reply::Half(content.clone()), 1000, sha(&content)),
            (Reply::Missing, 1000, sha(&content)),
        ] {
            let dir = TempDir::new("update");
            let server = Server::new(&[(FILE, reply)]);
            assert!(fetch_installer(
                &server.base,
                NEWER,
                bytes,
                &sum,
                &dir.0,
                &AtomicBool::new(false),
                &mut |_| {}
            )
            .is_err());
            assert_eq!(files(&dir.0), 0);
        }
    }

    #[test]
    fn asks_for_nothing_but_a_newer_vellum_of_a_likely_size() {
        let (dir, server) = (TempDir::new("update"), Server::new(&[]));
        let own = env!("CARGO_PKG_VERSION");
        for (version, bytes) in [
            (own, 10),
            ("0.0.1", 10),
            ("99.0", 10),
            ("99.0.1/../x", 10),
            ("", 10),
            (NEWER, 0),
            (NEWER, MOST_BYTES + 1),
        ] {
            assert!(
                fetch_installer(
                    &server.base,
                    version,
                    bytes,
                    &sha(b"x"),
                    &dir.0,
                    &AtomicBool::new(false),
                    &mut |_| {}
                )
                .is_err(),
                "{version} {bytes}"
            );
        }
        assert!(server.asked().is_empty());
    }

    #[test]
    fn a_cancelled_download_leaves_nothing() {
        let (dir, content) = (TempDir::new("update"), vec![7u8; 1000]);
        let server = Server::new(&[(FILE, Reply::File(content.clone()))]);
        let stop = AtomicBool::new(true);
        let end = fetch_installer(
            &server.base,
            NEWER,
            1000,
            &sha(&content),
            &dir.0,
            &stop,
            &mut |_| {},
        );
        assert_eq!(end.unwrap_err(), "Cancelled"); // the page knows it by this word
        assert_eq!(files(&dir.0), 0);
    }

    #[test]
    fn the_installer_updates_without_questions_and_opens_vellum_again() {
        assert_eq!(arguments(true), ["/P", "/UPDATE", "/R"]);
        assert_eq!(arguments(false), ["/P", "/UPDATE"]);
    }

    #[test]
    fn compares_versions_as_numbers() {
        assert_eq!(numbers("0.10.0"), Some([0, 10, 0]));
        assert!(numbers("0.10.0") > numbers("0.9.9"));
        for wrong in ["1.0", "1.0.0.0", "v1.0.0", "1.0.x", "1..0", "+1.0.0"] {
            assert_eq!(numbers(wrong), None, "{wrong}");
        }
    }
}

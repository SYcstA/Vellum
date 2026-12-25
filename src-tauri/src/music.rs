//! What the player shows of the user's own songs: their tags, remembered between starts,
//! and the picture chosen for an album. The user's files are only ever read.

use crate::tags;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, Metadata};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::ipc::Response;
use tauri::{AppHandle, Manager, WebviewWindow};

/// The page gets an answer this often, so a slow drive fills the list bit by bit.
const TURN: Duration = Duration::from_millis(400);
/// Above this, songs that are no longer listed are forgotten.
const MANY: usize = 20_000;
/// Of the small copy the page makes.
const MAX_COVER: usize = 1 << 20;
/// Of what is remembered. Raise it when tags.rs finds more or other text than before.
const VERSION: u32 = 1;
const UNREADABLE: &str = "This song can't be read now";

#[derive(Default)]
pub struct Music {
    /// The folders `list_audio` found songs in. Nothing else is read.
    listed: Mutex<HashSet<PathBuf>>,
    /// By path; None until it is read from disk.
    known: Mutex<Option<HashMap<String, Known>>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Known {
    bytes: u64,
    modified: u64,
    title: Option<String>,
    artist: Option<String>,
    picture: bool,
}

/// Milliseconds since 1970.
pub fn modified(file: &Metadata) -> u64 {
    let since = file
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok());
    since.map_or(0, |t| t.as_millis() as u64)
}

/// OneDrive and the like: reading such a file would download it.
fn online_only(file: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const OFFLINE: u32 = 0x1000;
        const RECALL_ON_DATA_ACCESS: u32 = 0x40_0000;
        file.file_attributes() & (OFFLINE | RECALL_ON_DATA_ACCESS) != 0
    }
    #[cfg(not(windows))]
    {
        let _ = file;
        false
    }
}

impl Music {
    pub fn list(&self, folders: impl Iterator<Item = PathBuf>) {
        self.listed.lock().unwrap().extend(folders);
    }

    /// The file behind this path if it is a song the player lists.
    fn song(&self, path: &str) -> Option<Metadata> {
        let path = Path::new(path);
        if !crate::is_audio(path) || !self.listed.lock().unwrap().contains(path.parent()?) {
            return None;
        }
        // Like the list, this does not follow links.
        fs::symlink_metadata(path)
            .ok()
            .filter(|m| m.is_file() && !online_only(m))
    }

    /// Deletes every chosen picture and what is remembered of the songs.
    fn forget(&self, store: &Path, covers: &Path) -> Result<(), String> {
        // Held, so that nobody stores the old songs once more.
        let mut known = self.known.lock().unwrap();
        *known = None;
        let images = gone(fs::remove_dir_all(covers));
        gone(fs::remove_file(store))
            .and(images)
            .map_err(|e| e.to_string())
    }

    /// The tags of the first of these songs, as many as fit in the time but at least one.
    fn tags(&self, store: &Path, paths: &[String], time: Duration) -> Vec<Option<Known>> {
        let start = Instant::now();
        let mut held = self.known.lock().unwrap();
        let known = held.get_or_insert_with(|| {
            let stored = fs::read(store).ok();
            stored
                .and_then(|b| serde_json::from_slice::<(u32, _)>(&b).ok())
                .filter(|(version, _)| *version == VERSION)
                .map_or_else(HashMap::new, |(_, songs)| songs)
        });
        let (mut found, mut new) = (Vec::new(), false);
        for path in paths {
            if !found.is_empty() && start.elapsed() >= time {
                break;
            }
            found.push(self.song(path).and_then(|file| {
                let (bytes, modified) = (file.len(), modified(&file));
                if let Some(k) = known.get(path) {
                    if (k.bytes, k.modified) == (bytes, modified) {
                        return Some(k.clone());
                    }
                }
                let t = tags::read(File::open(path).ok()?, bytes, false)?;
                let picture = t.picture.is_some();
                let song = Known {
                    bytes,
                    modified,
                    title: t.title,
                    artist: t.artist,
                    picture,
                };
                known.insert(path.clone(), song.clone());
                new = true;
                Some(song)
            }));
        }
        if new {
            if known.len() > MANY {
                let listed = self.listed.lock().unwrap();
                known.retain(|path, _| {
                    Path::new(path)
                        .parent()
                        .is_some_and(|dir| listed.contains(dir))
                });
            }
            // Without the store the next start only takes longer.
            let _ = write(
                store,
                &serde_json::to_vec(&(VERSION, &*known)).unwrap_or_default(),
            );
        }
        found
    }
}

/// All of it or nothing: a crash never leaves half a file.
fn write(to: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = to.parent() {
        fs::create_dir_all(dir)?;
    }
    let part = to.with_extension("part");
    fs::write(&part, bytes)?;
    fs::rename(part, to)
}

/// The picture in this song; empty if there is none to show.
fn picture_in(path: &Path) -> Result<Vec<u8>, String> {
    let song = File::open(path).and_then(|f| Ok((f.metadata()?.len(), f)));
    let found = song.ok().and_then(|(len, f)| tags::read(f, len, true));
    let picture = found.ok_or(UNREADABLE)?.picture;
    Ok(picture
        .filter(|p| tags::usable(p).is_ok())
        .unwrap_or_default())
}

/// An image the user picked.
fn image(path: &Path) -> Result<Vec<u8>, String> {
    let unreadable = |_| "This image can't be read";
    if fs::metadata(path).map_err(unreadable)?.len() > tags::MAX_PICTURE {
        return Err("This image is too large".into());
    }
    let bytes = fs::read(path).map_err(unreadable)?;
    tags::usable(&bytes)?;
    Ok(bytes)
}

fn cover_file(covers: &Path, album: &str) -> PathBuf {
    covers.join(format!("{:x}.webp", Sha256::digest(album)))
}

/// What was not there is deleted too.
fn gone(deleted: std::io::Result<()>) -> std::io::Result<()> {
    deleted.or_else(|e| match e.kind() {
        ErrorKind::NotFound => Ok(()),
        _ => Err(e),
    })
}

/// None takes the chosen picture away again.
fn set_cover(covers: &Path, album: &str, picture: Option<&[u8]>) -> Result<(), String> {
    let file = cover_file(covers, album);
    let done = match picture {
        Some(p) if p.len() > MAX_COVER || tags::usable(p).is_err() => {
            return Err("This image can't be used".into());
        }
        Some(p) => write(&file, p),
        None => gone(fs::remove_file(&file)),
    };
    done.map_err(|_| "Could not save the image".into())
}

/// Widget windows go through the main window's page, like for everything else.
fn from_main(window: &WebviewWindow) -> Result<AppHandle, String> {
    match window.label() {
        "main" => Ok(window.app_handle().clone()),
        _ => Err("Not allowed".into()),
    }
}

fn covers(app: &AppHandle) -> Result<PathBuf, String> {
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(data.join("covers"))
}

fn store(app: &AppHandle) -> Result<PathBuf, String> {
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    Ok(cache.join("song-tags.json"))
}

async fn work<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|e| e.to_string())?
}

/// One entry per song, null if it can't be read; ask again for the songs that are left over.
#[tauri::command]
pub async fn song_tags(
    window: WebviewWindow,
    paths: Vec<String>,
) -> Result<Vec<Option<Known>>, String> {
    let app = from_main(&window)?;
    let store = store(&app)?;
    work(move || Ok(app.state::<Music>().tags(&store, &paths, TURN))).await
}

/// The picture inside this song, or nothing. Rejects if that can't be told now.
#[tauri::command]
pub async fn song_picture(window: WebviewWindow, path: String) -> Result<Response, String> {
    let app = from_main(&window)?;
    work(move || {
        let song = app.state::<Music>().song(&path);
        song.ok_or(UNREADABLE)?;
        picture_in(Path::new(&path)).map(Response::new)
    })
    .await
}

/// The image the user picked, for the page to make the small copy from.
#[tauri::command]
pub async fn image_file(window: WebviewWindow, path: String) -> Result<Response, String> {
    from_main(&window)?;
    work(move || image(Path::new(&path)).map(Response::new)).await
}

/// The picture chosen for this album, or nothing.
#[tauri::command]
pub async fn album_cover(window: WebviewWindow, album: String) -> Result<Response, String> {
    let file = cover_file(&covers(&from_main(&window)?)?, &album);
    work(move || Ok(Response::new(fs::read(file).unwrap_or_default()))).await
}

#[tauri::command]
pub async fn set_album_cover(
    window: WebviewWindow,
    album: String,
    picture: Option<Vec<u8>>,
) -> Result<(), String> {
    let covers = covers(&from_main(&window)?)?;
    work(move || set_cover(&covers, &album, picture.as_deref())).await
}

/// For a factory reset.
#[tauri::command]
pub async fn forget_music(window: WebviewWindow) -> Result<(), String> {
    let app = from_main(&window)?;
    let (store, covers) = (store(&app)?, covers(&app)?);
    work(move || app.state::<Music>().forget(&store, &covers)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tags::tests::{mp3, png};
    use crate::tests::TempDir;

    /// A folder with these songs, listed, and a place for what is remembered.
    fn folder(songs: &[(&str, Vec<u8>)]) -> (TempDir, Music, PathBuf, Vec<String>) {
        let dir = TempDir::new("music");
        let of = dir.0.join("Album");
        fs::create_dir(&of).unwrap();
        for (name, body) in songs {
            fs::write(of.join(name), body).unwrap();
        }
        let music = Music::default();
        music.list([of.clone()].into_iter());
        let paths = songs
            .iter()
            .map(|(n, _)| of.join(n).to_str().unwrap().into())
            .collect();
        let store = dir.0.join("cache").join("tags.json");
        (dir, music, store, paths)
    }
    fn titles(found: &[Option<Known>]) -> Vec<Option<&str>> {
        found.iter().map(|k| k.as_ref()?.title.as_deref()).collect()
    }
    const LONG: Duration = Duration::from_secs(60);

    #[test]
    fn tags_are_remembered_until_the_file_changes() {
        let (_dir, music, store, paths) = folder(&[
            ("a.mp3", mp3("One", "A", Some(&png(1, 1)))),
            ("b.mp3", b"no tags".to_vec()),
        ]);
        let found = music.tags(&store, &paths, LONG);
        assert_eq!(titles(&found), [Some("One"), None]);
        assert_eq!(
            found
                .iter()
                .map(|k| k.as_ref().unwrap().picture)
                .collect::<Vec<_>>(),
            [true, false]
        );

        // The next start believes what is stored: size and time are the same.
        let stored = fs::read_to_string(&store).unwrap();
        fs::write(&store, stored.replace("One", "Stored")).unwrap();
        let next = Music::default();
        next.list([Path::new(&paths[0]).parent().unwrap().into()].into_iter());
        assert_eq!(
            titles(&next.tags(&store, &paths, LONG)),
            [Some("Stored"), None]
        );

        // Same size, later.
        let file = File::options().write(true).open(&paths[0]).unwrap();
        file.set_modified(std::time::SystemTime::now() + Duration::from_secs(9))
            .unwrap();
        assert_eq!(
            titles(&next.tags(&store, &paths, LONG)),
            [Some("One"), None]
        );
        fs::write(&paths[1], mp3("Two", "B", None)).unwrap();
        assert_eq!(
            titles(&next.tags(&store, &paths, LONG)),
            [Some("One"), Some("Two")]
        );
    }

    #[test]
    fn a_factory_reset_deletes_what_is_remembered_and_every_chosen_image() {
        let (dir, music, store, paths) = folder(&[
            ("a.mp3", mp3("One", "A", None)),
            ("b.mp3", mp3("Two", "A", None)),
        ]);
        let covers = dir.0.join("covers");
        music.forget(&store, &covers).unwrap(); // there is nothing yet
        music.tags(&store, &paths[..1], LONG);
        // The second folder was renamed since: no album leads to its image any more.
        for album in [r"D:\Mine", r"D:\Old name"] {
            set_cover(&covers, album, Some(&png(1, 1))).unwrap();
        }
        music.forget(&store, &covers).unwrap();
        assert!(!covers.exists() && !store.exists());
        // Nor does it come back from memory with the next song.
        music.tags(&store, &paths[1..], LONG);
        assert!(!fs::read_to_string(&store).unwrap().contains("a.mp3"));
        assert_eq!(fs::read(&paths[0]).unwrap(), mp3("One", "A", None));
    }

    #[test]
    fn a_damaged_store_is_made_anew() {
        let (_dir, music, store, paths) = folder(&[("a.mp3", mp3("One", "A", None))]);
        fs::create_dir(store.parent().unwrap()).unwrap();
        fs::write(&store, b"{\"half").unwrap();
        assert_eq!(titles(&music.tags(&store, &paths, LONG)), [Some("One")]);
        assert!(fs::read_to_string(&store).unwrap().contains("One"));
    }

    #[test]
    fn answers_in_time_with_at_least_one_song() {
        let songs = ["a.mp3", "b.mp3", "c.mp3"].map(|n| (n, mp3(n, "A", None)));
        let (_dir, music, store, paths) = folder(&songs);
        assert_eq!(
            titles(&music.tags(&store, &paths, Duration::ZERO)),
            [Some("a.mp3")]
        );
        assert_eq!(music.tags(&store, &paths, LONG).len(), 3);
    }

    #[test]
    fn reads_only_songs_in_the_listed_folders() {
        let song = || mp3("T", "A", Some(&png(1, 1)));
        let (dir, music, store, paths) = folder(&[("a.mp3", song()), ("a.txt", song())]);
        fs::create_dir(dir.0.join("Other")).unwrap();
        fs::write(dir.0.join("Other").join("b.mp3"), song()).unwrap();
        fs::write(dir.0.join("Album").join("cloud.mp3"), song()).unwrap();
        let out = std::process::Command::new("attrib")
            .arg("+o")
            .arg(dir.0.join("Album").join("cloud.mp3"))
            .status();
        assert!(out.unwrap().success());
        let path = |s: &str| dir.0.join(s).to_str().unwrap().to_owned();
        let asked = [
            paths[0].clone(),
            paths[1].clone(),
            path(r"Other\b.mp3"),
            path(r"Album\..\Other\b.mp3"),
            path(r"Album\cloud.mp3"),
            path(r"Album\gone.mp3"),
            String::new(),
        ];
        let found = music.tags(&store, &asked, LONG);
        assert_eq!(
            titles(&found),
            [Some("T"), None, None, None, None, None, None]
        );
        assert_eq!(found.iter().filter(|k| k.is_some()).count(), 1);
    }

    #[test]
    fn a_picture_comes_out_whole_or_not_at_all() {
        let whole = [png(2, 2), vec![7; 9000]].concat();
        let (_dir, _, _, paths) = folder(&[
            ("a.mp3", mp3("T", "A", Some(&whole))),
            ("b.mp3", mp3("T", "A", Some(&png(60_000, 60_000)))),
            ("c.mp3", b"nothing".to_vec()),
        ]);
        let of = |i: usize| picture_in(Path::new(&paths[i]));
        assert_eq!((of(0), of(1), of(2)), (Ok(whole), Ok(vec![]), Ok(vec![])));
    }

    #[test]
    fn a_song_that_can_not_be_read_now_is_asked_again() {
        let picture = png(2, 2);
        let (_dir, music, store, paths) = folder(&[
            ("a.mp3", mp3("One", "A", Some(&picture))),
            ("b.mp3", mp3("Two", "A", None)),
        ]);
        // Opens, but every read fails: another program has locked its bytes.
        let other = File::options().write(true).open(&paths[0]).unwrap();
        other.lock().unwrap();
        let found = music.tags(&store, &paths, LONG);
        assert_eq!(titles(&found), [None, Some("Two")]);
        assert_eq!(found[0], None);
        assert!(!fs::read_to_string(&store).unwrap().contains("a.mp3"));
        assert!(picture_in(Path::new(&paths[0])).is_err());
        assert!(picture_in(Path::new("gone.mp3")).is_err());

        other.unlock().unwrap();
        let found = music.tags(&store, &paths, LONG);
        assert_eq!(titles(&found), [Some("One"), Some("Two")]);
        assert_eq!(picture_in(Path::new(&paths[0])), Ok(picture));
    }

    #[test]
    fn what_another_version_remembered_is_read_again() {
        let (_dir, music, store, paths) = folder(&[("a.mp3", mp3("One", "A", None))]);
        music.tags(&store, &paths, LONG);
        let stored = fs::read_to_string(&store).unwrap();
        let older = stored.replace(&format!("[{VERSION},"), "[0,");
        fs::write(&store, older.replace("One", "Stored")).unwrap();
        let next = Music::default();
        next.list([Path::new(&paths[0]).parent().unwrap().into()].into_iter());
        assert_eq!(titles(&next.tags(&store, &paths, LONG)), [Some("One")]);
    }

    #[test]
    fn a_chosen_image_is_kept_apart_from_the_original() {
        let dir = TempDir::new("covers");
        let covers = dir.0.join("covers");
        let original = dir.0.join("me.png");
        fs::write(&original, png(3, 3)).unwrap();
        assert_eq!(image(&original), Ok(png(3, 3)));
        fs::write(dir.0.join("no.png"), b"<svg/>").unwrap();
        assert_eq!(
            image(&dir.0.join("no.png")).unwrap_err(),
            "Use a JPEG, PNG or WebP image"
        );
        assert!(image(&dir.0).is_err());

        let (one, two) = (r"D:\Mine", r"D:\Mine\Two");
        set_cover(&covers, one, Some(&png(1, 1))).unwrap();
        set_cover(&covers, two, Some(&png(2, 2))).unwrap();
        set_cover(&covers, one, Some(&png(4, 4))).unwrap();
        assert_eq!(fs::read(cover_file(&covers, one)).unwrap(), png(4, 4));
        assert!(set_cover(&covers, one, Some(b"<svg/>")).is_err());
        assert!(set_cover(
            &covers,
            one,
            Some(&[png(1, 1), vec![0; MAX_COVER]].concat())
        )
        .is_err());

        set_cover(&covers, one, None).unwrap();
        set_cover(&covers, one, None).unwrap();
        assert!(!cover_file(&covers, one).exists());
        // Two is still there, and nothing half-written.
        assert_eq!(fs::read_dir(&covers).unwrap().count(), 1);
        assert_eq!(fs::read(&original).unwrap(), png(3, 3));
    }
}

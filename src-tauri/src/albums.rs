//! Free albums: downloaded one by one into `<app data>\music\<album name>\`, where
//! `list_audio` finds them like any other folder. The list is compiled in, so the
//! page can only name an album, never a URL or a path.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

const BASE_URL: &str = "https://github.com/SYcstA/Vellum/releases/download/music-v1";

const NO_CONNECTION: &str = "No connection";
const DISK_FULL: &str = "Not enough disk space";
const DAMAGED: &str = "Download was damaged";
const CANCELLED: &str = "Cancelled";
const FAILED: &str = "Download failed";
const BUSY: &str = "Already downloading";

/// The fields of `albums.json` that matter here; the page reads the rest.
#[derive(Deserialize)]
struct FreeAlbum {
    id: String,
    name: String,
    tracks: Vec<FreeTrack>,
}

#[derive(Deserialize)]
struct FreeTrack {
    title: String,
    file: String,
    bytes: u64,
    sha256: String,
}

fn free_albums() -> &'static [FreeAlbum] {
    static ALBUMS: OnceLock<Vec<FreeAlbum>> = OnceLock::new();
    ALBUMS.get_or_init(|| {
        serde_json::from_str(include_str!("../../src/assets/albums.json"))
            .expect("albums.json is checked by a test")
    })
}

fn find(id: &str) -> Result<&'static FreeAlbum, String> {
    free_albums()
        .iter()
        .find(|a| a.id == id)
        .ok_or_else(|| "Unknown album".into())
}

/// The albums being downloaded (or deleted) right now, each with its cancel flag.
static RUNNING: Mutex<BTreeMap<String, Arc<AtomicBool>>> = Mutex::new(BTreeMap::new());

/// Holds an album in `RUNNING`, so two calls never work on the same files.
struct Slot {
    id: String,
    cancel: Arc<AtomicBool>,
}

fn claim(id: &str) -> Result<Slot, String> {
    let mut running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
    if running.contains_key(id) {
        return Err(BUSY.into());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    running.insert(id.into(), cancel.clone());
    Ok(Slot {
        id: id.into(),
        cancel,
    })
}

impl Drop for Slot {
    fn drop(&mut self) {
        let mut running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
        running.remove(&self.id);
    }
}

fn cancel(id: &str) {
    let running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(flag) = running.get(id) {
        flag.store(true, Ordering::SeqCst);
    }
}

/// `name` as one valid Windows file or folder name.
fn safe_name(name: &str) -> String {
    let name: String = name
        .chars()
        .map(|c| {
            if c.is_control() || r#"<>:"/\|?*"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    // Windows drops trailing dots and spaces by itself, so the path would not match.
    let name = name.trim_start().trim_end_matches(['.', ' ']);
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    let device = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.ends_with(|c: char| c.is_ascii_digit()));
    if name.is_empty() || device {
        format!("_{name}")
    } else {
        name.into()
    }
}

/// Where each track of `album` belongs inside `dir`, numbered to keep the album's order.
fn track_paths(album: &FreeAlbum, dir: &Path) -> Vec<PathBuf> {
    (1..)
        .zip(&album.tracks)
        .map(|(n, t)| dir.join(format!("{n:02} {}.m4a", safe_name(&t.title))))
        .collect()
}

/// The unfinished download of `path`. Not an audio extension, so never listed.
fn part_of(path: &Path) -> PathBuf {
    path.with_extension("m4a.part")
}

fn io_message(e: &std::io::Error) -> String {
    match e.kind() {
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded => DISK_FULL,
        _ => "Could not save the file",
    }
    .into()
}

fn is_complete(path: &Path, track: &FreeTrack) -> bool {
    let check = || -> std::io::Result<bool> {
        let mut file = File::open(path)?;
        if file.metadata()?.len() != track.bytes {
            return Ok(false);
        }
        let mut hash = Sha256::new();
        std::io::copy(&mut file, &mut hash)?;
        Ok(hex(hash) == track.sha256)
    };
    check().unwrap_or(false)
}

fn hex(hash: Sha256) -> String {
    format!("{:x}", hash.finalize())
}

/// Reports the first progress at once and then at most ten times a second.
struct Meter<'a> {
    done: u64,
    total: u64,
    sent: Option<Instant>,
    report: &'a mut dyn FnMut(u64, u64),
}

impl Meter<'_> {
    fn add(&mut self, bytes: u64) {
        self.done += bytes;
        if self.done == self.total
            || self
                .sent
                .is_none_or(|t| t.elapsed() >= Duration::from_millis(100))
        {
            self.sent = Some(Instant::now());
            (self.report)(self.done, self.total);
        }
    }
}

/// Download what is missing of `album` into its folder below `music`. Finished tracks
/// stay when a later one fails, so the next call goes on from there.
fn fetch_album(
    album: &FreeAlbum,
    base: &str,
    music: &Path,
    cancel: &AtomicBool,
    report: &mut dyn FnMut(u64, u64),
) -> Result<PathBuf, String> {
    let dir = music.join(safe_name(&album.name));
    fs::create_dir_all(&dir).map_err(|e| io_message(&e))?;
    let mut meter = Meter {
        done: 0,
        total: album.tracks.iter().map(|t| t.bytes).sum(),
        sent: None,
        report,
    };
    meter.add(0);
    let mut fetch_all = || -> Result<(), String> {
        let client = http::Client::new()?;
        for (track, path) in album.tracks.iter().zip(track_paths(album, &dir)) {
            if is_complete(&path, track) {
                meter.add(track.bytes);
                continue;
            }
            let part = part_of(&path);
            let url = format!("{base}/{}", track.file);
            fetch_track(&client, &url, track, &part, cancel, &mut meter)
                .and_then(|()| fs::rename(&part, &path).map_err(|e| io_message(&e)))
                .inspect_err(|_| {
                    let _ = fs::remove_file(&part);
                })?;
        }
        Ok(())
    };
    match fetch_all() {
        Ok(()) => Ok(dir),
        Err(e) => {
            // Only works while it is empty, so finished tracks are safe.
            let _ = fs::remove_dir(&dir);
            // A cancel during a dead connection is still a cancel.
            Err(if cancel.load(Ordering::SeqCst) {
                CANCELLED.into()
            } else {
                e
            })
        }
    }
}

fn fetch_track(
    client: &http::Client,
    url: &str,
    track: &FreeTrack,
    part: &Path,
    cancel: &AtomicBool,
    meter: &mut Meter,
) -> Result<(), String> {
    let mut file = File::create(part).map_err(|e| io_message(&e))?;
    // Reserve the space first: a full disk shows now, not after most of the download.
    file.set_len(track.bytes).map_err(|e| io_message(&e))?;
    if cancel.load(Ordering::SeqCst) {
        return Err(CANCELLED.into());
    }
    let mut response = client.get(url)?;
    if response.length.is_some_and(|n| n != track.bytes) {
        return Err(DAMAGED.into());
    }
    let mut hash = Sha256::new();
    let mut received = 0;
    let mut buffer = vec![0; 64 * 1024];
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err(CANCELLED.into());
        }
        let n = response.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        received += n as u64;
        if received > track.bytes {
            return Err(DAMAGED.into());
        }
        hash.update(&buffer[..n]);
        file.write_all(&buffer[..n]).map_err(|e| io_message(&e))?;
        meter.add(n as u64);
    }
    if received < track.bytes && response.length.is_some() {
        return Err(NO_CONNECTION.into());
    }
    if received != track.bytes || hex(hash) != track.sha256 {
        return Err(DAMAGED.into());
    }
    file.sync_all().map_err(|e| io_message(&e))
}

/// Remove the tracks of `album`, and its folder if nothing else is in there.
fn delete_files(album: &FreeAlbum, music: &Path) -> Result<(), String> {
    let dir = music.join(safe_name(&album.name));
    let mut result = Ok(());
    for path in track_paths(album, &dir) {
        for file in [part_of(&path), path] {
            if fs::remove_file(file).is_err_and(|e| e.kind() != ErrorKind::NotFound) {
                result = Err("Could not delete every file".into());
            }
        }
    }
    let _ = fs::remove_dir(&dir);
    result
}

/// Remove unfinished files, and folders with nothing else in them.
fn remove_parts(albums: &[FreeAlbum], music: &Path) {
    for album in albums {
        let dir = music.join(safe_name(&album.name));
        if dir.is_dir() {
            for path in track_paths(album, &dir) {
                let _ = fs::remove_file(part_of(&path));
            }
            let _ = fs::remove_dir(&dir);
        }
    }
}

fn music_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(data.join("music"))
}

/// At start: Vellum may have been quit in the middle of a download.
pub fn remove_leftovers(app: &AppHandle) {
    if let Ok(music) = music_dir(app) {
        remove_parts(free_albums(), &music);
    }
}

#[derive(Clone, Serialize)]
struct Progress<'a> {
    id: &'a str,
    done: u64,
    total: u64,
}

/// Resolves to the album's folder. Emits "album-progress" on the way.
#[tauri::command]
pub async fn download_album(app: AppHandle, id: String) -> Result<String, String> {
    let album = find(&id)?;
    let slot = claim(&id)?;
    let music = music_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        fetch_album(album, BASE_URL, &music, &slot.cancel, &mut |done, total| {
            let _ = app.emit(
                "album-progress",
                Progress {
                    id: &slot.id,
                    done,
                    total,
                },
            );
        })
    })
    .await
    .map_err(|_| FAILED)?
    .map(|dir| dir.to_string_lossy().into_owned())
}

/// The running `download_album` call then ends with "Cancelled".
#[tauri::command]
pub fn cancel_download(id: String) {
    cancel(&id);
}

#[tauri::command]
pub async fn delete_album(app: AppHandle, id: String) -> Result<(), String> {
    let album = find(&id)?;
    let slot = claim(&id)?;
    let music = music_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _slot = slot;
        delete_files(album, &music)
    })
    .await
    .map_err(|_| "Could not delete the album")?
}

/// Where the album is, or would be.
#[tauri::command]
pub fn album_folder(app: AppHandle, id: String) -> Result<String, String> {
    let dir = music_dir(&app)?.join(safe_name(&find(&id)?.name));
    Ok(dir.to_string_lossy().into_owned())
}

/// GET through WinHTTP, the HTTP client of Windows itself: its TLS, its certificates
/// and the user's proxy settings, with nothing added to the app.
mod http {
    use super::{FAILED, NO_CONNECTION};
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Networking::WinHttp::*;

    /// How long one step (connect, answer, next bytes) may take.
    const TIMEOUT_MS: i32 = if cfg!(test) { 2_000 } else { 15_000 };

    struct Handle(*mut c_void);

    impl Handle {
        fn new(raw: *mut c_void) -> Result<Self, String> {
            if raw.is_null() {
                Err(last_error())
            } else {
                Ok(Handle(raw))
            }
        }
    }

    impl Drop for Handle {
        fn drop(&mut self) {
            // SAFETY: a valid handle, owned by this value and closed only here.
            unsafe { WinHttpCloseHandle(self.0) };
        }
    }

    /// The message for the WinHTTP call that just failed on this thread.
    fn last_error() -> String {
        let code = std::io::Error::last_os_error().raw_os_error().unwrap_or(0) as u32;
        match code {
            ERROR_WINHTTP_TIMEOUT
            | ERROR_WINHTTP_NAME_NOT_RESOLVED
            | ERROR_WINHTTP_CANNOT_CONNECT
            | ERROR_WINHTTP_CONNECTION_ERROR => NO_CONNECTION,
            _ => FAILED,
        }
        .into()
    }

    fn check(ok: i32) -> Result<(), String> {
        if ok == 0 {
            Err(last_error())
        } else {
            Ok(())
        }
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    pub struct Client(Handle);

    /// Fields drop in this order: the request before its connection.
    pub struct Response {
        request: Handle,
        _connection: Handle,
        /// Content-Length, if the server sent one.
        pub length: Option<u64>,
    }

    impl Client {
        pub fn new() -> Result<Self, String> {
            let agent = wide("Vellum");
            // SAFETY: `agent` is null-terminated and outlives the call; the option
            // values are u32 and passed with their size.
            unsafe {
                let session = Handle::new(WinHttpOpen(
                    agent.as_ptr(),
                    WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                    null(),
                    null(),
                    0,
                ))?;
                check(WinHttpSetTimeouts(
                    session.0, TIMEOUT_MS, TIMEOUT_MS, TIMEOUT_MS, TIMEOUT_MS,
                ))?;
                for (option, value) in [
                    // GitHub answers with a redirect; never follow one away from https.
                    (
                        WINHTTP_OPTION_REDIRECT_POLICY,
                        WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP,
                    ),
                    (WINHTTP_OPTION_CONNECT_RETRIES, 1),
                ] {
                    check(WinHttpSetOption(
                        session.0,
                        option,
                        (&raw const value).cast(),
                        4,
                    ))?;
                }
                Ok(Client(session))
            }
        }

        /// Follows redirects; anything but 200 is an error.
        pub fn get(&self, url: &str) -> Result<Response, String> {
            let url = tauri::Url::parse(url).map_err(|_| FAILED)?;
            let host = wide(url.host_str().ok_or(FAILED)?);
            let port = url.port_or_known_default().ok_or(FAILED)?;
            let (verb, path) = (wide("GET"), wide(url.path()));
            let flags = if url.scheme() == "https" {
                WINHTTP_FLAG_SECURE
            } else {
                0
            };
            // SAFETY: all strings are null-terminated and outlive the calls, and both
            // handles are checked and live as long as the response.
            let response = unsafe {
                let connection = Handle::new(WinHttpConnect(self.0 .0, host.as_ptr(), port, 0))?;
                let request = Handle::new(WinHttpOpenRequest(
                    connection.0,
                    verb.as_ptr(),
                    path.as_ptr(),
                    null(),
                    null(),
                    null(),
                    flags,
                ))?;
                check(WinHttpSendRequest(request.0, null(), 0, null(), 0, 0, 0))?;
                check(WinHttpReceiveResponse(request.0, null_mut()))?;
                Response {
                    length: number_header(&request, WINHTTP_QUERY_CONTENT_LENGTH),
                    request,
                    _connection: connection,
                }
            };
            match number_header(&response.request, WINHTTP_QUERY_STATUS_CODE) {
                Some(200) => Ok(response),
                _ => Err(FAILED.into()),
            }
        }
    }

    fn number_header(request: &Handle, header: u32) -> Option<u64> {
        let (mut value, mut size) = (0u32, 4u32);
        // SAFETY: FLAG_NUMBER writes one u32, which `value` has room for.
        let ok = unsafe {
            WinHttpQueryHeaders(
                request.0,
                header | WINHTTP_QUERY_FLAG_NUMBER,
                null(),
                (&raw mut value).cast(),
                &mut size,
                null_mut(),
            )
        };
        (ok != 0).then_some(value.into())
    }

    impl Response {
        /// The next bytes as soon as there are any; 0 at the end.
        pub fn read(&mut self, buffer: &mut [u8]) -> Result<usize, String> {
            let (mut ready, mut read) = (0u32, 0u32);
            // SAFETY: at most `buffer.len()` bytes are written into `buffer`.
            unsafe {
                check(WinHttpQueryDataAvailable(self.request.0, &mut ready))?;
                if ready == 0 {
                    return Ok(0);
                }
                let most = ready.min(buffer.len() as u32);
                check(WinHttpReadData(
                    self.request.0,
                    buffer.as_mut_ptr().cast(),
                    most,
                    &mut read,
                ))?;
            }
            Ok(read as usize)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::TempDir;
    use std::io::{BufRead, BufReader};
    use std::net::{TcpListener, TcpStream};

    #[derive(Clone)]
    enum Reply {
        File(Vec<u8>),
        /// Promises the whole file, sends half and closes the connection.
        Half(Vec<u8>),
        /// Promises the whole file, sends half and then nothing more.
        Stall(Vec<u8>),
        /// No Content-Length: the end of the connection is the end of the file.
        NoLength(Vec<u8>),
        Redirect(&'static str),
        Missing,
    }

    /// A tiny HTTP server; every path without a reply is a 404.
    struct Server {
        base: String,
        asked: Arc<Mutex<Vec<String>>>,
    }

    impl Server {
        fn new(replies: &[(&'static str, Reply)]) -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let base = format!("http://{}/music", listener.local_addr().unwrap());
            let asked = Arc::new(Mutex::new(Vec::new()));
            let (replies, log) = (replies.to_vec(), asked.clone());
            std::thread::spawn(move || {
                for stream in listener.incoming().map_while(Result::ok) {
                    let (replies, log) = (replies.clone(), log.clone());
                    std::thread::spawn(move || answer(stream, &replies, &log));
                }
            });
            Server { base, asked }
        }

        fn asked(&self) -> Vec<String> {
            self.asked.lock().unwrap().clone()
        }
    }

    fn answer(mut stream: TcpStream, replies: &[(&'static str, Reply)], log: &Mutex<Vec<String>>) {
        let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
        let first = lines.next().unwrap().unwrap();
        while lines.next().is_some_and(|l| l.is_ok_and(|l| !l.is_empty())) {}
        let path = first.split(' ').nth(1).unwrap().to_string();
        let file = path.strip_prefix("/music/").unwrap_or(&path).to_string();
        let reply = replies
            .iter()
            .find(|(name, _)| *name == file)
            .map_or(Reply::Missing, |(_, r)| r.clone());
        log.lock().unwrap().push(file);
        let head = |status: &str, rest: String| {
            format!("HTTP/1.1 {status}\r\nConnection: close\r\n{rest}\r\n").into_bytes()
        };
        let ok = |len: usize| head("200 OK", format!("Content-Length: {len}\r\n"));
        // The client may hang up first (cancel), so write errors are fine.
        let _ = match reply {
            Reply::File(b) => stream.write_all(&[ok(b.len()), b].concat()),
            Reply::Half(b) => stream.write_all(&[&ok(b.len()), &b[..b.len() / 2]].concat()),
            Reply::Stall(b) => {
                let _ = stream.write_all(&[&ok(b.len()), &b[..b.len() / 2]].concat());
                std::thread::sleep(Duration::from_secs(20));
                Ok(())
            }
            Reply::NoLength(b) => stream.write_all(&[head("200 OK", String::new()), b].concat()),
            Reply::Redirect(to) => stream.write_all(&head(
                "302 Found",
                format!("Location: {to}\r\nContent-Length: 0\r\n"),
            )),
            Reply::Missing => {
                stream.write_all(&head("404 Not Found", "Content-Length: 0\r\n".into()))
            }
        };
    }

    fn data(seed: u8, len: usize) -> Vec<u8> {
        (0..len).map(|i| (i % 251) as u8 ^ seed).collect()
    }

    fn track(title: &str, file: &str, content: &[u8]) -> FreeTrack {
        FreeTrack {
            title: title.into(),
            file: file.into(),
            bytes: content.len() as u64,
            sha256: format!("{:x}", Sha256::digest(content)),
        }
    }

    fn album(tracks: Vec<FreeTrack>) -> FreeAlbum {
        FreeAlbum {
            id: "test".into(),
            name: "Test Album".into(),
            tracks,
        }
    }

    fn fetch(album: &FreeAlbum, server: &Server, music: &Path) -> Result<PathBuf, String> {
        fetch_album(
            album,
            &server.base,
            music,
            &AtomicBool::new(false),
            &mut |_, _| {},
        )
    }

    /// Every file and folder below `dir`, relative and sorted.
    fn tree(dir: &Path) -> Vec<String> {
        fn walk(dir: &Path, root: &Path, out: &mut Vec<String>) {
            for entry in fs::read_dir(dir).unwrap().map(Result::unwrap) {
                let path = entry.path();
                let rel = path.strip_prefix(root).unwrap().to_str().unwrap();
                out.push(rel.replace('\\', "/"));
                if path.is_dir() {
                    walk(&path, root, out);
                }
            }
        }
        let mut out = Vec::new();
        walk(dir, dir, &mut out);
        out.sort();
        out
    }

    #[test]
    fn sha256_is_the_standard_one() {
        assert_eq!(
            track("", "", b"abc").sha256,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn downloads_a_whole_album_in_order() {
        let (a, b) = (data(1, 300_000), data(2, 10));
        let server = Server::new(&[
            ("a.m4a", Reply::File(a.clone())),
            ("b.m4a", Reply::File(b.clone())),
        ]);
        let dir = TempDir::new("dl-ok");
        let album = album(vec![
            track("First", "a.m4a", &a),
            track("Second", "b.m4a", &b),
        ]);
        let mut seen = Vec::new();

        let folder = fetch_album(
            &album,
            &server.base,
            &dir.0.join("music"),
            &AtomicBool::new(false),
            &mut |done, total| seen.push((done, total)),
        );

        assert_eq!(folder, Ok(dir.0.join("music").join("Test Album")));
        assert_eq!(
            tree(&dir.0.join("music")),
            [
                "Test Album",
                "Test Album/01 First.m4a",
                "Test Album/02 Second.m4a"
            ]
        );
        let folder = folder.unwrap();
        assert_eq!(fs::read(folder.join("01 First.m4a")).unwrap(), a);
        assert_eq!(fs::read(folder.join("02 Second.m4a")).unwrap(), b);
        assert_eq!(seen.first(), Some(&(0, 300_010)));
        assert_eq!(seen.last(), Some(&(300_010, 300_010)));
        assert!(seen.is_sorted(), "{seen:?}");
    }

    /// Needs the internet: cargo test -- --ignored
    #[test]
    #[ignore]
    fn downloads_from_a_real_github_release() {
        let dir = TempDir::new("albums-github");
        let real = album(vec![FreeTrack {
            title: "Setup".into(),
            file: "Vellum_0.3.0_x64-setup.exe".into(),
            bytes: 4_155_272,
            sha256: "0256d1fc66d1e878ed564725fc6f543b2b6a33029f4e3bc60d0f3ce4bca8c110".into(),
        }]);
        let release = "https://github.com/SYcstA/Vellum/releases/download/v0.3.0/";
        let folder = fetch_album(&real, release, &dir.0, &AtomicBool::new(false), &mut |_, _| {});
        assert_eq!(tree(&dir.0), ["Test Album", "Test Album/01 Setup.m4a"]);
        assert_eq!(folder, Ok(dir.0.join("Test Album")));
    }

    #[test]
    fn progress_is_throttled() {
        let a = data(1, 8_000_000);
        let server = Server::new(&[("a.m4a", Reply::File(a.clone()))]);
        let dir = TempDir::new("dl-throttle");
        let started = Instant::now();
        let mut calls = 0;

        let result = fetch_album(
            &album(vec![track("A", "a.m4a", &a)]),
            &server.base,
            &dir.0,
            &AtomicBool::new(false),
            &mut |_, _| calls += 1,
        );

        assert!(result.is_ok(), "{result:?}");
        let most = started.elapsed().as_millis() / 100 + 2;
        assert!((2..=most).contains(&calls), "{calls} calls, at most {most}");
    }

    #[test]
    fn follows_a_redirect() {
        let a = data(3, 1000);
        let server = Server::new(&[
            ("a.m4a", Reply::Redirect("/music/elsewhere")),
            ("elsewhere", Reply::File(a.clone())),
        ]);
        let dir = TempDir::new("dl-redirect");

        let folder = fetch(&album(vec![track("A", "a.m4a", &a)]), &server, &dir.0);

        assert_eq!(fs::read(folder.unwrap().join("01 A.m4a")).unwrap(), a);
        assert_eq!(server.asked(), ["a.m4a", "elsewhere"]);
    }

    /// One track that must fail with `message` and leave no trace.
    fn assert_fails(tag: &str, reply: Reply, wanted: &[u8], message: &str) {
        let server = Server::new(&[("a.m4a", reply)]);
        let dir = TempDir::new(tag);
        let result = fetch(&album(vec![track("A", "a.m4a", wanted)]), &server, &dir.0);
        assert_eq!(result, Err(message.to_string()));
        assert_eq!(tree(&dir.0), [""; 0]);
        assert_eq!(server.asked(), ["a.m4a"]);
    }

    #[test]
    fn wrong_content_is_damaged() {
        let sent = Reply::File(data(9, 5000));
        assert_fails("dl-hash", sent, &data(1, 5000), "Download was damaged");
    }

    #[test]
    fn wrong_size_is_damaged() {
        for len in [4999, 5001] {
            let sent = Reply::File(data(1, len));
            assert_fails("dl-size", sent, &data(1, 5000), "Download was damaged");
        }
    }

    #[test]
    fn a_file_without_a_stated_size_is_checked_too() {
        let a = data(1, 5000);
        for len in [4999, 5001] {
            let sent = Reply::NoLength(data(1, len));
            assert_fails("dl-nolength", sent, &a, "Download was damaged");
        }
        let server = Server::new(&[("a.m4a", Reply::NoLength(a.clone()))]);
        let dir = TempDir::new("dl-nolength-ok");
        let folder = fetch(&album(vec![track("A", "a.m4a", &a)]), &server, &dir.0);
        assert_eq!(fs::read(folder.unwrap().join("01 A.m4a")).unwrap(), a);
    }

    #[test]
    fn a_cut_connection_is_no_connection() {
        let a = data(1, 200_000);
        assert_fails("dl-cut", Reply::Half(a.clone()), &a, "No connection");
    }

    #[test]
    fn a_silent_server_is_no_connection() {
        let a = data(1, 200_000);
        assert_fails("dl-stall", Reply::Stall(a.clone()), &a, "No connection");
    }

    #[test]
    fn a_missing_file_is_a_generic_failure() {
        assert_fails("dl-404", Reply::Missing, &data(1, 10), "Download failed");
    }

    #[test]
    fn nobody_listening_is_no_connection() {
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let server = Server {
            base: format!("http://127.0.0.1:{port}"),
            asked: Arc::default(),
        };
        let dir = TempDir::new("dl-refused");
        let result = fetch(&album(vec![track("A", "a.m4a", b"x")]), &server, &dir.0);
        assert_eq!(result, Err("No connection".to_string()));
        assert_eq!(tree(&dir.0), [""; 0]);
    }

    /// The space is reserved before anything is downloaded, so 8 TB fails at once.
    #[test]
    fn a_full_disk_is_reported_before_downloading() {
        let server = Server::new(&[]);
        let dir = TempDir::new("dl-full");
        let mut huge = track("A", "a.m4a", b"x");
        huge.bytes = 1 << 43;
        let result = fetch(&album(vec![huge]), &server, &dir.0);
        assert_eq!(result, Err("Not enough disk space".to_string()));
        assert_eq!(tree(&dir.0), [""; 0]);
        assert_eq!(server.asked(), [""; 0]);
    }

    #[test]
    fn cancel_stops_and_leaves_nothing() {
        // The whole file comes, so only the cancel can stop it.
        let a = data(1, 4_000_000);
        let server = Server::new(&[("a.m4a", Reply::File(a.clone()))]);
        let dir = TempDir::new("dl-cancel");
        let cancel = AtomicBool::new(false);

        let result = fetch_album(
            &album(vec![track("A", "a.m4a", &a)]),
            &server.base,
            &dir.0,
            &cancel,
            &mut |done, _| cancel.store(done > 0, Ordering::SeqCst),
        );

        assert_eq!(result, Err("Cancelled".to_string()));
        assert_eq!(tree(&dir.0), [""; 0]);
    }

    #[test]
    fn cancel_wins_over_a_dead_connection() {
        let a = data(1, 200_000);
        let server = Server::new(&[("a.m4a", Reply::Stall(a.clone()))]);
        let dir = TempDir::new("dl-cancel-stall");
        let cancel = Arc::new(AtomicBool::new(false));
        let flag = cancel.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(300));
            flag.store(true, Ordering::SeqCst);
        });
        let album = album(vec![track("A", "a.m4a", &a)]);
        let result = fetch_album(&album, &server.base, &dir.0, &cancel, &mut |_, _| {});
        assert_eq!(result, Err("Cancelled".to_string()));
        assert_eq!(tree(&dir.0), [""; 0]);
    }

    #[test]
    fn retry_only_fetches_what_is_missing_or_damaged() {
        let (a, b, c) = (data(1, 5000), data(2, 6000), data(3, 7000));
        let album = album(vec![
            track("A", "a.m4a", &a),
            track("B", "b.m4a", &b),
            track("C", "c.m4a", &c),
        ]);
        let dir = TempDir::new("dl-resume");

        let broken = Server::new(&[
            ("a.m4a", Reply::File(a.clone())),
            ("b.m4a", Reply::Half(b.clone())),
        ]);
        assert_eq!(
            fetch(&album, &broken, &dir.0),
            Err("No connection".to_string())
        );
        assert_eq!(tree(&dir.0), ["Test Album", "Test Album/01 A.m4a"]);

        // Same size, other content: must be fetched again.
        fs::write(dir.0.join("Test Album").join("03 C.m4a"), data(9, 7000)).unwrap();
        let good = Server::new(&[
            ("b.m4a", Reply::File(b.clone())),
            ("c.m4a", Reply::File(c.clone())),
        ]);
        let mut seen = Vec::new();
        let result = fetch_album(
            &album,
            &good.base,
            &dir.0,
            &AtomicBool::new(false),
            &mut |done, _| seen.push(done),
        );
        assert!(result.is_ok(), "{result:?}");
        assert_eq!(good.asked(), ["b.m4a", "c.m4a"]);
        assert_eq!(
            fs::read(dir.0.join("Test Album").join("01 A.m4a")).unwrap(),
            a
        );
        assert_eq!(
            fs::read(dir.0.join("Test Album").join("03 C.m4a")).unwrap(),
            c
        );
        assert_eq!(seen.last(), Some(&18_000));
    }

    #[test]
    fn names_are_safe_on_windows() {
        for (name, safe) in [
            ("Plain name", "Plain name"),
            (r#"a<b>c:d"e/f\g|h?i*j"#, "a_b_c_d_e_f_g_h_i_j"),
            ("tab\tand\nline", "tab_and_line"),
            ("dots... ", "dots"),
            ("..", "_"),
            ("", "_"),
            ("CON", "_CON"),
            ("nul.txt", "_nul.txt"),
            ("com1", "_com1"),
            ("Console", "Console"),
        ] {
            assert_eq!(safe_name(name), safe, "{name:?}");
        }
    }

    #[test]
    fn a_title_windows_forbids_is_stored_safely() {
        let a = data(1, 100);
        let server = Server::new(&[("a.m4a", Reply::File(a.clone()))]);
        let dir = TempDir::new("dl-name");
        let mut album = album(vec![track(r"..\What? A/B: <1>", "a.m4a", &a)]);
        album.name = "../Jazz: Late?".into();
        assert!(fetch(&album, &server, &dir.0).is_ok());
        assert_eq!(
            tree(&dir.0),
            [".._Jazz_ Late_", ".._Jazz_ Late_/01 .._What_ A_B_ _1_.m4a"]
        );
    }

    #[test]
    fn the_folder_is_a_normal_album_once_a_track_is_complete() {
        let (a, b) = (data(1, 100), data(2, 100));
        let server = Server::new(&[("a.m4a", Reply::File(a.clone()))]);
        let dir = TempDir::new("dl-list");
        let album = album(vec![track("A", "a.m4a", &a), track("B", "b.m4a", &b)]);
        fs::create_dir(dir.0.join("Test Album")).unwrap();
        fs::write(dir.0.join("Test Album").join("01 A.m4a.part"), b"half").unwrap();
        assert!(crate::scan_audio(&dir.0).unwrap().is_empty());

        assert_eq!(
            fetch(&album, &server, &dir.0),
            Err("Download failed".to_string())
        );

        let found = crate::scan_audio(&dir.0).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "Test Album");
        assert_eq!(found[0].tracks.len(), 1);
        assert_eq!(found[0].tracks[0].name, "01 A");
    }

    #[test]
    fn delete_leaves_other_files_alone() {
        let album = album(vec![track("A", "a.m4a", b"a"), track("B", "b.m4a", b"b")]);
        let dir = TempDir::new("dl-delete");
        let folder = dir.0.join("Test Album");
        let fill = || {
            fs::create_dir_all(&folder).unwrap();
            for name in ["01 A.m4a", "02 B.m4a.part"] {
                fs::write(folder.join(name), b"x").unwrap();
            }
        };

        fill();
        fs::write(folder.join("mine.mp3"), b"x").unwrap();
        assert_eq!(delete_files(&album, &dir.0), Ok(()));
        assert_eq!(tree(&dir.0), ["Test Album", "Test Album/mine.mp3"]);

        fs::remove_file(folder.join("mine.mp3")).unwrap();
        fill();
        assert_eq!(delete_files(&album, &dir.0), Ok(()));
        assert_eq!(tree(&dir.0), [""; 0]);
        // Nothing there any more: still fine.
        assert_eq!(delete_files(&album, &dir.0), Ok(()));
    }

    #[test]
    fn leftovers_of_a_killed_download_are_removed() {
        let dir = TempDir::new("dl-leftover");
        let (kept, gone) = (dir.0.join("Test Album"), dir.0.join("Other"));
        for folder in [&kept, &gone] {
            fs::create_dir(folder).unwrap();
            fs::write(folder.join("02 B.m4a.part"), b"x").unwrap();
        }
        fs::write(kept.join("01 A.m4a"), b"x").unwrap();
        let tracks = || vec![track("A", "a.m4a", b"a"), track("B", "b.m4a", b"b")];
        let mut other = album(tracks());
        other.name = "Other".into();

        remove_parts(&[album(tracks()), other], &dir.0);

        assert_eq!(tree(&dir.0), ["Test Album", "Test Album/01 A.m4a"]);
    }

    #[test]
    fn one_download_per_album_at_a_time() {
        let first = claim("one").unwrap();
        assert_eq!(claim("one").err(), Some("Already downloading".to_string()));
        let other = claim("two").unwrap();

        cancel("one");
        cancel("not running");
        assert!(first.cancel.load(Ordering::SeqCst));
        assert!(!other.cancel.load(Ordering::SeqCst));

        drop(first);
        let again = claim("one").unwrap();
        assert!(!again.cancel.load(Ordering::SeqCst));
    }

    #[test]
    fn a_full_disk_has_its_own_message() {
        let message = |code| io_message(&std::io::Error::from_raw_os_error(code));
        assert_eq!(message(112), "Not enough disk space"); // ERROR_DISK_FULL
        assert_eq!(message(39), "Not enough disk space"); // ERROR_HANDLE_DISK_FULL
        assert_eq!(message(5), "Could not save the file"); // ERROR_ACCESS_DENIED
    }

    #[test]
    fn the_real_list_gives_every_track_its_own_path() {
        assert!(find("lofi").is_ok());
        assert_eq!(find("../lofi").err(), Some("Unknown album".to_string()));
        let mut paths = Vec::new();
        for album in free_albums() {
            assert!(!album.tracks.is_empty(), "{}", album.name);
            assert_eq!(safe_name(&album.name), album.name);
            let found = track_paths(album, Path::new(&album.name));
            assert_eq!(found.len(), album.tracks.len());
            paths.extend(found);
        }
        let count = paths.len();
        paths.sort();
        paths.dedup();
        assert_eq!(paths.len(), count);
    }
}

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import albums from "../assets/albums.json";
import released from "../assets/released-songs.json";

export type AlbumTrack = { title: string; artist: string; file: string; bytes: number; sha256: string; licence: "Public domain" | "CC0" | "CC BY 2.5" | "CC BY 3.0" | "CC BY 4.0"; source: string };
export type FreeAlbum = { id: string; name: string; artist: string; tracks: AlbumTrack[] };

/** What a song is called and who to credit for it. */
export type SongInfo = Pick<AlbumTrack, "title" | "artist" | "licence" | "source">;

/** The albums to download. Rust compiles in the same file (src-tauri/src/albums.rs). */
export const FREE_ALBUMS = albums as FreeAlbum[];
/** Every song that was ever in the list, by album id: one that left it may still be on disk. Kept by scripts/albums.mjs. */
export const RELEASED = released as Record<string, SongInfo[]>;

export const LICENCE_URLS: Record<AlbumTrack["licence"], string> = {
  "Public domain": "https://creativecommons.org/publicdomain/mark/1.0/",
  "CC0": "https://creativecommons.org/publicdomain/zero/1.0/",
  "CC BY 2.5": "https://creativecommons.org/licenses/by/2.5/",
  "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
  "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
};

/** What the lists call a free song: classical ones "Bach: Prelude No. 1 in C major", any other by its title alone.
 *  Only for the eye. The title itself is the file name, and what downloads, boxes and stars go by. */
export function songName({ title, artist }: { title: string; artist: string }): string {
  const composer = /composer .*?(\S+)$/.exec(artist)?.[1];
  if (!composer || title.startsWith(`${composer}: `)) return title;
  return `${composer}: ${title.replace(/^Well-Tempered Clavier I: |, BWV \d+$| \(.*\)$/g, "").replace(": ", ", ")}`;
}

export const totalBytes = (songs: { bytes: number }[]): number => songs.reduce((sum, t) => sum + t.bytes, 0);
export const albumBytes = (a: FreeAlbum): number => totalBytes(a.tracks);

/** Whether Rust calls the file of this song `name`. The number is its place in the list of the day it came. */
const isFileOf = (title: string, name: string) => {
  const safe = title.replace(/[<>:"/\\|?*]/g, "_").replace(/[. ]+$/, "").toLowerCase();
  return [name, name.replace(/^\d{2,} /, "")].some((n) => n.toLowerCase() === safe);
};

/** What Vellum knows about a downloaded song, going by its folder and file name. Nothing about any other file. */
export const freeTrack = (album: string, name: string): SongInfo | undefined => {
  const free = FREE_ALBUMS.find((a) => a.name === album);
  return free && [...free.tracks, ...(RELEASED[free.id] ?? [])].find((t) => isFileOf(t.title, name));
};

/** Where a downloaded song stands in its album's list; one that is not in it comes last. */
export const listPlace = (album: string, name: string): number => {
  const at = FREE_ALBUMS.find((a) => a.name === album)?.tracks.findIndex((t) => isFileOf(t.title, name)) ?? 0;
  return at < 0 ? Number.MAX_SAFE_INTEGER : at;
};

export type SongState = "here" | "missing" | "queued" | "loading" | "failed";
export type AlbumSong = {
  title: string; bytes: number; state: SongState;
  /** What the lists show instead of the title, and under it: only the user's own songs have an artist there. */
  name: string; artist?: string;
  /** The file, once there is one: what plays, and what box and star go by. */
  path?: string;
  /** Why it failed. */
  message?: string;
  /** Still in the list, so it can be downloaded. */
  listed: boolean;
  /** Downloaded by Vellum, so it may delete it. */
  ours: boolean;
};
type SongFile = { name: string; path: string; bytes: number };
type SongWork = Record<string, { state: "queued" | "loading" | "failed" | "done"; message: string }>;

/** The songs of a free album in list order, then files that are not in the list (any more).
 *  A file of another size is damaged or an older version: it plays, and it is "missing" so it can be fetched. */
export function albumSongs(album: FreeAlbum, files: SongFile[], work: SongWork = {}): AlbumSong[] {
  const rest = new Set(files);
  const listed = album.tracks.map(({ title, artist, bytes }): AlbumSong => {
    const file = files.find((f) => isFileOf(title, f.name));
    if (file) rest.delete(file);
    const now = work[title];
    const state = now && now.state !== "done" ? now.state : file?.bytes === bytes ? "here" : "missing";
    return { title, name: songName({ title, artist }), bytes, state, path: file?.path, message: now?.message || undefined, listed: true, ours: true };
  });
  return [...listed, ...[...rest].map((f): AlbumSong => {
    const known = freeTrack(album.name, f.name);
    return { title: known?.title ?? f.name, name: known ? songName(known) : f.name, bytes: f.bytes, state: "here", path: f.path, listed: false, ours: !!known };
  })];
}

/** Whether songs of this free album lie in `folder`. */
export const hasSongs = (album: string, folder: string): Promise<boolean> =>
  invoke<{ path: string; tracks: SongFile[] }[]>("list_audio", { folder })
    .then((found) => found.some((a) => a.path === folder && a.tracks.some((t) => freeTrack(album, t.name))), () => false);

/** Resolves to the album's folder, also when the song is there already. Rejects with a short
 *  message (a plain string), after an abort with "Cancelled". One song per album at a time. */
export async function downloadSong(id: string, title: string, onProgress: (done: number) => void, signal: AbortSignal): Promise<string> {
  const unlisten = await listen<{ id: string; title: string; done: number }>("album-progress", ({ payload }) => {
    if (payload.id === id && payload.title === title) onProgress(payload.done);
  });
  const cancel = () => { invoke("cancel_download", { id }).catch((err) => console.error("Cancelling failed:", err)); };
  signal.addEventListener("abort", cancel);
  try {
    if (signal.aborted) throw "Cancelled";
    return await invoke<string>("download_song", { id, title });
  } finally {
    signal.removeEventListener("abort", cancel);
    unlisten();
  }
}

/** Deletes these songs, or all of the album. Any other file in its folder stays. */
export const removeSongs = (id: string, titles?: string[]): Promise<void> => invoke("remove_songs", { id, titles: titles ?? null });

/** Where the album is, or would be. */
export const albumFolder = (id: string): Promise<string> => invoke("album_folder", { id });

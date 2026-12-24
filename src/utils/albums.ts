import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import albums from "../assets/albums.json";

export type AlbumTrack = { title: string; artist: string; file: string; bytes: number; sha256: string; licence: "CC0" | "CC BY 4.0"; source: string };
export type FreeAlbum = { id: string; name: string; artist: string; tracks: AlbumTrack[] };

/** The albums to download. Rust compiles in the same file (src-tauri/src/albums.rs). */
export const FREE_ALBUMS = albums as FreeAlbum[];

export const albumBytes = (a: FreeAlbum): number => a.tracks.reduce((sum, t) => sum + t.bytes, 0);

export const creditLine = (t: AlbumTrack): string => `"${t.title}" by ${t.artist}, ${t.licence}, ${t.source}`;

/** Resolves to the album's folder; rejects with a short message (a plain string).
 *  After a failure, calling it again only fetches the tracks that are missing. */
export async function downloadAlbum(id: string, onProgress: (done: number, total: number) => void): Promise<string> {
  const unlisten = await listen<{ id: string; done: number; total: number }>("album-progress", ({ payload }) => {
    if (payload.id === id) onProgress(payload.done, payload.total);
  });
  try {
    return await invoke<string>("download_album", { id });
  } finally {
    unlisten();
  }
}

/** The running downloadAlbum call then rejects with "Cancelled". */
export const cancelDownload = (id: string): Promise<void> => invoke("cancel_download", { id });

/** Removes only the album's own files; anything else in its folder stays. */
export const deleteAlbum = (id: string): Promise<void> => invoke("delete_album", { id });

/** Where the album is, or would be. */
export const albumFolder = (id: string): Promise<string> => invoke("album_folder", { id });

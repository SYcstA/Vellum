import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { smallCopy } from "../utils/picture";
import * as engine from "../utils/soundEngine";
import { shared } from "./shared";
import { useAlbumStore } from "./useAlbumStore";
import { useSoundStore, type Track } from "./useSoundStore";

/** `of`: the version of the file it was read from. */
type Known = { title: string | null; artist: string | null; picture: boolean; of: string };
interface TagStore {
  /** By path: what stands in the user's own songs, as far as it is read. */
  songs: Record<string, Known>;
  /** By path: the user's own albums, as far as one was shown. `from`: see firstPicture; undefined if that could not be read now. */
  albums: Record<string, { url?: string; chosen: boolean; from?: string }>;
  /** The picture in the song that plays. */
  player: { url?: string; from?: string };
  /** Reads the tags of the user's own songs that are new, have changed, or could not be read the last time. */
  read: () => Promise<void>;
  /** These two bring the pictures in line with the tags; call them again when those change. */
  showAlbum: (album: string) => Promise<void>;
  showSong: (path: string | null) => Promise<void>;
  /** Keeps a small copy of this image for the album. Rejects with a message. */
  choose: (album: string, file: string) => Promise<void>;
  /** Deletes that copy. */
  reset: (album: string) => Promise<void>;
  /** For a factory reset: deletes all of them, and what Vellum remembers of the songs. */
  forget: () => Promise<void>;
}

const PER_CALL = 500;
/** An album in which this many pictures are broken has none. */
const TRIES = 5;

const version = (t: Track) => `${t.bytes} ${t.modified}`;
/** Which song an album takes its picture from, and in which version; "" is none. */
export const firstPicture = (paths: (string | undefined)[], songs: TagStore["songs"]): string => {
  const path = paths.find((p) => p !== undefined && songs[p]?.picture);
  return path === undefined ? "" : `${path} ${songs[path].of}`;
};

const inSong = (path: string) => invoke<ArrayBuffer>("song_picture", { path });
/** The first picture that works, with its `from`. Without one, `from` stays undefined if a song could not be read now. */
async function pictureOf(paths: string[], from: string): Promise<{ url?: string; from?: string }> {
  let unread = false;
  for (const path of paths) {
    const bytes = await inSong(path).catch(() => { unread = true; });
    const small = bytes?.byteLength ? await smallCopy(bytes).catch(() => undefined) : undefined;
    if (small) return { url: URL.createObjectURL(small), from };
  }
  return { from: unread ? undefined : from };
}

export const useTagStore = shared("useTagStore", () => create<TagStore>()((set, get) => {
  let reading = false;
  /** Songs that could not be read; left alone until the next `read`, or until they play. */
  const failed = new Set<string>();
  /** Albums come one after another: a picture takes memory while it is made small. */
  let line: Promise<unknown> = Promise.resolve();
  const inLine = (job: () => Promise<void>) => {
    const done = line.then(job);
    line = done.catch(() => {});
    return done;
  };
  let wanted = "";

  /** The song that plays and its album come first. */
  const unread = (): Track[] => {
    const { albums, trackPath } = useSoundStore.getState();
    const free = Object.values(useAlbumStore.getState().paths);
    const plays = albums.find((a) => a.tracks.some((t) => t.path === trackPath));
    return albums.filter((a) => !free.includes(a.path)).sort((a, b) => Number(b === plays) - Number(a === plays))
      .flatMap((a) => a.tracks).filter((t) => !failed.has(t.path) && get().songs[t.path]?.of !== version(t));
  };
  const put = (album: string, next: TagStore["albums"][string]) => {
    const before = get().albums[album]?.url;
    set({ albums: { ...get().albums, [album]: next } });
    if (before) URL.revokeObjectURL(before);
  };
  const fromSongs = async (album: string) => {
    const paths = useSoundStore.getState().albums.find((a) => a.path === album)?.tracks.map((t) => t.path) ?? [];
    const { songs } = get();
    put(album, { chosen: false, ...await pictureOf(paths.filter((p) => songs[p]?.picture).slice(0, TRIES), firstPicture(paths, songs)) });
  };

  /** For the media controls of Windows, which got the file's name first. */
  const tell = () => {
    const song = get().songs[useSoundStore.getState().trackPath ?? ""];
    if (song?.title) engine.music.name(song.title, song.artist ?? "");
  };
  const readNew = async () => {
    if (reading) return; // the one under way sees the new songs too
    reading = true;
    try {
      for (let next = unread(); next.length > 0; next = unread()) {
        const asked = next.slice(0, PER_CALL);
        const found = await invoke<(Omit<Known, "of"> | null)[]>("song_tags", { paths: asked.map((t) => t.path) });
        if (!found?.length) break;
        const songs = { ...get().songs };
        found.forEach((tags, i) => {
          if (tags) songs[asked[i].path] = { ...tags, of: version(asked[i]) };
          else failed.add(asked[i].path);
        });
        set({ songs });
        tell();
      }
    } catch (err) {
      console.error("Reading the songs' tags failed:", err);
    }
    reading = false;
  };
  useSoundStore.subscribe((s, before) => {
    if (s.length === before.length && s.trackPath === before.trackPath) return;
    if (s.length !== before.length) tell();
    // Playing brings an online-only song to this disk, at the latest when it is over.
    const again = [s.trackPath, before.trackPath].filter((p) => p !== null && failed.delete(p));
    if (again.length > 0) void readNew();
  });

  return {
    songs: {}, albums: {}, player: { from: "" },
    read: () => { failed.clear(); return readNew(); },
    showAlbum: (album) => inLine(async () => {
      const now = get().albums[album];
      const tracks = useSoundStore.getState().albums.find((a) => a.path === album)?.tracks ?? [];
      if (now && (now.chosen || now.from === firstPicture(tracks.map((t) => t.path), get().songs))) return;
      const chosen = now ? undefined : await invoke<ArrayBuffer>("album_cover", { album });
      if (chosen?.byteLength) put(album, { url: URL.createObjectURL(new Blob([chosen])), chosen: true, from: "" });
      else await fromSongs(album);
    }).catch((err) => console.error("Showing an album's picture failed:", err)),
    showSong: async (path) => {
      wanted = firstPicture([path ?? undefined], get().songs);
      if (get().player.from === wanted) return;
      const from = wanted;
      const player = from && path !== null ? await pictureOf([path], from) : { from };
      if (wanted !== from) { if (player.url) URL.revokeObjectURL(player.url); return; }
      const before = get().player.url;
      set({ player });
      if (before) URL.revokeObjectURL(before);
    },
    choose: (album, file) => inLine(async () => {
      const small = await smallCopy(await invoke<ArrayBuffer>("image_file", { path: file }));
      await invoke("set_album_cover", { album, picture: [...new Uint8Array(await small.arrayBuffer())] });
      put(album, { url: URL.createObjectURL(small), chosen: true, from: "" });
    }),
    reset: (album) => inLine(async () => {
      await invoke("set_album_cover", { album, picture: null });
      await fromSongs(album);
    }),
    forget: () => inLine(async () => {
      await invoke("forget_music");
      for (const [album, { chosen }] of Object.entries(get().albums)) if (chosen) await fromSongs(album);
    }).catch((err) => console.error("Deleting the albums' images failed:", err)),
  };
}));

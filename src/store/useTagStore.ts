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
  /** By path: the user's own albums, as far as one was shown. `from`: see firstPicture. */
  albums: Record<string, { url?: string; chosen: boolean; from: string }>;
  /** The picture in the song that plays. */
  player: { url?: string; from: string };
  /** Reads the tags of the user's own songs that are new or have changed. */
  read: () => Promise<void>;
  /** These two bring the pictures in line with the tags; call them again when those change. */
  showAlbum: (album: string) => Promise<void>;
  showSong: (path: string | null) => Promise<void>;
  /** Keeps a small copy of this image for the album. Rejects with a message. */
  choose: (album: string, file: string) => Promise<void>;
  /** Deletes that copy. */
  reset: (album: string) => Promise<void>;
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
/** Undefined if there is no picture that works. */
async function urlOf(paths: string[]): Promise<string | undefined> {
  for (const path of paths) {
    const small = await inSong(path).then((b) => (b.byteLength ? smallCopy(b) : undefined)).catch(() => undefined);
    if (small) return URL.createObjectURL(small);
  }
}

export const useTagStore = shared("useTagStore", () => create<TagStore>()((set, get) => {
  let reading = false;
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
      .flatMap((a) => a.tracks).filter((t) => get().songs[t.path]?.of !== version(t));
  };
  const put = (album: string, next: TagStore["albums"][string]) => {
    const before = get().albums[album]?.url;
    set({ albums: { ...get().albums, [album]: next } });
    if (before) URL.revokeObjectURL(before);
  };
  const fromSongs = async (album: string) => {
    const paths = useSoundStore.getState().albums.find((a) => a.path === album)?.tracks.map((t) => t.path) ?? [];
    const { songs } = get();
    put(album, { from: firstPicture(paths, songs), chosen: false, url: await urlOf(paths.filter((p) => songs[p]?.picture).slice(0, TRIES)) });
  };

  /** For the media controls of Windows, which got the file's name first. */
  const tell = () => {
    const song = get().songs[useSoundStore.getState().trackPath ?? ""];
    if (song?.title) engine.music.name(song.title, song.artist ?? "");
  };
  useSoundStore.subscribe((s, before) => { if (s.length !== before.length) tell(); });

  return {
    songs: {}, albums: {}, player: { from: "" },
    read: async () => {
      if (reading) return; // the one under way sees the new songs too
      reading = true;
      try {
        for (let next = unread(); next.length > 0; next = unread()) {
          const asked = next.slice(0, PER_CALL);
          const found = await invoke<(Omit<Known, "of"> | null)[]>("song_tags", { paths: asked.map((t) => t.path) });
          if (!found?.length) break;
          const none = { title: null, artist: null, picture: false };
          set({ songs: { ...get().songs, ...Object.fromEntries(found.map((tags, i) => [asked[i].path, { ...(tags ?? none), of: version(asked[i]) }])) } });
          tell();
        }
      } catch (err) {
        console.error("Reading the songs' tags failed:", err);
      }
      reading = false;
    },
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
      const url = from && path !== null ? await urlOf([path]) : undefined;
      if (wanted !== from) { if (url) URL.revokeObjectURL(url); return; }
      const before = get().player.url;
      set({ player: { url, from } });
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
  };
}));

import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { AMBIENT } from "../utils/ambientSounds";
import { draw, neighbour } from "../utils/playlist";
import * as engine from "../utils/soundEngine";
import { shared } from "./shared";

const KEY = "vellum_sound";
const DEFAULT_VOLUME = 0.6;
/** Stands in for a path in `checked`. */
export const FAVORITES = "favorites";
const NOTHING = "No checked songs to play";

export type Track = { name: string; path: string };
export type Album = { name: string; path: string; tracks: Track[] };
/** By sound id; `level` is an index into its levels. */
type Ambient = Record<string, { on: boolean; volume: number; level: number }>;

interface Saved {
  folders: string[];
  /** Paths of the checked albums, and FAVORITES. */
  checked: string[];
  /** Paths of the unchecked songs. */
  skipped: string[];
  /** Paths of the favorite songs. */
  starred: string[];
  trackPath: string | null;
  volume: number;
  shuffle: boolean;
  onlyFocus: boolean;
  ambient: Ambient;
  /** The user wants music; `musicOpen` decides whether it may sound right now. */
  playing: boolean;
}
interface SoundStore extends Saved {
  albums: Album[];
  /** Folders that can't be found right now. They stay listed: a drive may come back. */
  missing: string[];
  error: string;
  /** Seconds into the current track, and its length (0 until known). */
  position: number;
  length: number;
  /* With "Only while focusing" these shut outside a session. Two, so trying an
   * ambient sound doesn't wake music that is waiting. */
  musicOpen: boolean;
  ambientOpen: boolean;
  refresh: () => Promise<void>;
  addFolder: (folder: string) => Promise<void>;
  removeFolder: (folder: string) => Promise<void>;
  toggleAlbum: (path: string) => void;
  toggleSong: (path: string) => void;
  toggleStar: (path: string) => void;
  /** Plays this album and no other. */
  playAlbum: (path: string) => void;
  selectTrack: (path: string) => void;
  play: () => void;
  pause: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  setShuffle: (on: boolean) => void;
  setOnlyFocus: (on: boolean) => void;
  setAmbient: (id: string, on: boolean, volume?: number) => void;
  setAmbientLevel: (id: string, level: number) => void;
  /** Called when a focus session starts, pauses, resumes or ends. */
  setFocusing: (focusing: boolean) => void;
}

/** Whether `path` is `folder` or lies in it. */
const inside = (folder: string, path: string | null) =>
  path !== null && (path === folder || path.startsWith(folder.replace(/\\?$/, "\\")));

const unique = (tracks: Track[]) => [...new Map(tracks.map((t) => [t.path, t])).values()];
/* These three build new arrays: call them in render, not as a store selector. */
/** The albums as listed, Favorites first (without tracks when there are none). */
export const albumList = ({ albums, starred }: Pick<SoundStore, "albums" | "starred">): Album[] =>
  [{ name: "Favorites", path: FAVORITES, tracks: unique(albums.flatMap((a) => a.tracks)).filter((t) => starred.includes(t.path)) }, ...albums];
/** The songs of the checked albums, each once, unchecked songs included. */
export const songList = (s: Pick<SoundStore, "albums" | "starred" | "checked">): Track[] =>
  unique(albumList(s).filter((a) => s.checked.includes(a.path)).flatMap((a) => a.tracks));
/** The song in the player; it may have left the list. */
export const currentSong = ({ albums, trackPath }: Pick<SoundStore, "albums" | "trackPath">): Track | undefined =>
  albums.flatMap((a) => a.tracks).find((t) => t.path === trackPath);

function load(): Saved {
  let s: Record<string, any> = {};
  try { s = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { /* use defaults */ }
  const volume = (v: unknown) => (typeof v === "number" && v >= 0 && v <= 1 ? v : DEFAULT_VOLUME);
  const paths = (v: unknown): string[] => (Array.isArray(v) ? v.filter((p) => typeof p === "string") : []);
  // Vellum never makes a sound just because it was opened. With "Only while
  // focusing" the choice is kept, it waits for the next session.
  const onlyFocus = s.onlyFocus === true;
  return {
    folders: paths(s.folders),
    checked: paths(s.checked ?? [s.albumPath]), // there used to be one chosen album
    skipped: paths(s.skipped),
    starred: paths(s.starred),
    trackPath: typeof s.trackPath === "string" ? s.trackPath : null,
    volume: volume(s.volume),
    shuffle: s.shuffle === true,
    onlyFocus,
    playing: onlyFocus && s.playing === true,
    ambient: Object.fromEntries(AMBIENT.map(({ id, levels, usual }) => {
      const a = s.ambient?.[id];
      return [id, { on: onlyFocus && a?.on === true, volume: volume(a?.volume), level: levels[a?.level] && Number.isInteger(a.level) ? a.level : usual }];
    })),
  };
}

export const useSoundStore = shared("useSoundStore", () => create<SoundStore>()((set, get) => {
  /** Every song in list order; with shuffle, the round so far. */
  let order: string[] = [];
  /** Songs that failed since one last played; a whole queue of them stops the player. */
  const broken = new Set<string>();
  let loaded: string | null = null;
  let focusing = false;
  let scanned = false;

  const save = () => {
    const { folders, checked, skipped, starred, trackPath, volume, shuffle, onlyFocus, ambient, playing } = get();
    const saved: Saved = { folders, checked, skipped, starred, trackPath, volume, shuffle, onlyFocus, ambient, playing };
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* best-effort */ }
  };
  const queue = () => new Set(songList(get()).map((t) => t.path).filter((p) => !get().skipped.includes(p)));
  const reorder = () => {
    const { shuffle, checked } = get();
    const listed = albumList(get()).filter((a) => a.path !== FAVORITES || checked.includes(FAVORITES));
    order = shuffle ? [] : unique(listed.flatMap((a) => a.tracks)).map((t) => t.path);
  };
  /** Bring the speakers in line with the state. */
  const sync = () => {
    const { playing, musicOpen, ambientOpen, ambient, trackPath } = get();
    const song = currentSong(get());
    // The file is always the shown one, also while paused: its length and Seek must be right.
    if (loaded !== trackPath) {
      loaded = trackPath;
      set({ position: 0, length: 0 });
      if (song) engine.music.load(song.path, song.name);
    }
    if (playing && musicOpen && song) {
      engine.music.play();
    } else {
      engine.music.pause();
    }
    for (const { id, levels } of AMBIENT) {
      const { on, volume, level } = ambient[id];
      levels.forEach(({ file }, i) => engine.setAmbient(file, ambientOpen && on && i === level ? volume : 0));
    }
  };
  const apply = (change: Partial<SoundStore>) => { set(change); save(); sync(); };
  /** The song to go to from the current one, null when no song is checked. */
  const following = (by: 1 | -1) => {
    const now = get().trackPath ?? "", songs = queue();
    if (songs.size === 0) return null;
    if (get().shuffle) order = draw(order, songs, now, by);
    else if (songs.has(now)) reorder(); // a song that left the queue goes on from its old place
    return neighbour(order, songs, now, by) ?? null;
  };
  /** Follow a change of the lists, and never cut a song that has begun. */
  const settle = () => {
    const { checked, missing, trackPath, playing, musicOpen, position } = get();
    if (missing.length === 0 && albumList(get())[0].tracks.length === 0) set({ checked: checked.filter((p) => p !== FAVORITES) });
    const begun = currentSong(get()) && (position > 0 || (playing && musicOpen));
    if (!begun && !queue().has(trackPath ?? "")) {
      const next = following(1);
      if (next) set({ trackPath: next });
      else if (!missing.some((folder) => inside(folder, trackPath))) set({ trackPath: null, playing: false });
    }
    save();
    sync();
  };
  const step = (by: 1 | -1) => {
    const next = following(by);
    loaded = null; // also restarts a queue of one song
    if (next) return apply({ trackPath: next });
    set({ playing: false, position: 0, length: 0, error: NOTHING });
    settle();
  };
  const start = (trackPath: string | null) => { broken.clear(); set({ trackPath }); reorder(); get().play(); };
  const toggle = (list: "checked" | "skipped" | "starred") => (path: string) => {
    const paths = get()[list];
    set({ [list]: paths.includes(path) ? paths.filter((p) => p !== path) : [...paths, path], error: "" });
    settle();
  };

  engine.onMusic({
    play: () => get().play(),
    pause: () => get().pause(),
    next: () => get().next(),
    prev: () => get().prev(),
    started: () => { broken.clear(); if (get().error) set({ error: "" }); },
    ended: () => step(1),
    failed: () => {
      loaded = null; // so that Play tries it again
      if (!get().playing) return;
      broken.add(get().trackPath!);
      if ([...queue()].every((p) => broken.has(p))) {
        broken.clear();
        apply({ playing: false, error: "None of these files can be played" });
      } else {
        step(1);
      }
    },
    // Pausing reports once more, also when the song has just left the player.
    time: (position, length) => { if (currentSong(get())) set({ position, length }); },
  });
  engine.music.setVolume(load().volume);

  return {
    ...load(),
    albums: [], missing: [], error: "", position: 0, length: 0,
    musicOpen: false, ambientOpen: false,

    refresh: async () => {
      const { folders } = get();
      const albums = new Map<string, Album>(), missing: string[] = []; // by path: folders can overlap
      for (const folder of folders) {
        try { for (const a of await invoke<Album[]>("list_audio", { folder })) albums.set(a.path, a); }
        catch { missing.push(folder); }
      }
      // The list changed during a slow scan; whoever changed it scans again.
      if (get().folders !== folders) return;
      scanned = true;
      // A missing folder may come back, so its albums stay checked.
      const checked = get().checked.filter((p) => p === FAVORITES || albums.has(p) || missing.some((folder) => inside(folder, p)));
      set({ albums: [...albums.values()], missing, checked });
      if (!get().shuffle) reorder();
      settle();
    },
    addFolder: async (folder) => {
      try {
        const found = await invoke<Album[]>("list_audio", { folder });
        if (found.length === 0) { set({ error: "No audio files in this folder" }); return; }
        const { folders, checked } = get();
        // One that is listed already may have been missing: only a new scan finds it again.
        set({ folders: folders.includes(folder) ? folders : [...folders, folder], checked: checked.length ? checked : [found[0].path], error: "" });
        await get().refresh();
      } catch (err) {
        set({ error: String(err) });
      }
    },
    removeFolder: async (folder) => {
      const folders = get().folders.filter((f) => f !== folder);
      const { trackPath } = get();
      if (inside(folder, trackPath) && !folders.some((f) => inside(f, trackPath))) apply({ playing: false });
      set({ folders });
      await get().refresh();
    },
    toggleAlbum: toggle("checked"),
    toggleSong: toggle("skipped"),
    toggleStar: toggle("starred"),
    playAlbum: (path) => { set({ checked: [path] }); start([...queue()][0] ?? null); },
    selectTrack: start,
    play: () => apply(currentSong(get()) || !scanned ? { playing: true, musicOpen: true, error: "" } : { playing: false, error: NOTHING }),
    pause: () => apply({ playing: false }),
    next: () => step(1),
    prev: () => step(-1),
    seek: (seconds) => { set({ position: seconds }); engine.music.seek(seconds); },
    setVolume: (volume) => { set({ volume }); save(); engine.music.setVolume(volume); },
    setShuffle: (shuffle) => { set({ shuffle }); reorder(); save(); },
    setOnlyFocus: (onlyFocus) => apply({ onlyFocus, musicOpen: !onlyFocus || focusing, ambientOpen: !onlyFocus || focusing }),
    setAmbient: (id, on, volume) =>
      apply({
        ambient: { ...get().ambient, [id]: { ...get().ambient[id], on, ...(volume !== undefined && { volume }) } },
        ...(on && !get().ambient[id].on ? { ambientOpen: true } : {}),
      }),
    setAmbientLevel: (id, level) => apply({ ambient: { ...get().ambient, [id]: { ...get().ambient[id], level } } }),
    setFocusing: (now) => {
      if (now === focusing) return;
      focusing = now;
      if (get().onlyFocus) apply({ musicOpen: now, ambientOpen: now });
    },
  };
}));

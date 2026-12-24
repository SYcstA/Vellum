import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { AMBIENT } from "../utils/ambientSounds";
import { nextIndex, prevIndex, shuffleOrder } from "../utils/playlist";
import * as engine from "../utils/soundEngine";

const KEY = "vellum_sound";
const DEFAULT_VOLUME = 0.6;

export type Track = { name: string; path: string };
export type Album = { name: string; path: string; tracks: Track[] };
/** By sound id; `level` is an index into its levels. */
type Ambient = Record<string, { on: boolean; volume: number; level: number }>;

interface Saved {
  folders: string[];
  albumPath: string | null;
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
  selectAlbum: (path: string) => void;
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

function load(): Saved {
  let s: Record<string, any> = {};
  try { s = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { /* use defaults */ }
  const volume = (v: unknown) => (typeof v === "number" && v >= 0 && v <= 1 ? v : DEFAULT_VOLUME);
  const path = (v: unknown) => (typeof v === "string" ? v : null);
  // Vellum never makes a sound just because it was opened. With "Only while
  // focusing" the choice is kept, it waits for the next session.
  const onlyFocus = s.onlyFocus === true;
  return {
    folders: Array.isArray(s.folders) ? s.folders.filter((f: unknown) => typeof f === "string") : [],
    albumPath: path(s.albumPath),
    trackPath: path(s.trackPath),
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

export const useSoundStore = create<SoundStore>()((set, get) => {
  let order: number[] = [];
  /** Broken files in a row; a whole album of them stops the player. */
  let failures = 0;
  let loaded: string | null = null;
  let focusing = false;

  const save = () => {
    const { folders, albumPath, trackPath, volume, shuffle, onlyFocus, ambient, playing } = get();
    const saved: Saved = { folders, albumPath, trackPath, volume, shuffle, onlyFocus, ambient, playing };
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* best-effort */ }
  };
  const album = () => get().albums.find((a) => a.path === get().albumPath);
  const index = () => album()?.tracks.findIndex((t) => t.path === get().trackPath) ?? -1;
  const reorder = () => {
    const n = album()?.tracks.length ?? 0;
    order = get().shuffle ? shuffleOrder(n, index()) : Array.from({ length: n }, (_, i) => i);
  };
  /** Bring the speakers in line with the state. */
  const sync = () => {
    const { playing, musicOpen, ambientOpen, ambient, trackPath } = get();
    // The file is always the shown one, also while paused: its length and Seek must be right.
    if (loaded !== trackPath) {
      loaded = trackPath;
      set({ position: 0, length: 0 });
      if (index() >= 0) engine.music.load(trackPath!, album()!.tracks[index()].name);
    }
    if (playing && musicOpen && index() >= 0) {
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
  const step = (pick: typeof nextIndex) => {
    const track = album()?.tracks[pick(order, index())];
    if (!track) return;
    loaded = null; // also restarts an album of one track
    apply({ trackPath: track.path });
  };
  /** Point at something that exists, keeping the current choice when it does. */
  const settle = () => {
    const { albums, albumPath, trackPath, missing } = get();
    const chosen = albums.find((a) => a.path === albumPath);
    // A missing folder may come back, so its album stays chosen.
    if (!chosen && !missing.some((folder) => inside(folder, albumPath))) {
      set({ albumPath: albums[0]?.path ?? null, trackPath: albums[0]?.tracks[0].path ?? null });
    } else if (chosen && !chosen.tracks.some((t) => t.path === trackPath)) {
      set({ trackPath: chosen.tracks[0].path });
    }
    reorder();
    save();
    sync();
  };

  engine.onMusic({
    play: () => get().play(),
    pause: () => get().pause(),
    next: () => get().next(),
    prev: () => get().prev(),
    started: () => { failures = 0; if (get().error) set({ error: "" }); },
    ended: () => step(nextIndex),
    failed: () => {
      loaded = null; // so that Play tries it again
      if (!get().playing) return;
      if (++failures >= (album()?.tracks.length ?? 0)) {
        failures = 0;
        apply({ playing: false, error: "None of these files can be played" });
      } else {
        step(nextIndex);
      }
    },
    time: (position, length) => set({ position, length }),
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
      set({ albums: [...albums.values()], missing });
      settle();
    },
    addFolder: async (folder) => {
      if (get().folders.includes(folder)) return;
      try {
        const found = await invoke<Album[]>("list_audio", { folder });
        if (found.length === 0) { set({ error: "No audio files in this folder" }); return; }
        set({ folders: [...get().folders, folder], error: "" });
        await get().refresh();
      } catch (err) {
        set({ error: String(err) });
      }
    },
    removeFolder: async (folder) => {
      const folders = get().folders.filter((f) => f !== folder);
      const { albumPath } = get();
      if (inside(folder, albumPath) && !folders.some((f) => inside(f, albumPath))) apply({ playing: false });
      set({ folders });
      await get().refresh();
    },
    selectAlbum: (path) => {
      failures = 0;
      set({ albumPath: path, trackPath: get().albums.find((a) => a.path === path)?.tracks[0].path ?? null, error: "" });
      reorder();
      apply({});
    },
    selectTrack: (path) => { failures = 0; set({ trackPath: path }); reorder(); get().play(); },
    play: () => apply({ playing: true, musicOpen: true, error: "" }),
    pause: () => apply({ playing: false }),
    next: () => step(nextIndex),
    prev: () => step(prevIndex),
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
});

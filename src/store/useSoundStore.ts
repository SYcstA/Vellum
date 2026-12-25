import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { albumFolder, FREE_ALBUMS, freeTrack, listPlace, songName } from "../utils/albums";
import { AMBIENT } from "../utils/ambientSounds";
import { draw, neighbour } from "../utils/playlist";
import * as engine from "../utils/soundEngine";
import { shared } from "./shared";

const KEY = "vellum_sound";
const DEFAULT_VOLUME = 0.6;
/** Stands in for a path in `checked`. */
export const FAVORITES = "favorites";
const NOTHING = "No checked songs to play";

/** `name` is the file's, `title` the short one of a free song; `modified` in ms. */
export type Track = { name: string; title?: string; path: string; bytes: number; modified?: number };
export type Album = { name: string; path: string; tracks: Track[] };
/** By sound id; `level` is an index into its levels. */
type Ambient = Record<string, { on: boolean; volume: number; level: number }>;

/** The two looks of the player: one row for a corner, or tall for a side. */
export type PlayerForm = "bar" | "panel";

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
  form: PlayerForm;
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
  /** The bar's list is folded out, and to which side in Floating mode (see utils/floatWindows.ts). */
  listOpen: boolean;
  listUp: boolean;
  /** Scan the folders again, or only this one. */
  refresh: (only?: string) => Promise<void>;
  /** Its first album is checked if nothing else is, unless `check` is false. */
  addFolder: (folder: string, check?: boolean) => Promise<void>;
  removeFolder: (folder: string) => Promise<void>;
  /** These songs are about to be deleted. If one of them is in the player, the music stops. */
  letGo: (paths: string[]) => void;
  toggleAlbum: (path: string) => void;
  toggleSong: (path: string) => void;
  toggleStar: (path: string) => void;
  /** Check or uncheck several at once. The song that plays goes on. */
  checkAlbums: (paths: string[], on: boolean) => void;
  checkSongs: (paths: string[], on: boolean) => void;
  /** Plays this album and no other. */
  playAlbum: (path: string) => void;
  /** `from`: the album it was pressed in. If that one is not checked, the music goes on through it alone. */
  selectTrack: (path: string, from?: string) => void;
  play: () => void;
  pause: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  setShuffle: (on: boolean) => void;
  setOnlyFocus: (on: boolean) => void;
  setForm: (form: PlayerForm) => void;
  setListOpen: (on: boolean) => void;
  setAmbient: (id: string, on: boolean, volume?: number) => void;
  setAmbientLevel: (id: string, level: number) => void;
  /** Called when a focus session starts, pauses, resumes or ends. */
  setFocusing: (focusing: boolean) => void;
}

/** Whether `path` is `folder` or lies in it. */
export const inside = (folder: string, path: string | null) =>
  path !== null && (path === folder || path.startsWith(folder.replace(/\\?$/, "\\")));

const unique = (tracks: Track[]) => [...new Map(tracks.map((t) => [t.path, t])).values()];
/** A free album plays in the order of its list: the numbers on disk may be from an older one.
 *  The user's own album stays as it is, also when it has the same name. */
const inListOrder = async (a: Album): Promise<Album> => {
  const free = FREE_ALBUMS.find((f) => f.name === a.name);
  if (!free || (await albumFolder(free.id).catch(() => null)) !== a.path) return a;
  const titled = a.tracks.map((t) => { const song = freeTrack(a.name, t.name); return song ? { ...t, title: songName(song) } : t; });
  return { ...a, tracks: titled.sort((x, y) => listPlace(a.name, x.name) - listPlace(a.name, y.name)) };
};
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
    form: s.form === "bar" ? "bar" : "panel",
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
  /** The album that isn't checked but plays, because one of its songs was pressed. */
  let visited: string | null = null;
  let focusing = false;
  let scanned = false;
  /** What each folder held when it was last read; null if it could not be found. */
  const contents = new Map<string, Album[] | null>();
  /** Scans run one after another: an older one that ends late must not win. */
  let scans: Promise<void> = Promise.resolve();

  const save = () => {
    const { folders, checked, skipped, starred, trackPath, volume, shuffle, onlyFocus, form, ambient, playing } = get();
    const saved: Saved = { folders, checked, skipped, starred, trackPath, volume, shuffle, onlyFocus, form, ambient, playing };
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* best-effort */ }
  };
  const visitedSongs = () => albumList(get()).find((a) => a.path === visited)?.tracks ?? [];
  const queue = (without: string[] = []) => {
    const of = (tracks: Track[]) => new Set(tracks.map((t) => t.path).filter((p) => !get().skipped.includes(p) && !without.includes(p)));
    const here = of(visitedSongs());
    return here.size ? here : of(songList(get()));
  };
  const reorder = () => {
    const { shuffle, checked } = get();
    const listed = albumList(get()).filter((a) => a.path !== FAVORITES || visited === FAVORITES || checked.includes(FAVORITES));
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
      if (song) engine.music.load(song.path, song.title ?? song.name);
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
  const following = (by: 1 | -1, without: string[] = []) => {
    const now = get().trackPath ?? "", songs = queue(without);
    if (songs.size === 0) return null;
    if (get().shuffle) order = draw(order, songs, now, by);
    else if (queue().has(now)) reorder(); // a song that left the queue goes on from its old place
    return neighbour(order, songs, now, by) ?? null;
  };
  /** Follow a change of the lists, and never cut a song that has begun. */
  const settle = () => {
    const { checked, missing, trackPath, playing, musicOpen, position } = get();
    if (visitedSongs().length === 0) visited = null;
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

  const put = (list: "checked" | "skipped", paths: string[], listed: boolean) => {
    set({ [list]: [...get()[list].filter((p) => !paths.includes(p)), ...(listed ? paths : [])], error: "" });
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
    musicOpen: false, ambientOpen: false, listOpen: false, listUp: false,

    refresh: (only) => scans = scans.then(async () => {
      const { folders } = get();
      for (const folder of folders) {
        if (only !== undefined && only !== folder && contents.has(folder)) continue;
        try { contents.set(folder, await Promise.all((await invoke<Album[]>("list_audio", { folder })).map(inListOrder))); }
        catch { contents.set(folder, null); }
      }
      // The list changed during a slow scan; whoever changed it scans again.
      if (get().folders !== folders) return;
      scanned = true;
      const albums = new Map(folders.flatMap((f) => contents.get(f) ?? []).map((a) => [a.path, a])); // by path: folders can overlap
      const missing = folders.filter((f) => !contents.get(f));
      // A missing folder may come back, so its albums stay checked.
      const checked = get().checked.filter((p) => p === FAVORITES || albums.has(p) || missing.some((folder) => inside(folder, p)));
      set({ albums: [...albums.values()], missing, checked });
      if (!get().shuffle) reorder();
      settle();
    }),
    addFolder: async (folder, check = true) => {
      try {
        const found = await invoke<Album[]>("list_audio", { folder });
        if (found.length === 0) { set({ error: "No audio files in this folder" }); return; }
        const { folders, checked } = get();
        // One that is listed already may have been missing: only a new scan finds it again.
        set({ folders: folders.includes(folder) ? folders : [...folders, folder], checked: checked.length || !check ? checked : [found[0].path], error: "" });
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
    letGo: (paths) => {
      const { trackPath, skipped } = get();
      const next = trackPath !== null && paths.includes(trackPath) && { trackPath: following(1, paths), playing: false };
      apply({ skipped: skipped.filter((p) => !paths.includes(p)), ...next });
    },
    toggleAlbum: (path) => { if (!get().checked.includes(path)) visited = null; toggle("checked")(path); },
    toggleSong: toggle("skipped"),
    toggleStar: toggle("starred"),
    checkAlbums: (paths, on) => { if (on) visited = null; put("checked", paths, on); },
    checkSongs: (paths, on) => put("skipped", paths, !on),
    playAlbum: (path) => { visited = null; set({ checked: [path] }); start([...queue()][0] ?? null); },
    selectTrack: (path, from = get().albums.find((a) => a.tracks.some((t) => t.path === path))?.path) => {
      visited = from !== undefined && !get().checked.includes(from) ? from : null;
      start(path);
    },
    play: () => apply(currentSong(get()) || !scanned ? { playing: true, musicOpen: true, error: "" } : { playing: false, error: NOTHING }),
    pause: () => apply({ playing: false }),
    next: () => step(1),
    prev: () => step(-1),
    seek: (seconds) => { set({ position: seconds }); engine.music.seek(seconds); },
    setVolume: (volume) => { set({ volume }); save(); engine.music.setVolume(volume); },
    setShuffle: (shuffle) => { set({ shuffle }); reorder(); save(); },
    setOnlyFocus: (onlyFocus) => apply({ onlyFocus, musicOpen: !onlyFocus || focusing, ambientOpen: !onlyFocus || focusing }),
    setForm: (form) => { set({ form, listOpen: false }); save(); },
    setListOpen: (listOpen) => set({ listOpen }),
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

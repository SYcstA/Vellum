import { create } from "zustand";
import { albumFolder, albumSongs, downloadSong, FREE_ALBUMS, freeTrack, hasSongs, removeSongs, type AlbumSong } from "../utils/albums";
import { shared } from "./shared";
import { useAppStore } from "./useAppStore";
import { useSoundStore } from "./useSoundStore";

/** A song of a download. "done": on disk and in the player. */
type SongJob = { state: "queued" | "loading" | "failed" | "done"; bytes: number; done: number; message: string };
/** An album with songs on their way in or out, or that failed at it. No job: at rest. */
export type Job = {
  state: "waiting" | "downloading" | "removing" | "error"; op: "download" | "remove";
  /** Bytes, over the chosen songs without the failed ones. */
  done: number; total: number;
  message: string;
  /** The chosen songs by title. */
  songs: Record<string, SongJob>;
  /** The songs to remove; undefined is the whole album. */
  titles?: string[];
};
interface AlbumStore {
  jobs: Record<string, Job>;
  /** Where each free album lives on disk, or would. */
  paths: Record<string, string>;
  /** The last change worth saying aloud. */
  note: string;
  /** Bytes over all albums that are waiting or downloading; null when none is. */
  progress: { done: number; total: number } | null;
  /** The first start of a new install offers the songs once. "open": the screen shows. */
  songChoice: "pending" | "open" | "done";
  /** Brings the player in line with the free albums on disk. */
  load: () => Promise<void>;
  /** These songs, or all, as far as they are not there yet. */
  download: (id: string, titles?: string[]) => void;
  /** What failed, of this album or of all. */
  retry: (id?: string) => void;
  /** Finished songs stay, and a failure is forgotten. Without an id, everything stops. */
  cancel: (id?: string) => void;
  /** Deletes these songs, or the album. Does nothing while the album downloads. */
  remove: (id: string, titles?: string[]) => Promise<void>;
  play: (id: string) => void;
  /** Call once the window shows and the data is loaded; opens only for a new install, and only once. */
  openSongChoice: () => void;
  closeSongChoice: () => void;
}

/** After one of these the next song would fail too. */
const HOPELESS = ["No connection", "Not enough disk space", "Could not save the file"];
const CHOICE = "vellum_song_choice";

const albumOf = (id: string) => FREE_ALBUMS.find((a) => a.id === id)!;
const filesIn = (folder: string | undefined, { albums }: Pick<ReturnType<typeof useSoundStore.getState>, "albums">) =>
  albums.find((a) => a.path === folder)?.tracks ?? [];
/** The songs of a free album and their state. Builds a new array: call it in render, not as a store selector. */
export const songsOf = (id: string, { jobs, paths }: Pick<AlbumStore, "jobs" | "paths">, player: Parameters<typeof filesIn>[1]): AlbumSong[] =>
  albumSongs(albumOf(id), filesIn(paths[id], player), jobs[id]?.songs);

const finished = (job: Job) => Object.values(job.songs).reduce((sum, s) => sum + (s.state === "done" ? s.bytes : 0), 0);
function downloadJob(songs: Job["songs"]): Job {
  const all = Object.values(songs), live = all.filter((s) => s.state !== "failed");
  const has = (state: SongJob["state"]) => all.some((s) => s.state === state);
  return {
    op: "download", songs,
    state: has("loading") ? "downloading" : has("failed") && !has("queued") ? "error" : "waiting",
    done: live.reduce((sum, s) => sum + s.done, 0),
    total: live.reduce((sum, s) => sum + s.bytes, 0),
    message: all.reduce((last, s) => s.message || last, ""),
  };
}

function firstChoice(): AlbumStore["songChoice"] {
  try {
    const saved = localStorage.getItem(CHOICE);
    if (saved) return saved === "pending" ? "pending" : "done";
    // Every version has written these at its first start, and this start has not yet.
    const isNew = !localStorage.getItem("vellum_seeded") && !localStorage.getItem("vellum_first_open");
    localStorage.setItem(CHOICE, isNew ? "pending" : "done");
    return isNew ? "pending" : "done";
  } catch {
    return "done";
  }
}

/** Lives outside the widget, so closing it stops nothing. */
export const useAlbumStore = shared("useAlbumStore", () => create<AlbumStore>()((set, get) => {
  let queue: { id: string; title: string }[] = [];
  /** The download under way. It stays here until it has ended, even once cancelled. */
  let running: { id: string; abort: AbortController; ended: Promise<void> } | null = null;
  /** Bytes of albums that are through since all was quiet, so the overall progress never goes back. */
  let past = 0;

  const put = (id: string, next?: Job, note?: string) => {
    const jobs = { ...get().jobs };
    const before = jobs[id];
    if (next) jobs[id] = next;
    else delete jobs[id];
    if (before?.op === "download" && before.state !== "error" && (!next || next.state === "error")) past += finished(next ?? before);
    const active = Object.values(jobs).filter((j) => j.state === "waiting" || j.state === "downloading");
    if (active.length === 0) past = 0;
    const sum = (of: "done" | "total") => active.reduce((n, j) => n + j[of], past);
    set({ jobs, progress: active.length ? { done: sum("done"), total: sum("total") } : null, ...(note !== undefined && { note }) });
  };
  const putSong = (id: string, title: string, change: Partial<SongJob>, note?: string) => {
    const { songs } = get().jobs[id];
    put(id, downloadJob({ ...songs, [title]: { ...songs[title], ...change } }), note);
  };

  /** The player takes in what is new in this folder. */
  const land = async (folder: string) => {
    const player = useSoundStore.getState();
    if (player.folders.includes(folder) && !player.missing.includes(folder)) return player.refresh(folder);
    await player.addFolder(folder);
    const after = useSoundStore.getState();
    if (!after.folders.includes(folder) || after.missing.includes(folder)) throw after.error || "Couldn't add the album";
  };

  const pump = async () => {
    if (running) return;
    const next = queue.shift();
    if (!next) return;
    const { id, title } = next, { name } = albumOf(id);
    const abort = new AbortController();
    let end = () => {};
    running = { id, abort, ended: new Promise((resolve) => { end = resolve; }) };
    const begins = !Object.values(get().jobs[id].songs).some((s) => s.state === "done");
    putSong(id, title, { state: "loading" }, begins ? `Downloading ${name}` : undefined);
    let failure = "";
    try {
      const folder = await downloadSong(id, title, (done) => { if (!abort.signal.aborted) putSong(id, title, { done }); }, abort.signal);
      set({ paths: { ...get().paths, [id]: folder } });
      await land(folder);
    } catch (err) {
      failure = String(err);
    }
    // After a cancel the job here is gone, or it is a newer one.
    if (!abort.signal.aborted) {
      const { songs } = get().jobs[id];
      const failed = !failure ? [] : HOPELESS.includes(failure) ? [title, ...queue.filter((s) => s.id === id).map((s) => s.title)] : [title];
      queue = queue.filter((s) => s.id !== id || !failed.includes(s.title));
      const after = downloadJob({
        ...songs,
        [title]: { ...songs[title], state: "done", done: songs[title].bytes },
        ...Object.fromEntries(failed.map((t) => [t, { ...songs[t], state: "failed" as const, done: 0, message: failure }])),
      });
      const titles = Object.keys(songs);
      put(id, after, after.state === "error" ? `${name}: ${after.message}` : undefined);
      if (Object.values(after.songs).every((s) => s.state === "done")) put(id, undefined, `${titles.length === 1 ? title : name} is ready`);
    }
    running = null;
    end();
    void pump();
  };

  return {
    jobs: {},
    paths: {},
    note: "",
    progress: null,
    songChoice: firstChoice(),
    load: async () => {
      for (const { id, name } of FREE_ALBUMS) {
        try {
          const folder = await albumFolder(id);
          set({ paths: { ...get().paths, [id]: folder } });
          const player = useSoundStore.getState();
          if (get().jobs[id]) continue;
          if (player.missing.includes(folder)) await player.removeFolder(folder);
          else if (!player.folders.includes(folder) && (await hasSongs(name, folder))) await player.addFolder(folder, false);
        } catch (err) {
          console.error("Finding an album failed:", err);
        }
      }
    },
    download: (id, titles) => {
      const job = get().jobs[id];
      if (job?.state === "removing") return;
      const wanted = songsOf(id, get(), useSoundStore.getState())
        .filter((s) => s.listed && (s.state === "missing" || s.state === "failed") && (!titles || titles.includes(s.title)));
      if (wanted.length === 0) return;
      // After an error only what failed is still open.
      const open = Object.entries(job?.songs ?? {}).filter(([, s]) => job?.state !== "error" || s.state === "failed");
      put(id, downloadJob({ ...Object.fromEntries(open), ...Object.fromEntries(wanted.map((s) => [s.title, { state: "queued" as const, bytes: s.bytes, done: 0, message: "" }])) }));
      queue.push(...wanted.map(({ title }) => ({ id, title })));
      void pump();
    },
    retry: (only) => {
      for (const [id, job] of Object.entries(get().jobs)) {
        if (job.state !== "error" || (only !== undefined && only !== id)) continue;
        if (job.op === "remove") void get().remove(id, job.titles);
        else get().download(id, Object.keys(job.songs).filter((t) => job.songs[t].state === "failed"));
      }
    },
    cancel: (only) => {
      for (const [id, job] of Object.entries(get().jobs)) {
        if (job.state === "removing" || (only !== undefined && only !== id)) continue;
        if (job.state === "error") { put(id, undefined); continue; }
        queue = queue.filter((s) => s.id !== id);
        put(id, undefined, `${albumOf(id).name} cancelled`);
        if (running?.id === id) running.abort.abort();
      }
    },
    remove: async (id, titles) => {
      const state = get().jobs[id]?.state;
      if (state && state !== "error") return;
      const { name } = albumOf(id);
      const job: Job = { state: "removing", op: "remove", done: 0, total: 0, message: "", songs: {}, titles };
      put(id, job);
      let failure = "";
      try {
        if (running?.id === id) await running.ended; // cancelled, but still on its way out
        const folder = get().paths[id] ?? (await albumFolder(id));
        const songs = songsOf(id, get(), useSoundStore.getState()).filter((s) => !titles || titles.includes(s.title));
        // The player lets go of the files before they are deleted.
        useSoundStore.getState().letGo(songs.flatMap((s) => s.path ?? []));
        await removeSongs(id, titles).catch((err) => { failure = String(err); });
        await useSoundStore.getState().refresh(folder);
        const left = filesIn(folder, useSoundStore.getState()).some((f) => freeTrack(name, f.name));
        if (!left) await useSoundStore.getState().removeFolder(folder);
      } catch (err) {
        failure = String(err);
      }
      if (failure) put(id, { ...job, state: "error", message: failure }, `${name}: ${failure}`);
      else put(id, undefined, `${titles?.length === 1 ? titles[0] : name} removed`);
    },
    play: (id) => {
      const album = useSoundStore.getState().albums.find((a) => a.path === get().paths[id]);
      if (album) useSoundStore.getState().playAlbum(album.path);
    },
    openSongChoice: () => {
      const { loaded, tasks, notes } = useAppStore.getState();
      if (get().songChoice !== "pending" || !loaded) return;
      const used = tasks.length > 0 || notes.length > 0 || useSoundStore.getState().folders.length > 0;
      set({ songChoice: used ? "done" : "open" });
      try { localStorage.setItem(CHOICE, "done"); } catch { /* best-effort */ }
    },
    closeSongChoice: () => set({ songChoice: "done" }),
  };
}));

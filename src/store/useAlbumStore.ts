import { create } from "zustand";
import { albumFolder, cancelDownload, deleteAlbum, downloadAlbum, FREE_ALBUMS } from "../utils/albums";
import { useSoundStore } from "./useSoundStore";

/** An album that is on its way in or out, or failed at it. No job: at rest. */
export type Job = { state: "waiting" | "downloading" | "removing" | "error"; op: "download" | "remove"; done: number; total: number; message: string };
interface AlbumStore {
  jobs: Record<string, Job>;
  /** Where each album lives on disk, once asked. */
  paths: Record<string, string>;
  /** The last change worth saying aloud. */
  note: string;
  locate: () => Promise<void>;
  download: (id: string) => void;
  cancel: (id: string) => void;
  remove: (id: string) => Promise<void>;
  play: (id: string) => void;
}

const job = (state: Job["state"], op: Job["op"] = "download", message = ""): Job => ({ state, op, done: 0, total: 0, message });
const nameOf = (id: string) => FREE_ALBUMS.find((a) => a.id === id)?.name ?? id;

/** Lives outside the widget, so closing it stops nothing. */
export const useAlbumStore = create<AlbumStore>()((set, get) => {
  const queue: string[] = [];
  /** The download under way. It stays here until its promise settles, even once cancelled. */
  let running: { id: string; cancelled: boolean } | null = null;

  const put = (id: string, next?: Job, note?: string) => {
    const jobs = { ...get().jobs };
    if (next) jobs[id] = next;
    else delete jobs[id];
    set({ jobs, ...(note !== undefined && { note }) });
  };

  const add = async (folder: string) => {
    const player = useSoundStore.getState();
    // Listed already but gone before: only a new scan finds it again.
    if (player.folders.includes(folder)) await player.refresh();
    else await player.addFolder(folder);
    const after = useSoundStore.getState();
    if (!after.folders.includes(folder) || after.missing.includes(folder)) throw after.error || "Couldn't add the album";
  };

  const pump = async () => {
    if (running) return;
    const id = queue.shift();
    if (id === undefined) return;
    const run = (running = { id, cancelled: false });
    put(id, job("downloading"), `Downloading ${nameOf(id)}`);
    try {
      const folder = await downloadAlbum(id, (done, total) => {
        if (!run.cancelled) put(id, { ...job("downloading"), done, total });
      });
      if (!run.cancelled) {
        set({ paths: { ...get().paths, [id]: folder } });
        await add(folder);
        put(id, undefined, `${nameOf(id)} is ready`);
      }
    } catch (err) {
      if (!run.cancelled) put(id, job("error", "download", String(err)), `${nameOf(id)}: ${String(err)}`);
    }
    running = null;
    void pump();
  };

  return {
    jobs: {},
    paths: {},
    note: "",
    locate: async () => {
      for (const { id } of FREE_ALBUMS) {
        try {
          const folder = await albumFolder(id);
          set({ paths: { ...get().paths, [id]: folder } });
        } catch (err) {
          console.error("Finding an album's folder failed:", err);
        }
      }
    },
    download: (id) => {
      const state = get().jobs[id]?.state;
      if (state && state !== "error") return;
      queue.push(id);
      put(id, job("waiting"));
      void pump();
    },
    cancel: (id) => {
      const at = queue.indexOf(id);
      if (at >= 0) queue.splice(at, 1);
      else if (running?.id === id && !running.cancelled) {
        running.cancelled = true;
        void cancelDownload(id).catch((err) => console.error("Cancelling failed:", err));
      } else return;
      put(id, undefined, `${nameOf(id)} cancelled`);
    },
    remove: async (id) => {
      const state = get().jobs[id]?.state;
      if (state && state !== "error") return;
      put(id, job("removing", "remove"));
      try {
        const folder = get().paths[id] ?? (await albumFolder(id));
        // The player lets go of the files before they are deleted.
        await useSoundStore.getState().removeFolder(folder);
        await deleteAlbum(id);
        put(id, undefined, `${nameOf(id)} removed`);
      } catch (err) {
        put(id, job("error", "remove", String(err)), `${nameOf(id)}: ${String(err)}`);
      }
    },
    play: (id) => {
      const folder = get().paths[id];
      if (!folder) return;
      const player = useSoundStore.getState();
      const album = player.albums.find((a) => a.path === folder || a.path.startsWith(folder + "\\"));
      if (!album) return;
      player.selectAlbum(album.path);
      player.play();
    },
  };
});

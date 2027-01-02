import { create } from "zustand";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { beforeQuit } from "../utils/quit";
import { newerRelease, type Release } from "../utils/update";
import { fromMain, shared } from "./shared";

interface UpdateStore {
  /** A newer version, once one was found. */
  found: Release | null;
  /** How much of it is there, 0 to 1; null while nothing is downloaded. */
  done: number | null;
  failed: string;
}
export const useUpdateStore = shared("useUpdateStore", () => create<UpdateStore>(() => ({ found: null, done: null, failed: "" })));

/** Asks GitHub. Throws if that cannot be told. */
export const lookForUpdate = fromMain("lookForUpdate", () => async (): Promise<Release | null> => {
  const found = await newerRelease(await getVersion());
  if (useUpdateStore.getState().done === null) useUpdateStore.setState({ found, failed: "" });
  return found;
});

/** Downloads it, saves what is open, and hands over to the installer, which opens Vellum again. */
export const updateNow = fromMain("updateNow", () => async (): Promise<void> => {
  const { found, done } = useUpdateStore.getState();
  if (!found || done !== null) return;
  useUpdateStore.setState({ done: 0, failed: "" });
  const off = await listen<number>("update-progress", (e) => useUpdateStore.setState({ done: e.payload / found.bytes }));
  try {
    await invoke("download_update", found);
    await beforeQuit();
    await invoke("run_update");
  } catch (err) {
    useUpdateStore.setState({ done: null, failed: String(err) });
  } finally {
    off();
  }
});

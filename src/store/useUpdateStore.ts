import { create } from "zustand";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { notify } from "../utils/notify";
import { beforeQuit } from "../utils/quit";
import { newerRelease, type Release } from "../utils/update";
import { fromMain, shared } from "./shared";
import { useAppStore } from "./useAppStore";

interface UpdateStore {
  /** A newer version, once one was found. */
  found: Release | null;
  /** How much of it is there, 0 to 1; null while nothing is downloaded. */
  done: number | null;
  /** It is here and whole, and waits for the user. */
  ready: boolean;
  failed: string;
}
export const useUpdateStore = shared("useUpdateStore", () => create<UpdateStore>(() => ({ found: null, done: null, ready: false, failed: "" })));

/** Asks GitHub. Throws if that cannot be told. */
export const lookForUpdate = fromMain("lookForUpdate", () => async (): Promise<Release | null> => {
  const found = await newerRelease(await getVersion());
  const { done, ready } = useUpdateStore.getState();
  if (done === null && !ready) useUpdateStore.setState({ found, failed: "" });
  return found;
});

/** In Floating mode only Settings shows how it ended, and that may be closed. */
const tell = (title: string, body: string) => { if (useAppStore.getState().displayMode === "floating") void notify(title, body); };

/** Only brings it here: Vellum closes when the user says so, not under their hands. */
export const downloadUpdate = fromMain("downloadUpdate", () => async (): Promise<void> => {
  const { found, done, ready } = useUpdateStore.getState();
  if (!found || done !== null || ready) return;
  useUpdateStore.setState({ done: 0, failed: "" });
  let off = () => {};
  try {
    off = await listen<number>("update-progress", (e) => useUpdateStore.setState({ done: e.payload / found.bytes }));
    await invoke("download_update", found);
    useUpdateStore.setState({ done: null, ready: true });
    tell(`Vellum ${found.version} is ready`, "Restart Vellum in Settings → General.");
  } catch (err) {
    const why = String(err), cancelled = why === "Cancelled";
    useUpdateStore.setState({ done: null, failed: cancelled ? "" : why });
    if (!cancelled) tell("Vellum could not be updated", `${why}. Try again in Settings → General.`);
  } finally {
    off();
  }
});

/** Saves what is open and hands over to the installer, which opens Vellum again. */
export const installUpdate = fromMain("installUpdate", () => async (): Promise<void> => {
  try {
    await beforeQuit();
    await invoke("run_update");
  } catch (err) {
    useUpdateStore.setState({ ready: false, failed: String(err) });
  }
});

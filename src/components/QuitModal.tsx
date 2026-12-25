import { invoke } from "@tauri-apps/api/core";
import { saveWindowState, StateFlags } from "@tauri-apps/plugin-window-state";
import { fromMain } from "../store/shared";
import { unsaved } from "../utils/draft";
import { placeDashboard } from "../utils/window";
import ConfirmModal from "./ConfirmModal";

/** Runs in the main window, also when a floating dock asks: only there may window state be saved. */
export const quitApp = fromMain("quitApp", () => async () => {
  try {
    await Promise.allSettled([...unsaved].map(async (save) => save()));
    // Moved less than a moment ago, its place is not saved yet.
    await placeDashboard();
    // Flush window-state BEFORE process exit. kill_app is a hard std::process::exit(0)
    // that bypasses the plugin's normal CloseRequested save hook, so without this
    // explicit save the next launch wouldn't remember the last size/position.
    try { await saveWindowState(StateFlags.SIZE | StateFlags.POSITION); }
    catch (err) { console.error("saveWindowState pre-quit failed:", err); }
    await invoke("kill_app");
  } catch {
    // Ultimate fallback
    window.close();
  }
});

function QuitModal({ open, onCancel }: { open: boolean; onCancel: () => void }) {
  return <ConfirmModal open={open} title="Confirm Exit" message="Are you sure you want to quit the app?" confirmLabel="Quit" onConfirm={quitApp} onCancel={onCancel} />;
}

export default QuitModal;

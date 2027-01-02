import { saveWindowState, StateFlags } from "@tauri-apps/plugin-window-state";
import { saveTyped } from "./draft";
import { placeDashboard } from "./window";

/** What has to be on disk before Vellum ends. Main window only: only there may window state be saved. */
export async function beforeQuit(): Promise<void> {
  await saveTyped();
  // Moved less than a moment ago, its place is not saved yet.
  await placeDashboard();
  // kill_app is a hard std::process::exit(0) that bypasses the plugin's normal CloseRequested save hook,
  // so without this explicit save the next launch wouldn't remember the last size/position.
  try { await saveWindowState(StateFlags.SIZE | StateFlags.POSITION); }
  catch (err) { console.error("saveWindowState pre-quit failed:", err); }
}

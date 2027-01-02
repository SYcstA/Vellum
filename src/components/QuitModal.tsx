import { invoke } from "@tauri-apps/api/core";
import { fromMain } from "../store/shared";
import { beforeQuit } from "../utils/quit";
import ConfirmModal from "./ConfirmModal";

/** Runs in the main window, also when a floating dock asks: only there may window state be saved. */
export const quitApp = fromMain("quitApp", () => async () => {
  try {
    await beforeQuit();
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

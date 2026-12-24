import { sendNotification } from "@tauri-apps/plugin-notification";
import { useAppStore } from "../store/useAppStore";
import { useFocusStore } from "../store/useFocusStore";
import { playChime } from "./chime";

/** Deadline reminder. Windows shows a toast silently unless a sound is named, and mutes that one in Do Not Disturb. */
export function sendReminder(toast: { title: string; body: string }): void {
  if (!useAppStore.getState().reminderSoundInDnd) {
    sendNotification({ ...toast, sound: "Default" });
    return;
  }
  sendNotification(toast);
  const { sound } = useFocusStore.getState();
  playChime("focus-done", sound === "off" ? "bell" : sound);
}

import { sendNotification } from "@tauri-apps/plugin-notification";
import { useAppStore } from "../store/useAppStore";
import { useFocusStore } from "../store/useFocusStore";
import { playChime } from "./chime";

/** Deadline reminders, with one sound for all of them. Windows shows a toast silently unless a sound is named, and mutes that one in Do Not Disturb. */
export function sendReminder(...toasts: { title: string; body: string }[]): void {
  if (!useAppStore.getState().reminderSoundInDnd) {
    toasts.forEach((toast, i) => sendNotification(i === 0 ? { ...toast, sound: "Default" } : toast));
    return;
  }
  toasts.forEach((toast) => sendNotification(toast));
  const { sound } = useFocusStore.getState();
  playChime("focus-done", sound === "off" ? "bell" : sound);
}

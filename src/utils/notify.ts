import { invoke } from "@tauri-apps/api/core";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";

/** Are notifications turned off in Windows? The notification plugin calls them allowed also then. */
export const notificationsOff = (): Promise<boolean> => invoke<boolean>("notifications_off").then(Boolean, () => false);
export const TURNED_OFF = "Windows shows no notifications from Vellum. Turn them on in Windows Settings → System → Notifications.";

/** Focus toast, silent: the chime is its sound. Asks for permission once if needed; a failure is only logged. */
export async function notify(title: string, body: string): Promise<void> {
  try {
    if (!(await isPermissionGranted())) await requestPermission();
    sendNotification({ title, body });
  } catch (err) {
    console.error("Notification failed:", err);
  }
}

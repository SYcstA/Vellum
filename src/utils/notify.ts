import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";

/** Focus toast, silent: the chime is its sound. Asks for permission once if needed; a failure is only logged. */
export async function notify(title: string, body: string): Promise<void> {
  try {
    if (!(await isPermissionGranted())) await requestPermission();
    sendNotification({ title, body });
  } catch (err) {
    console.error("Notification failed:", err);
  }
}

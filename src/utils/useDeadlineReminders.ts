import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification";
import { sendReminder } from "./reminderToast";
import { useAppStore } from "../store/useAppStore";
import { localDateStr } from "./date";
import { notificationsOff } from "./notify";
import { decideReminder, LAST_SUMMARY, ownReminders, ownToasts } from "./reminders";
import { keyedSingleFlight } from "./singleFlight";

const STATUS_KEY = "vellum_reminder_status";

/**
 * Send what is due and was not sent yet. Callers can overlap (interval,
 * scheduled-launch path, "reminder-check" event): calls with the same settings
 * share one run (no double toast); a call with changed ones runs after it, so it
 * is decided with those.
 */
const check = keyedSingleFlight(doCheck);
const checkAndNotify = () => { const { remindersEnabled, reminderTime } = useAppStore.getState(); return check(`${remindersEnabled} ${reminderTime}`); };

/** Last outcome, shown in Settings so a silent skip can be explained. */
function record(msg: string): void {
  try {
    const d = new Date();
    const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    localStorage.setItem(STATUS_KEY, `${hhmm} · ${msg}`);
  } catch { /* status is best-effort */ }
}

async function doCheck(): Promise<void> {
  const { remindersEnabled, reminderTime } = useAppStore.getState();
  await sendOwn(reminderTime, remindersEnabled ? await sendSummary(reminderTime) : []);
}

/** The reminders of single tasks, except those the summary has just named. */
async function sendOwn(time: string, named: string[]): Promise<void> {
  const due = () => ownReminders(useAppStore.getState().tasks, new Date(), time);
  // Turned off in Windows: they wait.
  if (due().length === 0 || await notificationsOff()) return;
  const own = due();
  await useAppStore.getState().markReminded(own.map((t) => t.id));
  const toasts = ownToasts(own.filter((t) => !named.includes(t.id)), new Date());
  if (toasts.length > 0) sendReminder(...toasts);
}

/** Today's summary, if the time has passed and none was sent today. Returns the tasks it names. */
async function sendSummary(time: string): Promise<string[]> {
  let last: string | null = null;
  try { last = localStorage.getItem(LAST_SUMMARY); } catch { /* treat as never notified */ }
  const { tasks, reminderLeadDays } = useAppStore.getState();
  const decision = decideReminder(new Date(), time, last, tasks, reminderLeadDays);
  if (!decision.send) { record(`skipped: ${decision.reason}`); return []; }
  const { named, ...toast } = decision.summary;
  try {
    // Same rule as the Settings "Send test" button: ask if not already allowed.
    // (Bailing out silently on a "no" is how reminders went missing while the test worked.)
    if (!(await isPermissionGranted())) {
      const answer = await requestPermission();
      if (answer !== "granted") record(`permission answer was "${answer}"; sending anyway`);
    }
    sendReminder(toast);
    localStorage.setItem(LAST_SUMMARY, localDateStr());
    record(`sent: ${toast.body}`);
    return named;
  } catch (err) {
    record(`error: ${String(err)}`);
    console.error("Deadline reminder failed:", err);
    return [];
  }
}

/**
 * Daily deadline toast: at the reminder time, or on app open if that time has
 * passed and nothing was sent today. The reminders of single tasks come at the
 * same time on their own day, also with the daily summary off. Checks on load and
 * every 60 s while the app runs. With "remind when closed" a Windows scheduled task also starts
 * Vellum hidden (`--reminder`) at that time: it shows the toast and exits.
 */
export function useDeadlineReminders(): void {
  const enabled = useAppStore((s) => s.remindersEnabled);
  const time = useAppStore((s) => s.reminderTime);
  const whenClosed = useAppStore((s) => s.reminderWhenClosed);
  const loaded = useAppStore((s) => s.loaded);

  useEffect(() => {
    if (!loaded) return;
    let cancelled = false;
    const run = () => { if (!cancelled) void checkAndNotify(); };
    run();
    const id = setInterval(run, 60_000);
    // The scheduled task fired while the app is already running.
    const unlisten = listen("reminder-check", run);
    return () => { cancelled = true; clearInterval(id); void unlisten.then((un) => un()); };
  }, [enabled, time, loaded]);

  // Keep the scheduled task in step with the settings (also heals a moved install).
  // Errors are expected in dev builds, so they are only logged.
  useEffect(() => {
    if (!whenClosed) return; // toggling it off already deleted the task
    invoke("set_reminder_task", { enabled: enabled && whenClosed, time })
      .catch((err) => console.debug("Reminder task not updated:", err));
  }, [enabled, whenClosed, time]);

  // Started by the scheduled task: once the data is loaded and the check has run,
  // give the toast a moment to be handed to Windows, then quit.
  useEffect(() => {
    if (!loaded) return;
    let stopped = false;
    invoke<boolean>("launched_for_reminder").then(async (hidden) => {
      if (!hidden || stopped) return;
      await checkAndNotify();
      // reminder_exit does nothing if the user opened Vellum in the meantime.
      setTimeout(() => { void invoke("reminder_exit"); }, 5000); // the longest chime takes 4 s
    }).catch(() => { /* not in Tauri */ });
    return () => { stopped = true; };
  }, [loaded]);
}

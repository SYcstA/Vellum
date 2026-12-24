import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { fromMain } from "../store/shared";
import { useAppStore } from "../store/useAppStore";
import { useFocusStore } from "../store/useFocusStore";
import { pendingTask, type FocusTask } from "./focusTimer";
import { closePill, enterMini, exitMini, sendView, type MiniCommand } from "./miniWindow";

/** Swap the dashboard for the pill while a session is on. The main window does it: it owns the pill. */
export const shrinkToPill = fromMain("shrinkToPill", () => (): void => {
  void enterMini(() => useFocusStore.getState().timer.phase !== "idle");
});

/** Start a session, shrinking to the pill if the user wants that. No-op while one runs. */
export function startSession(task: FocusTask | null): void {
  const focus = useFocusStore.getState();
  if (focus.begin(task) && focus.autoMini) shrinkToPill();
}

/** Main window side of the pill: feeds it the timer and runs its buttons. */
export function useMiniSync(): void {
  useEffect(() => {
    const send = () => sendView({
      timer: useFocusStore.getState().timer,
      theme: useAppStore.getState().widgetThemeColor,
    });
    const run: Record<MiniCommand, () => void> = {
      pause: () => useFocusStore.getState().pause(),
      resume: () => useFocusStore.getState().resume(),
      skip: () => useFocusStore.getState().stop(),
      start: () => { const f = useFocusStore.getState(); f.begin(pendingTask(f.timer.task, useAppStore.getState().tasks)); },
      expand: () => { exitMini().catch((err) => console.error("Could not reopen the dashboard:", err)); },
    };
    // The pill counts down by itself; it only needs to hear about real changes.
    const unsubscribe = useFocusStore.subscribe((s, prev) => {
      const a = s.timer, b = prev.timer;
      if (a.phase !== b.phase || a.running !== b.running || a.task !== b.task) send();
    });
    const unlisteners = [
      listen("mini-ready", send),
      listen<MiniCommand>("mini-command", (e) => run[e.payload]?.()),
      // Tray, second launch or taskbar brought the dashboard back.
      getCurrentWindow().onFocusChanged(({ payload }) => {
        if (payload) closePill().catch((err) => console.error("Closing the pill failed:", err));
      }),
    ];
    return () => { unsubscribe(); unlisteners.forEach((u) => void u.then((un) => un())); };
  }, []);
}

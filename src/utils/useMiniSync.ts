import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { fromMain } from "../store/shared";
import { useAppStore } from "../store/useAppStore";
import { useFocusStore } from "../store/useFocusStore";
import { pendingTask, type FocusTask } from "./focusTimer";
import { isWidgetShown } from "./floatWindows";
import { closePill, destroyPill, enterMini, exitMini, fitPill, sendView, type MiniCommand, type Point } from "./miniWindow";
import { dragEnd, getScreens, lookChanged, lookNow } from "./window";

const isFloating = () => useAppStore.getState().displayMode === "floating";
const setShrunk = (on: boolean): void => { useAppStore.setState({ focusShrunk: on }); };

/** Swap the dashboard, or in Floating mode just the Focus window, for the pill while a
 *  session is on. The main window does it: it owns the pill. */
export const shrinkToPill = fromMain("shrinkToPill", () => (): void => {
  const floating = isFloating();
  // Opened by this very click (To-Do's play button): it would only flash.
  if (floating && !isWidgetShown("focus")) setShrunk(true);
  void enterMini(() => useFocusStore.getState().timer.phase !== "idle" && isFloating() === floating, floating ? async () => setShrunk(true) : undefined)
    .then((ok) => { if (floating && !ok) setShrunk(false); });
});

/** The pill's way back. */
function expand(): void {
  const leave = isFloating() ? destroyPill() : exitMini();
  if (isFloating()) useAppStore.setState({ focusShrunk: false, isFocusOpen: true, widgetsHidden: false });
  leave.catch((err) => console.error("Could not leave the pill:", err));
}

/** Start a session, shrinking to the pill if the user wants that. No-op while one runs, unless it may `replace` it. */
export function startSession(task: FocusTask | null, replace = false): void {
  const focus = useFocusStore.getState();
  if (focus.begin(task, replace) && focus.autoMini) shrinkToPill();
}

const place = async (at?: Point): Promise<void> => {
  try { await fitPill(await getScreens(false), lookNow(), useAppStore.getState().dashboardPlace?.home, at); }
  catch (err) { console.error("Placing the pill failed:", err); }
};

/** Main window side of the pill: places it, feeds it the timer and runs its buttons. */
export function useMiniSync(): void {
  useEffect(() => {
    const send = () => sendView({
      timer: useFocusStore.getState().timer,
      theme: useAppStore.getState().widgetThemeColor,
      floating: isFloating(),
    });
    const run: Record<MiniCommand, () => void> = {
      pause: () => useFocusStore.getState().pause(),
      resume: () => useFocusStore.getState().resume(),
      skip: () => useFocusStore.getState().stop(),
      start: () => { const f = useFocusStore.getState(); f.begin(pendingTask(f.timer.task, useAppStore.getState().tasks)); },
      expand,
    };
    // The pill counts down by itself; it only needs to hear about real changes.
    const unsubscribe = useFocusStore.subscribe((s, prev) => {
      const a = s.timer, b = prev.timer;
      if (a.phase !== b.phase || a.running !== b.running || a.task !== b.task) send();
    });
    const unsubscribeApp = useAppStore.subscribe((s, prev) => {
      if (s.widgetThemeColor !== prev.widgetThemeColor) send();
      if (lookChanged(s, prev)) void place();
      // The other mode has the whole Focus widget in view.
      if (s.displayMode !== prev.displayMode) destroyPill().catch((err) => console.error("Closing the pill failed:", err));
      // Focus clicked in the dock: its window is the pill now.
      if (s.focusShrunk && prev.focusShrunk && s.isFocusOpen !== prev.isFocusOpen) expand();
    });
    const unlisteners = [
      listen("mini-ready", () => void place().then(send)),
      listen<Point>("mini-moved", (e) => void dragEnd().then(() => place(e.payload))),
      listen<MiniCommand>("mini-command", (e) => run[e.payload]?.()),
      // Tray, second launch or taskbar brought the dashboard back.
      getCurrentWindow().onFocusChanged(({ payload }) => {
        if (payload) closePill().catch((err) => console.error("Closing the pill failed:", err));
      }),
    ];
    return () => { unsubscribe(); unsubscribeApp(); unlisteners.forEach((u) => void u.then((un) => un())); };
  }, []);
}

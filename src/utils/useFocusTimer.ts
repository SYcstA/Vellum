import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useFocusStore } from "../store/useFocusStore";
import { remainingAt } from "./focusTimer";

/** Drives the focus timer. Mounted once, in the main window. */
export function useFocusTimer(): void {
  const running = useFocusStore((s) => s.timer.running);
  const phase = useFocusStore((s) => s.timer.phase);

  useEffect(() => {
    if (!running) return;
    const { tick } = useFocusStore.getState();
    tick(); // a restored session may turn out to be paused (see advance())
    const id = setInterval(tick, 1000);
    const unlisten = listen("focus-alarm", tick);
    return () => { clearInterval(id); void unlisten.then((un) => un()); };
  }, [running]);

  // Second clock in Rust, for when this window is hidden and its timers are slow.
  useEffect(() => {
    if (!running) return;
    const delayMs = Math.ceil(remainingAt(useFocusStore.getState().timer, Date.now()));
    invoke("set_focus_alarm", { delayMs }).catch((err) => console.error("Focus alarm failed:", err));
    return () => { invoke("set_focus_alarm", { delayMs: null }).catch(() => { /* nothing to cancel */ }); };
  }, [running, phase]);
}

import { create } from "zustand";
import {
  IDLE, advance, describeFocus, parseFocus, pause, restore, resume, start, stop,
  type FocusEvent, type FocusState, type FocusTask, type Step,
} from "../utils/focusTimer";
import { CHIMES, playChime, type ChimeId } from "../utils/chime";
import { notify } from "../utils/notify";
import { logAction } from "./db";
import { shared } from "./shared";
import { useAppStore } from "./useAppStore";

const KEY = "vellum_focus";
export const MAX_FOCUS_MIN = 180;
export const MAX_BREAK_MIN = 60;
/** While running, the state is written this often; a crash loses at most this much. */
const SAVE_EVERY_MS = 15_000;

interface FocusStore {
  timer: FocusState;
  focusMin: number;
  breakMin: number;
  /** Shrink the dashboard to the pill when a session starts. */
  autoMini: boolean;
  /** Ask before a session starts from a task. */
  askFirst: boolean;
  /** Chime at the end of a session and of a break. */
  sound: ChimeId;
  /** False when a session was already in progress: it is left alone, unless `replace` stops it first. */
  begin: (task: FocusTask | null, replace?: boolean) => boolean;
  tick: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  reset: () => void;
  setLengths: (focusMin: number, breakMin: number) => void;
  setAutoMini: (on: boolean) => void;
  setAskFirst: (on: boolean) => void;
  setSound: (sound: ChimeId) => void;
}

/* Kept out of useAppStore on purpose: that store writes its whole state to
 * localStorage on every set(), and this one changes every second. */

function load(): Pick<FocusStore, "timer" | "focusMin" | "breakMin" | "autoMini" | "askFirst" | "sound"> {
  let saved: Record<string, unknown> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { /* use defaults */ }
  const minutes = (v: unknown, max: number, fallback: number) =>
    typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= max ? v : fallback;
  return {
    timer: restore(parseFocus(JSON.stringify(saved.timer ?? null))),
    focusMin: minutes(saved.focusMin, MAX_FOCUS_MIN, 25),
    breakMin: minutes(saved.breakMin, MAX_BREAK_MIN, 5),
    autoMini: saved.autoMini !== false,
    askFirst: saved.askFirst !== false,
    // Until 0.4 was finished this was on/off.
    sound: saved.sound === false ? "off" : CHIMES.find((c) => c.id === saved.sound)?.id ?? "bell",
  };
}

let savedAt = 0;

/** Log, toast and chime for a finished step. Best-effort: the timer never waits for it. */
async function report(event: FocusEvent, breakMin: number, sound: ChimeId): Promise<void> {
  if (event.type === "focus-done" || event.type === "break-done") playChime(event.type, sound);
  if (event.type === "focus-done") {
    const what = event.task ? `"${event.task.title}", ` : "";
    void notify("Focus done", `${what}${event.minutes} min. Take a ${breakMin} min break.`);
  } else if (event.type === "break-done") {
    void notify("Break over", "Ready for the next session.");
  }
  const line = describeFocus(event);
  if (!line) return;
  try {
    await logAction(line.actionType, line.detail);
    const { refreshLogs, refreshFocusLog } = useAppStore.getState();
    await Promise.all([refreshLogs(), refreshFocusLog()]);
  } catch (err) {
    console.error("Focus log failed:", err);
  }
}

export const useFocusStore = shared("useFocusStore", () => create<FocusStore>()((set, get) => {
  const save = () => {
    const { timer, focusMin, breakMin, autoMini, askFirst, sound } = get();
    savedAt = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify({ timer, focusMin, breakMin, autoMini, askFirst, sound })); } catch { /* best-effort */ }
  };
  const apply = ({ state, event }: Step) => {
    set({ timer: state });
    save();
    if (event) void report(event, get().breakMin, get().sound);
  };
  return {
    ...load(),
    begin: (task, replace) => {
      if (replace && get().timer.phase !== "idle") get().stop();
      if (get().timer.phase !== "idle") return false;
      apply({ state: start(Date.now(), get().focusMin, task), event: null });
      return true;
    },
    tick: () => {
      const { timer, breakMin } = get();
      if (!timer.running) return;
      const now = Date.now();
      const step = advance(timer, now, breakMin);
      if (step.event || !step.state.running || now - savedAt >= SAVE_EVERY_MS) apply(step);
      else set({ timer: step.state });
    },
    pause: () => apply(pause(get().timer, Date.now(), get().breakMin)),
    resume: () => apply({ state: resume(get().timer, Date.now()), event: null }),
    stop: () => {
      get().tick(); // settle a sleep gap first, so it is not counted
      apply(stop(get().timer, Date.now()));
    },
    reset: () => apply({ state: IDLE, event: null }),
    setLengths: (focusMin, breakMin) => { set({ focusMin, breakMin }); save(); },
    setAutoMini: (autoMini) => { set({ autoMini }); save(); },
    setAskFirst: (askFirst) => { set({ askFirst }); save(); },
    setSound: (sound) => { set({ sound }); save(); },
  };
}));

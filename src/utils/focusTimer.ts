/** Focus timer rules. Pure: every function takes "now" and returns the next state. */

export type FocusTask = { id: string; title: string };
export type FocusState = {
  phase: "idle" | "focus" | "break";
  running: boolean;
  remainingMs: number;
  durationMs: number;
  lastTick: number;
  task: FocusTask | null;
  pausedByGap: boolean;
};
export type FocusEvent =
  | { type: "focus-done"; minutes: number; task: FocusTask | null }
  | { type: "break-done" }
  | { type: "stopped"; minutes: number; total: number; task: FocusTask | null }
  | { type: "gap" };
export type Step = { state: FocusState; event: FocusEvent | null };

export const IDLE: FocusState = { phase: "idle", running: false, remainingMs: 0, durationMs: 0, lastTick: 0, task: null, pausedByGap: false };

const MIN = 60_000;
/** Ticks come every second (at worst once a minute in a hidden window). A longer
 *  hole means the PC slept or Vellum was closed; that time is not focus time. */
const GAP_MS = 120_000;

export function start(now: number, minutes: number, task: FocusTask | null): FocusState {
  return { phase: "focus", running: true, remainingMs: minutes * MIN, durationMs: minutes * MIN, lastTick: now, task, pausedByGap: false };
}

function idle(task: FocusTask | null): FocusState {
  return { ...IDLE, task };
}

/** Time left at `now`, for display. A clock set back never adds time. */
export function remainingAt(state: FocusState, now: number): number {
  if (!state.running) return state.remainingMs;
  return Math.max(0, state.remainingMs - Math.max(0, now - state.lastTick));
}

export function advance(state: FocusState, now: number, breakMin: number): Step {
  if (!state.running) return { state, event: null };
  if (now - state.lastTick > GAP_MS) {
    return state.phase === "break"
      ? { state: idle(state.task), event: null }
      : { state: { ...state, running: false, pausedByGap: true }, event: { type: "gap" } };
  }
  const remainingMs = remainingAt(state, now);
  if (remainingMs > 0) return { state: { ...state, remainingMs, lastTick: now }, event: null };
  if (state.phase === "break") return { state: idle(state.task), event: { type: "break-done" } };
  return {
    state: { ...state, phase: "break", remainingMs: breakMin * MIN, durationMs: breakMin * MIN, lastTick: now },
    event: { type: "focus-done", minutes: Math.round(state.durationMs / MIN), task: state.task },
  };
}

export function pause(state: FocusState, now: number, breakMin: number): Step {
  const step = advance(state, now, breakMin);
  return step.event ? step : { state: { ...step.state, running: false }, event: null };
}

export function resume(state: FocusState, now: number): FocusState {
  if (state.phase === "idle" || state.running) return state;
  return { ...state, running: true, lastTick: now, pausedByGap: false };
}

/** A saved session after a restart: whatever the pause was, it was not focus time. */
export function restore(state: FocusState): FocusState {
  if (!state.running) return state;
  return state.phase === "focus" ? { ...state, running: false, pausedByGap: true } : idle(state.task);
}

/** End early. Under a minute of focus is not worth a log line. */
export function stop(state: FocusState, now: number): Step {
  const minutes = Math.floor((state.durationMs - remainingAt(state, now)) / MIN);
  const total = Math.round(state.durationMs / MIN);
  const event = state.phase === "focus" && minutes >= 1 ? { type: "stopped" as const, minutes, total, task: state.task } : null;
  return { state: idle(state.task), event };
}

/** mm:ss; minutes keep counting past 59 ("180:00"). */
export function formatClock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function formatTotal(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function clampMinutes(raw: string, max: number, fallback: number): number {
  const n = parseInt(raw, 10);
  return Number.isNaN(n) ? fallback : Math.min(max, Math.max(1, n));
}

/** Activity Log line. " · " separates log segments, so it can't stay in a title. */
export function describeFocus(e: FocusEvent): { actionType: string; detail: string } | null {
  if (e.type !== "focus-done" && e.type !== "stopped") return null;
  const on = e.task ? ` on "${e.task.title.replace(/ · /g, " - ")}"` : "";
  return e.type === "focus-done"
    ? { actionType: "FOCUS_COMPLETED", detail: `Focused ${e.minutes} min${on}` }
    : { actionType: "FOCUS_STOPPED", detail: `Stopped focus after ${e.minutes} of ${e.total} min${on}` };
}

/** Today's completed sessions, read back from the Activity Log. */
export function focusToday(logs: { timestamp: string; actionType: string; detail: string }[], today: string): { sessions: number; minutes: number } {
  let sessions = 0;
  let minutes = 0;
  for (const l of logs) {
    if (l.actionType !== "FOCUS_COMPLETED" || !l.timestamp.startsWith(today)) continue;
    sessions += 1;
    minutes += Number(/^Focused (\d+) min/.exec(l.detail)?.[1] ?? 0);
  }
  return { sessions, minutes };
}

/** Saved state from localStorage; anything unexpected means "no timer". */
export function parseFocus(raw: string | null): FocusState {
  try {
    const s = JSON.parse(raw ?? "");
    const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
    const taskOk = s.task === null || (typeof s.task?.id === "string" && typeof s.task?.title === "string");
    if (!["idle", "focus", "break"].includes(s.phase) || !num(s.remainingMs) || !num(s.durationMs) || !num(s.lastTick) || !taskOk) return IDLE;
    return {
      phase: s.phase, running: s.running === true && s.phase !== "idle", remainingMs: s.remainingMs, durationMs: s.durationMs,
      lastTick: s.lastTick, task: s.task, pausedByGap: s.pausedByGap === true,
    };
  } catch {
    return IDLE;
  }
}

/** The chosen task as it is now, or null once it is finished or deleted. */
export function pendingTask(task: FocusTask | null, tasks: { id: string; text: string; completed: boolean }[]): FocusTask | null {
  const found = tasks.find((t) => t.id === task?.id && !t.completed);
  return found ? { id: found.id, title: found.text } : null;
}

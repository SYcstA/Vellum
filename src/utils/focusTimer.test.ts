import { describe, expect, it } from "vitest";
import {
  IDLE, advance, clampMinutes, describeFocus, focusToday, formatClock, formatTotal,
  parseFocus, pause, pendingTask, remainingAt, resume, start, stop,
} from "./focusTimer";

const MIN = 60_000;
const T0 = 1_800_000_000_000;
const task = { id: "t7", title: "Write report" };

/** Tick every second so no step looks like a sleep gap. */
function run(s = start(T0, 25, task), from = T0, to = T0) {
  const events = [];
  for (let t = from + 1000; t <= to; t += 1000) {
    const r = advance(s, t, 5);
    s = r.state;
    if (r.event) events.push(r.event);
  }
  return { state: s, events };
}

describe("a normal session", () => {
  it("starts with the full time, running, on the task", () => {
    expect(start(T0, 25, task)).toMatchObject({ phase: "focus", running: true, remainingMs: 1_500_000, durationMs: 1_500_000, task });
  });

  it("is still focusing one second before the end", () => {
    const r = run(undefined, T0, T0 + 25 * MIN - 1000);
    expect(r.events).toEqual([]);
    expect(r.state).toMatchObject({ phase: "focus", remainingMs: 1000 });
  });

  it("ends exactly at 25 min, once, and starts the break", () => {
    const r = run(undefined, T0, T0 + 25 * MIN);
    expect(r.events).toEqual([{ type: "focus-done", minutes: 25, task }]);
    expect(r.state).toMatchObject({ phase: "break", running: true, remainingMs: 300_000 });
  });

  it("goes idle after the break, keeps the task, and does not loop", () => {
    const r = run(undefined, T0, T0 + 90 * MIN);
    expect(r.events.map((e) => e.type)).toEqual(["focus-done", "break-done"]);
    expect(r.state).toMatchObject({ phase: "idle", running: false, task });
  });
});

describe("pause, resume, stop", () => {
  it("does not count paused time", () => {
    let s = run(undefined, T0, T0 + 10 * MIN).state;
    s = pause(s, T0 + 10 * MIN, 5).state;
    expect(s).toMatchObject({ running: false, remainingMs: 900_000 });
    expect(advance(s, T0 + 60 * MIN, 5)).toEqual({ state: s, event: null });
    s = resume(s, T0 + 60 * MIN);
    expect(remainingAt(s, T0 + 61 * MIN)).toBe(840_000);
  });

  it("pausing at the very end finishes the session instead", () => {
    const s = run(undefined, T0, T0 + 25 * MIN - 1000).state;
    const r = pause(s, T0 + 25 * MIN, 5);
    expect(r.event?.type).toBe("focus-done");
    expect(r.state.phase).toBe("break");
  });

  it("reports whole minutes when stopped early", () => {
    const s = run(undefined, T0, T0 + 12 * MIN + 59_000).state;
    const r = stop(s, T0 + 12 * MIN + 59_000);
    expect(r.event).toEqual({ type: "stopped", minutes: 12, total: 25, task });
    expect(r.state).toMatchObject({ phase: "idle", task });
  });

  it("says nothing when stopped before one minute, or during a break", () => {
    const s = run(undefined, T0, T0 + 59_000).state;
    expect(stop(s, T0 + 59_000).event).toBeNull();
    expect(stop(run(undefined, T0, T0 + 26 * MIN).state, T0 + 26 * MIN).event).toBeNull();
  });
});

describe("sleep, quit and clock changes", () => {
  it("a 120 s hole still counts as running", () => {
    const r = advance(start(T0, 25, task), T0 + 120_000, 5);
    expect(r.event).toBeNull();
    expect(r.state).toMatchObject({ running: true, remainingMs: 1_380_000 });
  });

  it("a longer hole pauses at the last tick and does not count", () => {
    const s = run(undefined, T0, T0 + 5 * MIN).state;
    const r = advance(s, T0 + 5 * MIN + 120_001, 5);
    expect(r.event).toEqual({ type: "gap" });
    expect(r.state).toMatchObject({ phase: "focus", running: false, pausedByGap: true, remainingMs: 1_200_000 });
  });

  it("sleeping past the end never completes the session", () => {
    const r = advance(start(T0, 25, task), T0 + 8 * 60 * MIN, 5);
    expect(r.event).toEqual({ type: "gap" });
    expect(r.state.phase).toBe("focus");
  });

  it("sleeping through a break ends it silently", () => {
    const s = run(undefined, T0, T0 + 26 * MIN).state;
    const r = advance(s, T0 + 5 * 60 * MIN, 5);
    expect(r).toMatchObject({ event: null, state: { phase: "idle" } });
  });

  it("the gap note goes away on resume", () => {
    const s = advance(start(T0, 25, task), T0 + 60 * MIN, 5).state;
    expect(resume(s, T0 + 61 * MIN)).toMatchObject({ running: true, pausedByGap: false });
  });

  it("a clock set back never adds time", () => {
    const s = run(undefined, T0, T0 + 5 * MIN).state;
    const r = advance(s, T0 - 60 * MIN, 5);
    expect(r.event).toBeNull();
    expect(r.state.remainingMs).toBe(1_200_000);
    expect(remainingAt(s, T0 - 60 * MIN)).toBe(1_200_000);
    expect(advance(r.state, T0 - 60 * MIN + 1000, 5).state.remainingMs).toBe(1_199_000);
  });
});

describe("text", () => {
  it("formats the clock, rounding partial seconds up", () => {
    expect([1_500_000, 1_499_001, 61_000, 999, 0, 10_800_000].map(formatClock))
      .toEqual(["25:00", "25:00", "01:01", "00:01", "00:00", "180:00"]);
  });

  it("formats totals", () => {
    expect([0, 25, 60, 75].map(formatTotal)).toEqual(["0m", "25m", "1h", "1h 15m"]);
  });

  it("writes the log lines", () => {
    expect(describeFocus({ type: "focus-done", minutes: 25, task })).toEqual({ actionType: "FOCUS_COMPLETED", detail: 'Focused 25 min on "Write report"' });
    expect(describeFocus({ type: "focus-done", minutes: 25, task: null })).toEqual({ actionType: "FOCUS_COMPLETED", detail: "Focused 25 min" });
    expect(describeFocus({ type: "stopped", minutes: 12, total: 25, task })).toEqual({ actionType: "FOCUS_STOPPED", detail: 'Stopped focus after 12 of 25 min on "Write report"' });
    expect(describeFocus({ type: "break-done" })).toBeNull();
    expect(describeFocus({ type: "gap" })).toBeNull();
  });

  it("keeps a title with the log's own separator in one piece", () => {
    const d = describeFocus({ type: "focus-done", minutes: 25, task: { id: "t1", title: 'A · B "x"' } });
    expect(d?.detail.split(" · ")).toHaveLength(1);
    expect(d?.detail).toContain('A - B "x"');
  });
});

describe("focusToday", () => {
  const log = (timestamp: string, actionType: string, detail: string) => ({ timestamp, actionType, detail });
  it("sums only today's completed sessions", () => {
    expect(focusToday([
      log("2026-12-24 09:00:00", "FOCUS_COMPLETED", 'Focused 25 min on "Focused 99 min"'),
      log("2026-12-24 10:00:00", "FOCUS_COMPLETED", "Focused 50 min"),
      log("2026-12-24 11:00:00", "FOCUS_STOPPED", "Stopped focus after 12 of 25 min"),
      log("2026-12-23 23:59:59", "FOCUS_COMPLETED", "Focused 25 min"),
      log("2026-12-24 12:00:00", "TASK_CREATED", 'Created task: "Focused 25 min"'),
    ], "2026-12-24")).toEqual({ sessions: 2, minutes: 75 });
  });
});

describe("pendingTask", () => {
  const tasks = [{ id: "t1", text: "Done", completed: true }, { id: "t7", text: "Write final report", completed: false }];
  it("uses the current title, and drops finished, deleted or missing tasks", () => {
    expect(pendingTask(task, tasks)).toEqual({ id: "t7", title: "Write final report" });
    expect(pendingTask({ id: "t1", title: "Done" }, tasks)).toBeNull();
    expect(pendingTask({ id: "t99", title: "Gone" }, tasks)).toBeNull();
    expect(pendingTask(null, tasks)).toBeNull();
  });
});

describe("clampMinutes", () => {
  it("keeps whole minutes in range and falls back on junk", () => {
    expect(["25", "0", "-3", "999", "", "abc", "12.9"].map((v) => clampMinutes(v, 180, 25)))
      .toEqual([25, 1, 1, 180, 25, 25, 12]);
  });
});

describe("parseFocus", () => {
  it("round-trips a running session", () => {
    const s = start(T0, 25, task);
    expect(parseFocus(JSON.stringify(s))).toEqual(s);
  });
  it("an idle timer can never be running", () => {
    expect(parseFocus(JSON.stringify({ ...IDLE, running: true })).running).toBe(false);
  });
  it("falls back to idle on anything broken", () => {
    const bad = [null, "", "{", "null", "[]", '{"phase":"nap"}',
      JSON.stringify({ ...start(T0, 25, task), remainingMs: "soon" }),
      JSON.stringify({ ...start(T0, 25, task), remainingMs: -5 }),
      JSON.stringify({ ...start(T0, 25, task), task: { id: 7 } })];
    for (const raw of bad) expect(parseFocus(raw), String(raw)).toEqual(IDLE);
  });
});

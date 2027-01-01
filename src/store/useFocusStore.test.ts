import { beforeEach, describe, expect, it, vi } from "vitest";

const logAction = vi.fn(async (_type: string, _detail: string) => {});
const refreshLogs = vi.fn(async () => {});
const refreshFocusLog = vi.fn(async () => {});
const notify = vi.fn(async (_title: string, _body: string) => {});
vi.mock("./db", () => ({ logAction }));
vi.mock("./useAppStore", () => ({ useAppStore: { getState: () => ({ refreshLogs, refreshFocusLog }) } }));
vi.mock("../utils/notify", () => ({ notify }));
const playChime = vi.fn((_kind: string, _sound: string) => {});
vi.mock("../utils/chime", async (original) => ({ ...(await original<typeof import("../utils/chime")>()), playChime }));

const T0 = new Date("2026-12-24T09:00:00").getTime();
const task = { id: "t7", title: "Write report" };

/** A fresh module = a fresh app launch (state comes back from localStorage only). */
async function launch() {
  vi.resetModules();
  return (await import("./useFocusStore")).useFocusStore;
}
function seconds(store: Awaited<ReturnType<typeof launch>>, n: number) {
  for (let i = 0; i < n; i++) { vi.advanceTimersByTime(1000); store.getState().tick(); }
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

describe("useFocusStore", () => {
  it("one session gives exactly one log line and one toast, then breaks", async () => {
    const s = await launch();
    s.getState().begin(task);
    seconds(s, 25 * 60);
    s.getState().tick(); // the alarm and the interval can fire together
    expect(logAction.mock.calls).toEqual([["FOCUS_COMPLETED", 'Focused 25 min on "Write report"']]);
    expect(notify.mock.calls).toEqual([["Focus done", '"Write report", 25 min. Take a 5 min break.']]);
    expect(s.getState().timer.phase).toBe("break");
    await vi.waitFor(() => expect(refreshLogs).toHaveBeenCalledTimes(1));
    expect(refreshFocusLog).toHaveBeenCalledTimes(1);
    seconds(s, 5 * 60);
    expect(notify.mock.calls[1]).toEqual(["Break over", "Ready for the next session."]);
    expect(s.getState().timer).toMatchObject({ phase: "idle", task });
    expect(logAction).toHaveBeenCalledTimes(1);
  });

  it("chimes once at the end of focus and once, differently, at the end of the break", async () => {
    const s = await launch();
    s.getState().begin(null);
    seconds(s, 25 * 60 - 1);
    expect(playChime.mock.calls).toEqual([]);
    seconds(s, 1);
    s.getState().tick();
    expect(playChime.mock.calls).toEqual([["focus-done", "bell"]]);
    seconds(s, 5 * 60);
    expect(playChime.mock.calls).toEqual([["focus-done", "bell"], ["break-done", "bell"]]);
  });

  it("no chime on stop or skip, and none with sound off (kept after a restart)", async () => {
    let s = await launch();
    expect(s.getState().sound).toBe("bell");
    s.getState().begin(null);
    seconds(s, 120);
    s.getState().stop();
    s.getState().setSound("off");
    s = await launch();
    expect(s.getState().sound).toBe("off");
    s.getState().begin(null);
    seconds(s, 30 * 60);
    expect(notify).toHaveBeenCalledTimes(2);
    expect(playChime.mock.calls).toEqual([["focus-done", "off"], ["break-done", "off"]]);
  });

  it("plays the chosen sound, also after a restart", async () => {
    let s = await launch();
    s.getState().setSound("gong");
    s = await launch();
    s.getState().begin(null);
    seconds(s, 25 * 60);
    expect(playChime.mock.calls).toEqual([["focus-done", "gong"]]);
  });

  it.each([[true, "bell"], [false, "off"], ["marimba", "marimba"], ["airhorn", "bell"], [undefined, "bell"]])("reads a saved sound of %j as %s", async (saved, expected) => {
    localStorage.setItem("vellum_focus", JSON.stringify({ sound: saved }));
    expect((await launch()).getState().sound).toBe(expected);
  });

  it("no chime when the PC slept through the end", async () => {
    const s = await launch();
    s.getState().begin(null);
    seconds(s, 60);
    vi.advanceTimersByTime(3 * 3600_000);
    s.getState().tick();
    expect(s.getState().timer.running).toBe(false);
    expect(playChime.mock.calls).toEqual([]);
  });

  it("a failed log write does not stop the timer or the toast", async () => {
    logAction.mockRejectedValueOnce(new Error("db locked"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const s = await launch();
    s.getState().begin(null);
    seconds(s, 25 * 60 + 10);
    expect(notify).toHaveBeenCalledWith("Focus done", "25 min. Take a 5 min break.");
    expect(s.getState().timer.phase).toBe("break");
    expect(s.getState().timer.remainingMs).toBe(290_000);
    await vi.waitFor(() => expect(err).toHaveBeenCalled());
  });

  it("begin never replaces a session in progress", async () => {
    const s = await launch();
    s.getState().begin(task);
    seconds(s, 60);
    expect(s.getState().begin({ id: "t9", title: "Other" })).toBe(false);
    expect(s.getState().timer).toMatchObject({ task, remainingMs: 1_440_000 });
  });

  it("comes back paused after the app was closed mid-session", async () => {
    let s = await launch();
    s.getState().begin(task);
    seconds(s, 600);
    vi.advanceTimersByTime(3 * 60 * 60 * 1000);
    s = await launch();
    s.getState().tick();
    expect(s.getState().timer).toMatchObject({ phase: "focus", running: false, pausedByGap: true, remainingMs: 900_000, task });
    expect(notify).not.toHaveBeenCalled();
    expect(logAction).not.toHaveBeenCalled();
  });

  it("a quick restart also comes back paused, never finished", async () => {
    let s = await launch();
    s.getState().begin(task);
    seconds(s, 24 * 60);
    vi.advanceTimersByTime(90_000);
    s = await launch();
    s.getState().tick();
    expect(s.getState().timer).toMatchObject({ phase: "focus", running: false, pausedByGap: true, remainingMs: 60_000 });
    expect(logAction).not.toHaveBeenCalled();
  });

  it("a restart during a break goes straight to ready", async () => {
    let s = await launch();
    s.getState().begin(task);
    seconds(s, 26 * 60);
    expect(s.getState().timer.phase).toBe("break");
    s = await launch();
    expect(s.getState().timer).toMatchObject({ phase: "idle", running: false, task });
  });

  it("stop right after waking does not count the sleep", async () => {
    const s = await launch();
    s.getState().begin(task);
    seconds(s, 120);
    vi.advanceTimersByTime(60 * 60 * 1000);
    s.getState().stop();
    expect(logAction.mock.calls).toEqual([["FOCUS_STOPPED", 'Stopped focus after 2 of 25 min on "Write report"']]);
    expect(s.getState().timer.phase).toBe("idle");
  });

  it("remembers lengths and the pill setting, and uses them", async () => {
    let s = await launch();
    expect(s.getState()).toMatchObject({ focusMin: 25, breakMin: 5, autoMini: true, askFirst: true });
    s.getState().setLengths(50, 10);
    s.getState().setAskFirst(false);
    s.getState().setAutoMini(false);
    s = await launch();
    expect(s.getState()).toMatchObject({ focusMin: 50, breakMin: 10, autoMini: false, askFirst: false });
    s.getState().begin(task);
    expect(s.getState().timer.durationMs).toBe(3_000_000);
  });

  it("asks after an update from a version that did not", async () => {
    localStorage.setItem("vellum_focus", '{"focusMin":50,"autoMini":false}');
    expect((await launch()).getState()).toMatchObject({ focusMin: 50, autoMini: false, askFirst: true });
  });

  it("begin can replace a session, which is logged as stopped", async () => {
    const s = await launch();
    s.getState().begin(task);
    seconds(s, 120);
    expect(s.getState().begin({ id: "t9", title: "Other" }, true)).toBe(true);
    expect(s.getState().timer).toMatchObject({ phase: "focus", remainingMs: 1_500_000, task: { id: "t9" } });
    expect(logAction.mock.calls).toEqual([["FOCUS_STOPPED", 'Stopped focus after 2 of 25 min on "Write report"']]);
  });

  it("broken settings fall back to 25/5", async () => {
    localStorage.setItem("vellum_focus", '{"focusMin":"x","breakMin":-4,"timer":7}');
    const s = await launch();
    expect(s.getState()).toMatchObject({ focusMin: 25, breakMin: 5, autoMini: true, timer: { phase: "idle" } });
  });

  it("reset forgets the task without logging", async () => {
    const s = await launch();
    s.getState().begin(task);
    seconds(s, 300);
    expect(s.getState().timer.phase).toBe("focus");
    s.getState().reset();
    expect(s.getState().timer).toMatchObject({ phase: "idle", task: null });
    expect(logAction).not.toHaveBeenCalled();
    expect((await launch()).getState().timer.phase).toBe("idle");
  });
});

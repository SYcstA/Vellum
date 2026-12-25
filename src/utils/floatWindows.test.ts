import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const native = vi.hoisted(() => ({
  reminder: false, signIn: false, mainVisible: false, dragging: false,
  listeners: new Map<string, Set<(e: { payload: unknown }) => void>>(),
  monitors: [] as unknown[],
}));
const invoke = vi.hoisted(() => vi.fn(async (cmd: string, args?: any): Promise<unknown> => {
  if (cmd === "launched_for_reminder") return native.reminder;
  if (cmd === "launched_at_sign_in") return native.signIn;
  if (cmd === "is_dragging") return native.dragging;
  calls.push([cmd, args?.name ?? args?.names?.join("+") ?? args?.on ?? args?.text].filter((x) => x !== undefined).join(" "));
  return null;
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke, convertFileSrc: (p: string) => p }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, cb: (e: { payload: unknown }) => void) => {
    const set = native.listeners.get(name) ?? native.listeners.set(name, new Set()).get(name)!;
    set.add(cb);
    return () => { set.delete(cb); };
  },
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    show: async () => { calls.push("main show"); }, hide: async () => { calls.push("main hide"); },
    unminimize: async () => {}, setFocus: async () => {}, isVisible: async () => native.mainVisible,
  }),
  availableMonitors: async () => native.monitors, primaryMonitor: async () => native.monitors[0] ?? null, currentMonitor: async () => null,
}));
const pages = vi.hoisted(() => new Map<string, EventTarget>());
const openWidget = vi.hoisted(() => vi.fn((name: string): unknown => {
  calls.push(`open ${name}`);
  const page = new EventTarget();
  page.addEventListener("vellum-close", () => calls.push(`flush ${name}`));
  pages.set(name, page);
  return page;
}));
// jsdom's screen has no events.
const screenEvents = new EventTarget();
Object.assign(window.screen, { addEventListener: screenEvents.addEventListener.bind(screenEvents), removeEventListener: screenEvents.removeEventListener.bind(screenEvents), dispatchEvent: screenEvents.dispatchEvent.bind(screenEvents) });
vi.mock("../store/shared", async (original) => ({ ...(await original<object>()), openWidget }));

import { useAppStore } from "../store/useAppStore";
import { useSoundStore } from "../store/useSoundStore";
import { DOCK, closeWidget, floatPlacement, floatRecord, startDisplayMode, syncWindows, tidyFloating, wantedWindows, widgetReady } from "./floatWindows";
import { BAR, tidyScreen } from "./layout";
import { toScreen, type Screen } from "./zoom";

const screen = (name: string, x: number, y: number, width: number, height: number, scale = 1): Screen => ({ name, x, y, width, height, scale });
const laptop = screen("A", 0, 0, 1920, 1032);
const right = screen("B", 1920, 40, 2560, 1400, 1.5);
const HOME = { width: 1920, height: 1032 };

describe("floatPlacement (logical, saved from the work area's corner) → physical", () => {
  const saved = { x: 100, y: 50, width: 400, height: 300 };
  it("puts a window back on the monitor it was on, in that monitor's scale", () => {
    expect(floatPlacement("todo", { ...saved, monitor: "A" }, [laptop, right])).toMatchObject({ x: 100, y: 50, width: 400, height: 300 });
    expect(floatPlacement("todo", { ...saved, monitor: "B" }, [laptop, right])).toMatchObject({ x: 2070, y: 115, width: 600, height: 450 });
  });
  it("keeps the same logical spot and size when the scale changed", () => {
    expect(floatPlacement("todo", { ...saved, monitor: "A" }, [{ ...laptop, scale: 1.25 }])).toMatchObject({ x: 125, y: 63, width: 500, height: 375 });
  });
  it("moves to the first monitor when its own is gone, wholly on screen", () => {
    expect(floatPlacement("todo", { x: 1500, y: 900, width: 500, height: 400, monitor: "B" }, [laptop])).toMatchObject({ x: 1420, y: 632, width: 500, height: 400 });
  });
  it("pulls a window that hangs over an edge back in", () => {
    expect(floatPlacement("todo", { ...saved, x: -90, y: -5, monitor: "A" }, [laptop])).toMatchObject({ x: 0, y: 0 });
  });
  it("keeps the size between the widget's minimum and the screen", () => {
    expect(floatPlacement("calendar", { ...saved, width: 10, height: 10, monitor: "A" }, [laptop])).toMatchObject({ width: 300, height: 340 });
    expect(floatPlacement("calendar", { ...saved, width: 9000, height: 9000, monitor: "A" }, [laptop])).toMatchObject({ x: 0, y: 0, width: 1920, height: 1032 });
    expect(floatPlacement("calendar", { ...saved, monitor: "A" }, [screen("A", 0, 0, 280, 300)])).toMatchObject({ x: 0, y: 0, width: 280, height: 300 });
  });
  it.each([undefined, { pin: true }, { x: NaN, y: 1, width: 400, height: 300 }])("starts at a tidy place without a usable one (%j)", (junk) => {
    const all = (["todo", "calendar", "notes", "log", "focus", "sound"] as const).map((n) => floatPlacement(n, junk, [laptop])!);
    const left = Math.min(...all.map((r) => r.x)), end = Math.max(...all.map((r) => r.x + r.width));
    expect(left).toBeGreaterThanOrEqual(16);
    expect(end).toBeLessThanOrEqual(1920 - 16);
    const dock = floatPlacement("dock", junk, [laptop])!;
    expect(dock).toMatchObject({ x: (1920 - DOCK.width) / 2, y: 1032 - DOCK.height - 16, ...DOCK });
    for (const r of all) expect(r.y + r.height).toBeLessThanOrEqual(dock.y);
  });
  it("gives the dock its own size, whatever was saved, with its middle where it was", () => {
    expect(floatPlacement("dock", { x: 590, y: 5, width: 740, height: 900, monitor: "A" }, [laptop])).toMatchObject({ x: 640, y: 5, ...DOCK });
    expect(floatPlacement("dock", { x: 5, y: 5, ...DOCK, monitor: "A" }, [laptop])).toMatchObject({ x: 5, y: 5, ...DOCK });
  });
  it.each([
    { size: 2, s: laptop }, { size: 1.5, s: laptop }, { size: 0.5, s: laptop }, { size: 1, s: right }, { size: 1, s: screen("L", 0, 0, 3840, 2064) },
  ])("keeps the middle of the wider dock of v0.4 at Size $size on $s.name", ({ size, s }) => {
    const look = { size, fit: true }, saved = { x: 200, y: 5, width: 740, height: 68, monitor: s.name!, home: HOME };
    const before = toScreen(saved, s, look), now = floatPlacement("dock", saved, [s], look)!;
    expect(now.width).toBeLessThan(before.width);
    expect(Math.abs(now.x + now.width / 2 - before.x - before.width / 2)).toBeLessThanOrEqual(1);
  });
  it("lays out tidily for the size, and for the monitor the dashboard was made for", () => {
    const big = floatPlacement("dock", undefined, [laptop], { size: 2, fit: false })!;
    expect(big).toEqual({ x: (1920 - 2 * DOCK.width) / 2, y: 1032 - 2 * (DOCK.height + 16), width: 2 * DOCK.width, height: 2 * DOCK.height, zoom: 2 });
    const small = floatPlacement("dock", undefined, [screen("S", 0, 0, 1536, 816)], { size: 1, fit: true }, { width: 1920, height: 1032 })!;
    expect(small.zoom).toBeCloseTo(816 / 1032);
    expect(Math.abs(small.x - (1536 - small.x - small.width))).toBeLessThanOrEqual(1);
  });
  it("grows a window that was never moved with the size, instead of making it tidy for less room", () => {
    const at = (size: number, screens = [laptop], home = HOME) => (["todo", "calendar", "notes", "log", "focus", "sound", "settings"] as const).map((n) => {
      const { width, height, zoom } = floatPlacement(n, undefined, screens, { size, fit: true }, home)!;
      return [width / zoom, height / zoom].map(Math.round);
    });
    for (const size of [1.25, 1.5, 2]) expect(at(size)).toEqual(at(1).map(([w, h]) => [w, Math.min(h, Math.round(1032 / size))])); // never higher than the screen
    expect(floatPlacement("todo", undefined, [laptop], { size: 2, fit: true }, HOME)).toMatchObject({ zoom: 2 });
    expect(at(1, [screen("L", 0, 0, 2560, 1376)])).toEqual(at(1));
  });
  it("survives having no screen info", () => {
    expect(floatPlacement("todo", undefined, [])).toBeNull();
  });
});

describe("floatRecord (physical → logical)", () => {
  it.each([laptop, right, screen("C", -2400, 0, 2400, 1500, 1.25)])("comes back to the same pixels on $name", (s) => {
    const rect = { x: s.x + 201, y: s.y + 77, width: 633, height: 511 };
    const saved = floatRecord(rect, [laptop, right, s])!;
    expect(saved.monitor).toBe(s.name);
    expect(floatPlacement("todo", saved, [laptop, right, s])).toMatchObject(rect);
  });
  it("counts a window on the monitor that shows most of it", () => {
    expect(floatRecord({ x: 1700, y: 100, width: 400, height: 300 }, [laptop, right])).toMatchObject({ monitor: "A", x: 1700, y: 100 });
    expect(floatRecord({ x: 1800, y: 100, width: 400, height: 300 }, [laptop, right])).toMatchObject({ monitor: "B" });
  });
  it("ignores a place on no monitor", () => {
    expect(floatRecord({ x: -32000, y: -32000, width: 400, height: 300 }, [laptop, right])).toBeNull();
  });
});

const store = () => useAppStore.getState();
const emit = (name: string, payload?: unknown) => { for (const cb of [...(native.listeners.get(name) ?? [])]) cb({ payload }); };
/** Everything the controller started has run; `ready` are the windows whose page has loaded since. */
const settle = async (...ready: Parameters<typeof widgetReady>[0][]) => {
  for (let i = 0; i < 5; i++) await syncWindows();
  for (const name of ready) await widgetReady(name);
  await new Promise((r) => setTimeout(r));
};
const take = () => calls.splice(0);
/** The windows that were given the keyboard, in order. */
const focused = () => invoke.mock.calls.filter(([c, a]) => c === "show_widget" && a.focus).map(([, a]) => a.name);
const ui = { dashboard: vi.fn((on: boolean) => { calls.push(on ? "dashboard on" : "dashboard off"); }), notice: vi.fn() };
let stop = () => {};
const monitor = (s: Screen) => ({ name: s.name, scaleFactor: s.scale, workArea: { position: { x: s.x, y: s.y }, size: { width: s.width, height: s.height } } });

const start = async () => { stop = startDisplayMode(ui.dashboard, ui.notice); await new Promise((r) => setTimeout(r)); await settle(); };

beforeEach(async () => {
  // Back to a dashboard with nothing open, as the previous test left its windows behind.
  store().setDisplayMode("dashboard");
  await settle();
  stop();
  Object.assign(native, { reminder: false, signIn: false, mainVisible: false, monitors: [monitor(laptop)] });
  useAppStore.setState({
    isToDoOpen: true, isCalendarOpen: false, isNotesOpen: false, isLogOpen: false, isFocusOpen: false, isSoundOpen: false, isSettingsOpen: false,
    floatPositions: {}, zoomed: {}, dashboardPlace: null, uiSize: 1, fitToScreen: true, focusShrunk: false, widgetsHidden: false,
  });
  vi.clearAllMocks();
  take();
});

describe("wantedWindows", () => {
  it("is the dock and every open widget, and nothing in Dashboard mode", () => {
    useAppStore.setState({ isNotesOpen: true, isFocusOpen: true });
    expect(wantedWindows(store())).toEqual([]);
    store().setDisplayMode("floating");
    expect(wantedWindows(store())).toEqual(["dock", "todo", "notes", "focus"]);
    useAppStore.setState({ focusShrunk: true });
    expect(wantedWindows(store())).toEqual(["dock", "todo", "notes"]);
  });
});

describe("switching the display mode", () => {
  it("leaves a dashboard alone", async () => {
    await start();
    useAppStore.setState({ isNotesOpen: true });
    await settle();
    expect(take()).toEqual(["set_floating false"]);
  });

  it("clears the dashboard before the windows open, then hides it; back again in the other order", async () => {
    await start(); take();
    store().setDisplayMode("floating");
    await settle("dock", "todo");
    expect(take()).toEqual(["set_floating true", "dashboard off", "open dock", "open todo", "main hide", "update_tray_text Hide Widgets", "show_widget dock", "show_widget todo"]);
    expect(focused()).toEqual(["dock"]);

    store().setDisplayMode("dashboard");
    await settle();
    // The draft in a closing window must be saved before the dashboard's Notes looks for it.
    expect(take()).toEqual(["flush dock", "flush todo", "close_widgets dock+todo", "set_floating false", "dashboard on", "main show", "update_tray_text Hide Dashboard"]);
  });

  it("lays the open widgets out tidily the first time, before any of them shows", async () => {
    useAppStore.setState({ isNotesOpen: true });
    await start();
    store().setDisplayMode("floating");
    await settle("dock", "todo", "notes");
    const at = Object.fromEntries(invoke.mock.calls.filter(([c]) => c === "show_widget").map(([, a]) => [a.name, a.place]));
    const want = tidyScreen(1920, 1032, 0, 84, ["todo", "notes"]);
    expect(at).toMatchObject({ ...want, dock: { x: (1920 - DOCK.width) / 2, y: 1032 - DOCK.height - 16 } });
    expect(store().floatPositions).toMatchObject(want);
    expect(take().filter((c) => c.startsWith("show_widget"))).toHaveLength(3);
  });

  it.each<[string, Partial<ReturnType<typeof store>>]>([
    ["a place", { floatPositions: { log: { monitor: "A", x: 1, y: 2, width: 300, height: 300 } } }],
    ["a place at another Size", { zoomed: { floating: { size: 2, places: { log: { monitor: "A", x: 1, y: 2, width: 300, height: 300 } } } } }],
  ])("never rearranges a user who has %s", async (_, saved) => {
    useAppStore.setState({ isNotesOpen: true, ...saved });
    await start();
    store().setDisplayMode("floating");
    await settle("dock", "todo", "notes");
    expect(store().floatPositions).toEqual(saved.floatPositions ?? {});
  });

  it("a pin alone is no place, and starting in Floating mode moves nothing", async () => {
    useAppStore.setState({ floatPositions: { todo: { pin: true } }, displayMode: "floating" });
    await start();
    await settle("dock", "todo");
    expect(store().floatPositions).toEqual({ todo: { pin: true } });
    store().setDisplayMode("dashboard");
    await settle();
    store().setDisplayMode("floating");
    await settle("dock", "todo");
    expect(store().floatPositions.todo).toMatchObject({ pin: true, x: expect.any(Number) });
  });

  it("starts in floating mode without ever showing the dashboard", async () => {
    store().setDisplayMode("floating");
    await start();
    await settle("dock", "todo");
    const seen = take();
    expect(seen).toContain("open todo");
    expect(seen).toContain("show_widget dock");
    // The windows come one by one, for seconds; the user may be typing elsewhere by then.
    expect(focused()).toEqual([]);
    expect(seen).not.toContain("main show");
    expect(seen).not.toContain("dashboard on");
  });

  it("goes back to the dashboard with a message when a window can't be made", async () => {
    await start(); take();
    openWidget.mockImplementationOnce(() => { calls.push("open dock"); return new EventTarget(); }).mockImplementationOnce(() => null);
    store().setDisplayMode("floating");
    await settle();
    expect(store().displayMode).toBe("dashboard");
    expect(take().slice(-5)).toEqual(["close_widgets dock", "set_floating false", "dashboard on", "main show", "update_tray_text Hide Dashboard"]);
    expect(ui.notice).toHaveBeenCalledTimes(1);
  });

  it("does not pile up listeners or windows when switched again and again", async () => {
    await start();
    const count = () => [...native.listeners.values()].reduce((n, s) => n + s.size, 0);
    const before = count();
    expect(before).toBeGreaterThan(0);
    for (let i = 0; i < 6; i++) { store().setDisplayMode(i % 2 ? "dashboard" : "floating"); await settle(); }
    expect(count()).toBe(before);
    take();
    useAppStore.setState({ isNotesOpen: true });
    await settle();
    expect(take()).toEqual([]);
    stop();
    await settle();
    expect(count()).toBe(0);
  });

  it("ends up right when switched back while the windows are opening", async () => {
    await start(); take();
    openWidget.mockImplementationOnce(() => { store().setDisplayMode("dashboard"); return new EventTarget(); });
    store().setDisplayMode("floating");
    await new Promise((r) => setTimeout(r, 20)); // not settle(), which would run it again
    const seen = take();
    expect(seen).toContain("main hide");
    expect(seen).toContain("close_widgets dock+todo");
    expect(seen.lastIndexOf("main show")).toBeGreaterThan(seen.lastIndexOf("main hide"));
  });
});

describe("in floating mode", () => {
  beforeEach(async () => {
    store().setDisplayMode("floating");
    await start();
    await settle("dock", "todo");
    take();
  });

  it("opens and closes one window per flag", async () => {
    store().toggleNotes();
    await settle("notes");
    expect(take()).toEqual(["open notes", "show_widget notes"]);
    expect(focused()).toEqual(["notes"]);
    store().toggleNotes();
    await settle();
    expect(take()).toEqual(["flush notes", "close_widgets notes"]);
  });

  it("closes a widget from its own button and from Alt+F4", async () => {
    closeWidget("todo");
    expect(store().isToDoOpen).toBe(false);
    useAppStore.setState({ isToDoOpen: true });
    await settle();
    emit("widget-closed", "todo");
    expect(store().isToDoOpen).toBe(false);
  });

  it("raises a widget that is asked for while open", async () => {
    useAppStore.setState({ isFocusOpen: true });
    await settle("focus");
    take();
    store().openFocus();
    await settle();
    expect(take()).toEqual(["show_widget focus"]);
    expect(invoke).toHaveBeenLastCalledWith("show_widget", { name: "focus", place: null, focus: true });
  });

  it("leaves To-Do where it is when a date is picked, not over the calendar", async () => {
    store().setActiveDateFilter("2026-12-24");
    await settle();
    expect(store()).toMatchObject({ activeDateFilter: "2026-12-24", isToDoOpen: true });
    expect(take()).toEqual([]);
  });

  it("remembers where a window was put, but not where it was pulled back to", async () => {
    const { x, y, width, height } = invoke.mock.calls.find(([c, a]) => c === "show_widget" && a.name === "todo")![1].place;
    vi.useFakeTimers();
    emit("widget-moved", ["todo", x, y, width, height]);
    await vi.advanceTimersByTimeAsync(400);
    expect(store().floatPositions.todo).toBeUndefined();
    emit("widget-moved", ["todo", 5, 6, 400, 300]);
    emit("widget-moved", ["todo", 10, 20, 500, 400]);
    expect(store().floatPositions.todo).toBeUndefined();
    await vi.advanceTimersByTimeAsync(400);
    expect(store().floatPositions.todo).toEqual({ monitor: "A", x: 10, y: 20, width: 500, height: 400, home: HOME });
    // The first place again, now by hand.
    emit("widget-moved", ["todo", x, y, width, height]);
    await vi.advanceTimersByTimeAsync(400);
    expect(store().floatPositions.todo).toMatchObject({ x, y });
    vi.useRealTimers();
  });

  it("saves a last move when the window closes right after it, and keeps the pin", async () => {
    store().setFloatPosition("todo", { pin: true });
    emit("widget-moved", ["todo", 10, 20, 500, 400]);
    store().toggleToDo();
    await settle();
    expect(store().floatPositions.todo).toEqual({ monitor: "A", x: 10, y: 20, width: 500, height: 400, home: HOME, pin: true });
    store().toggleToDo();
    await settle("todo");
    expect(invoke).toHaveBeenLastCalledWith("show_widget", { name: "todo", place: { x: 10, y: 20, width: 500, height: 400, zoom: 1, min: [320, 280], maxHeight: null, pin: true }, focus: true });
  });

  it("hides everything from the dock and brings it back from the tray", async () => {
    await store().hideWindow();
    await settle();
    expect(take()).toEqual(["hide_widgets", "update_tray_text Show Widgets"]);
    emit("floating", "toggle");
    await settle();
    expect(take()).toEqual(["show_widget todo", "show_widget dock", "update_tray_text Hide Widgets"]);
    emit("floating", "toggle");
    await settle();
    expect(take()).toEqual(["hide_widgets", "update_tray_text Show Widgets"]);
  });

  it("puts windows back on screen after the monitors changed, and only then", async () => {
    const places = () => invoke.mock.calls.filter(([c]) => c === "show_widget").map(([, a]) => a.place);
    useAppStore.setState({ widgetsHidden: true });
    await settle();
    invoke.mockClear();
    emit("floating", "show");
    await settle();
    expect(places()).toEqual([null, null]);
    native.monitors = [monitor(screen("C", 0, 0, 1280, 720))];
    invoke.mockClear();
    emit("floating", "show");
    await settle();
    expect(places().map((p) => p?.x)).toEqual([expect.any(Number), (1280 - DOCK.width) / 2]);
  });

  it("does not save where Windows put a window whose own monitor went away", async () => {
    store().setFloatPosition("todo", { monitor: "B", x: 10, y: 20, width: 500, height: 400 });
    native.monitors = [monitor(laptop), monitor(right)];
    useAppStore.setState({ isToDoOpen: false });
    await settle();
    useAppStore.setState({ isToDoOpen: true });
    await settle("todo");
    const saved = store().floatPositions.todo;
    const move = async (x: number) => { emit("widget-moved", ["todo", x, 200, 750, 600]); await vi.advanceTimersByTimeAsync(400); };
    vi.useFakeTimers();
    // Another monitor may come or go: moving this window is still the user's doing.
    native.monitors = [monitor(right)];
    await move(2220);
    expect(store().floatPositions.todo).toMatchObject({ monitor: "B", x: 200 });
    useAppStore.setState({ floatPositions: { todo: saved } });

    native.monitors = [monitor(laptop)];
    invoke.mockClear();
    await move(300);
    expect(store().floatPositions.todo).toEqual(saved);
    expect(invoke).toHaveBeenLastCalledWith("show_widget", { name: "todo", place: { x: 10, y: 20, width: 500, height: 400, zoom: 1, min: [320, 280], maxHeight: null, pin: false }, focus: false });
    await move(300);
    expect(store().floatPositions.todo).toMatchObject({ monitor: "A", x: 300 });
    vi.useRealTimers();
  });

  it("resizes the open windows with the size, not raising any, and back to the same pixels", async () => {
    useAppStore.setState({ floatPositions: { todo: { monitor: "A", x: 10, y: 700, width: 500, height: 300 } }, isToDoOpen: false });
    await settle();
    useAppStore.setState({ isToDoOpen: true });
    await settle("todo");
    take();
    const placed = () => invoke.mock.calls.filter(([c, a]) => c === "place_widget" && a.name === "todo").map(([, a]) => a.place);
    store().setUiSize(2);
    await settle();
    expect(take()).toEqual(["place_widget dock", "place_widget todo"]);
    expect(placed().pop()).toEqual({ x: 10, y: 432, width: 1000, height: 600, zoom: 2, min: [640, 560], maxHeight: null, pin: false });
    // Windows reports our own move; it is not the user's.
    vi.useFakeTimers();
    emit("widget-moved", ["todo", 10, 432, 1000, 600]);
    await vi.advanceTimersByTimeAsync(400);
    vi.useRealTimers();
    store().setUiSize(1);
    await settle();
    expect(placed().pop()).toEqual({ x: 10, y: 700, width: 500, height: 300, zoom: 1, min: [320, 280], maxHeight: null, pin: false });
  });

  describe("Tidy up", () => {
    type Px = { x: number; y: number; width: number; height: number; zoom: number };
    const hit = (a: Px, b: Px) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    /** Where every window was last put. */
    const at = () => Object.fromEntries(invoke.mock.calls.filter(([c, a]) => /show_widget|place_widget/.test(c) && a.place).map(([, a]) => [a.name, a.place])) as Record<string, Px>;
    beforeEach(async () => {
      useAppStore.setState({ isNotesOpen: true, isLogOpen: true });
      await settle("notes", "log");
      take();
    });

    it("places the open windows beside each other and above the dock, and saves that", async () => {
      store().setFloatPosition("sound", { monitor: "A", x: 1, y: 2, width: 300, height: 300, pin: true });
      store().setFloatPosition("todo", { pin: true });
      emit("widget-moved", ["todo", 5, 6, 400, 300]); // not saved yet, and never will be
      await tidyFloating();
      await settle();
      const want = tidyScreen(1920, 1032, 0, 84, ["todo", "notes", "log"]);
      expect(at()).toMatchObject(want);
      expect(store().floatPositions).toMatchObject({ todo: { ...want.todo, monitor: "A", pin: true }, notes: want.notes, sound: { x: 1, y: 2, pin: true } });
      expect(take()).not.toContain("show_widget sound");
    });

    it("uses the monitor the dock is on, and stays clear of a dock at the top", async () => {
      native.monitors = [monitor(laptop), monitor(right)];
      vi.useFakeTimers();
      emit("widget-moved", ["dock", 2000, 50, DOCK.width * 1.5, DOCK.height * 1.5]);
      await vi.advanceTimersByTimeAsync(700);
      vi.useRealTimers();
      await tidyFloating();
      const { dock, ...rest } = at();
      for (const r of Object.values(rest)) {
        expect([r.x >= right.x, r.y >= dock.y + dock.height, r.x + r.width <= right.x + right.width, r.y + r.height <= right.y + right.height]).toEqual([true, true, true, true]);
      }
    });

    it("takes the dock back to the bottom from the middle of the screen", async () => {
      vi.useFakeTimers();
      emit("widget-moved", ["dock", 500, 480, DOCK.width, DOCK.height]);
      await vi.advanceTimersByTimeAsync(700);
      vi.useRealTimers();
      await tidyFloating();
      expect(at().dock).toMatchObject({ x: (1920 - DOCK.width) / 2, y: 1032 - DOCK.height - 16 });
      expect(at().notes).toMatchObject(tidyScreen(1920, 1032, 0, 84, ["todo", "notes", "log"]).notes!);
    });

    it("is tidy at 2x as well, and as large as ever back at 1x", async () => {
      store().setUiSize(2);
      await settle();
      await tidyFloating();
      const { todo, notes, dock } = at();
      expect([hit(todo, notes), hit(todo, dock), hit(notes, dock), notes.zoom]).toEqual([false, false, false, 2]);
      vi.useFakeTimers();
      emit("widget-moved", ["notes", notes.x, notes.y, notes.width, notes.height]);
      emit("widget-moved", ["todo", todo.x + 7, todo.y, todo.width, todo.height]);
      await vi.advanceTimersByTimeAsync(700);
      vi.useRealTimers();
      const want = tidyScreen(1920, 1032, 0, 84, ["todo", "notes", "log"]);
      store().setUiSize(1);
      await settle();
      expect(at()).toMatchObject({ todo: want.todo, notes: want.notes });
      store().setUiSize(2);
      await settle();
      expect(at()).toMatchObject({ todo: { x: todo.x + 7 }, notes });
    });

    it("keeps the place of a closed widget at another Size, but not that of a dock it takes back", async () => {
      store().setUiSize(2);
      await settle();
      await tidyFloating();
      const places = () => store().zoomed.floating!.places;
      const { notes } = places();
      useAppStore.setState({ isNotesOpen: false });
      await settle();
      vi.useFakeTimers();
      emit("widget-moved", ["dock", 100, 440, DOCK.width * 2, DOCK.height * 2]);
      await vi.advanceTimersByTimeAsync(700);
      vi.useRealTimers();
      expect(places().dock).toBeDefined();
      await tidyFloating();
      expect(places()).toMatchObject({ notes, todo: {}, log: {} });
      expect(places().dock).toBeUndefined();
    });

    it("leaves Focus over another widget when it comes back from the pill, but not when it was just opened", async () => {
      const over = { monitor: "A", x: 700, y: 200, width: 320, height: 310, home: HOME };
      useAppStore.setState({ floatPositions: { ...store().floatPositions, notes: { monitor: "A", x: 600, y: 100, width: 800, height: 600, home: HOME }, focus: over }, isNotesOpen: false });
      await settle();
      useAppStore.setState({ isNotesOpen: true });
      await settle("notes");
      useAppStore.setState({ isFocusOpen: true });
      await settle("focus");
      expect(hit(at().focus, at().notes)).toBe(false);

      store().setFloatPosition("focus", over);
      useAppStore.setState({ focusShrunk: true });
      await settle();
      useAppStore.setState({ focusShrunk: false });
      await settle("focus");
      expect(store().floatPositions.focus).toMatchObject(over);
      expect(at().focus).toMatchObject({ x: 700, y: 200 });

      // To-Do's play button opens Focus as the pill.
      useAppStore.setState({ isFocusOpen: false });
      await settle();
      useAppStore.setState({ isFocusOpen: true, focusShrunk: true });
      await settle();
      useAppStore.setState({ focusShrunk: false });
      await settle("focus");
      expect(hit(at().focus, at().notes)).toBe(false);
    });

    it("opens a closed widget beside the others, not on top of one", async () => {
      await tidyFloating();
      const { todo } = at();
      store().setFloatPosition("sound", { monitor: "A", ...todo, width: 300, height: 260, home: HOME });
      native.monitors = [monitor(laptop)];
      useAppStore.setState({ isLogOpen: false });
      await settle();
      store().toggleSound();
      await settle("sound");
      const all = at();
      for (const n of ["todo", "notes", "dock"]) expect([n, hit(all.sound, all[n])]).toEqual([n, false]);
    });
  });

  describe("dragged to another monitor", () => {
    const small = screen("S", 1920, 0, 1920, 1020, 1.25);
    const place = { monitor: "A", x: 300, y: 200, width: 500, height: 400, home: HOME };
    const placed = () => invoke.mock.calls.filter(([c, a]) => c === "place_widget" && a.name === "todo").map(([, a]) => a.place);
    /** Then Windows reports where we put it, too. */
    const drop = async (x: number, y: number, width: number, height: number) => {
      const n = placed().length;
      emit("widget-moved", ["todo", x, y, width, height]);
      await vi.advanceTimersByTimeAsync(700);
      const now = placed();
      if (now.length === n) return;
      const p = now.pop();
      emit("widget-moved", ["todo", p.x, p.y, p.width, p.height]);
      await vi.advanceTimersByTimeAsync(700);
      expect(placed()).toHaveLength(n + 1);
    };
    const openAt = async (todo: Partial<typeof place>) => {
      vi.useRealTimers();
      useAppStore.setState({ floatPositions: { todo }, isToDoOpen: false });
      await settle();
      useAppStore.setState({ isToDoOpen: true });
      await settle("todo");
      take();
      vi.useFakeTimers();
    };
    beforeEach(async () => {
      native.monitors = [monitor(laptop), monitor(small)];
      await openAt(place);
    });
    afterEach(() => { native.dragging = false; vi.useRealTimers(); });

    it.each([["", HOME], [", also from a place saved by v0.4", undefined]])("keeps its share of the screen, and comes back exactly%s", async (_, home) => {
      await openAt({ ...place, home });
      const zoom = 816 / 1032;
      for (let i = 0; i < 3; i++) {
        await drop(2000 + i, 100, 625, 500);
        expect(placed().pop()).toEqual({ x: 2000 + i, y: 100, width: Math.round(625 * zoom), height: Math.round(500 * zoom), zoom, min: [320 * zoom, 280 * zoom], maxHeight: null, pin: false });
        expect(store().floatPositions.todo).toMatchObject({ monitor: "S", width: 500, height: 400, home: HOME });
        await drop(300, 200, Math.round(500 * zoom), Math.round(400 * zoom));
        expect(placed().pop()).toEqual({ x: 300, y: 200, width: 500, height: 400, zoom: 1, min: [320, 280], maxHeight: null, pin: false });
        expect(store().floatPositions.todo).toMatchObject({ monitor: "A", x: 300, y: 200, width: 500, height: 400 });
      }
    });
    it("is only moved with the setting off", async () => {
      store().setFitToScreen(false);
      await vi.advanceTimersByTimeAsync(0);
      invoke.mockClear();
      await drop(2000, 100, 625, 500);
      expect(placed()).toEqual([]);
    });
    it("waits for the end of the drag", async () => {
      native.dragging = true;
      emit("widget-moved", ["todo", 2000, 100, 625, 500]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(placed()).toEqual([]);
      native.dragging = false;
      await vi.advanceTimersByTimeAsync(300);
      expect(placed()).toHaveLength(1);
    });
    it("is put back in its share when the resolution changed, whatever Windows did to it", async () => {
      native.monitors = [monitor(screen("A", 0, 0, 1280, 672))];
      emit("widget-moved", ["todo", 0, 0, 500, 400]);
      await vi.advanceTimersByTimeAsync(700);
      expect(store().floatPositions.todo).toEqual(place);
      expect(invoke).toHaveBeenLastCalledWith("show_widget", expect.objectContaining({ place: expect.objectContaining({ x: 200, y: Math.round(200 * 672 / 1032), zoom: 672 / 1032 }) }));
    });
    it("follows the screens without a move", async () => {
      native.monitors = [monitor(screen("A", 0, 0, 1280, 672))];
      screenEvents.dispatchEvent(new Event("change"));
      await vi.advanceTimersByTimeAsync(700);
      expect(placed().pop()).toMatchObject({ x: 200, zoom: 672 / 1032 });
    });
  });

  describe("Sound", () => {
    type Px = { x: number; y: number; width: number; height: number; min: number[]; maxHeight: number | null };
    const last = (): Px => invoke.mock.calls.filter(([c, a]) => /show_widget|place_widget/.test(c) && a.name === "sound" && a.place).pop()![1].place;
    const sound = useSoundStore.getState;
    const move = async (r: Pick<Px, "x" | "y" | "width" | "height">) => {
      vi.useFakeTimers();
      emit("widget-moved", ["sound", r.x, r.y, r.width, r.height]);
      await vi.advanceTimersByTimeAsync(400);
      vi.useRealTimers();
    };
    beforeEach(async () => {
      useSoundStore.setState({ form: "panel", listOpen: false });
      useAppStore.setState({ isSoundOpen: true });
      await settle("sound");
    });
    afterEach(() => { useSoundStore.setState({ form: "panel", listOpen: false }); });

    it("becomes a bar of one height with a place of its own, and a panel again where that was", async () => {
      await move({ x: 900, y: 100, width: 340, height: 700 });
      sound().setForm("bar");
      await settle();
      expect(last()).toMatchObject({ height: BAR, min: [360, BAR], maxHeight: BAR });
      await move({ ...last(), x: 30, y: 40 });
      expect(store().floatPositions).toMatchObject({ sound: { x: 900, y: 100, width: 340, height: 700 }, soundBar: { x: 30, y: 40, height: BAR } });
      sound().setForm("panel");
      await settle();
      expect(last()).toMatchObject({ x: 900, y: 100, width: 340, height: 700, maxHeight: null });
    });

    it("grows for its list and shrinks back, down from the top and up from the bottom of the screen", async () => {
      sound().setForm("bar");
      await settle();
      for (const [y, up] of [[40, false], [900, true]] as const) {
        await move({ ...last(), x: 30, y });
        sound().setListOpen(true);
        await settle();
        const open = last();
        expect([open.height > 3 * BAR, open.maxHeight === open.height, sound().listUp]).toEqual([true, true, up]);
        expect(up ? open.y + open.height : open.y).toBe(up ? y + BAR : y);
        // Moved with the list out: what is saved is the bar.
        await move({ ...open, x: 60 });
        expect(store().floatPositions.soundBar).toMatchObject({ x: 60, y, height: BAR });
        sound().setListOpen(false);
        await settle();
        expect(last()).toMatchObject({ x: 60, y, height: BAR, maxHeight: BAR });
      }
    });

    it("Tidy up lays out the form that is chosen", async () => {
      sound().setForm("bar");
      await settle();
      await tidyFloating();
      const want = tidyScreen(1920, 1032, 0, 84, ["todo", "soundBar"]);
      expect(last()).toMatchObject(want.soundBar!);
      expect(store().floatPositions.soundBar).toMatchObject(want.soundBar!);
    });
  });

  it("gives hidden windows a new size when they are shown again", async () => {
    useAppStore.setState({ widgetsHidden: true });
    await settle(); take();
    store().setUiSize(0.5);
    await settle();
    expect(take()).toEqual([]);
    emit("floating", "show");
    await settle();
    expect(invoke).toHaveBeenCalledWith("show_widget", expect.objectContaining({ name: "dock", place: expect.objectContaining({ zoom: 0.5, width: DOCK.width / 2 }) }));
  });

  it("knows when Ghost Mode is on", () => {
    emit("ghost-mode-changed", true);
    expect(store().ghost).toBe(true);
    emit("ghost-mode-changed", false);
    expect(store().ghost).toBe(false);
  });

  it("does not show a window that finished loading after everything was hidden", async () => {
    store().toggleNotes();
    await store().hideWindow();
    await settle("notes");
    expect(take()).not.toContain("show_widget notes");
    emit("floating", "show");
    await settle();
    expect(take()).toContain("show_widget notes");
  });

  it("raises everything on a second launch, hidden or not", async () => {
    emit("floating", "show");
    await settle();
    expect(take()).toEqual(["show_widget todo", "show_widget dock"]);
    expect(focused()).toEqual(["dock"]);
  });

  it("Alt+F4 on the dock hides instead of leaving nothing to click", async () => {
    emit("widget-closed", "dock");
    await settle();
    expect(store().widgetsHidden).toBe(true);
    expect(take()).toEqual(["hide_widgets", "update_tray_text Show Widgets"]);
  });
});

describe.each(["reminder", "signIn"] as const)("started without the user (%s)", (by) => {
  beforeEach(() => { native[by] = true; store().setDisplayMode("floating"); });

  it("opens nothing, until the user launches Vellum", async () => {
    await start();
    expect(take()).toEqual(["set_floating true", "update_tray_text Show Widgets"]);
    emit("floating", "show");
    await settle("dock", "todo");
    expect(take()).toEqual(["open dock", "open todo", "main hide", "update_tray_text Hide Widgets", "show_widget dock", "show_widget todo"]);
    expect(focused()).toEqual(["dock"]);
  });

  it("opens them from the tray, whose item says Show", async () => {
    await start(); take();
    emit("floating", "toggle");
    await settle("dock", "todo");
    expect(store().widgetsHidden).toBe(false);
    expect(take()).toContain("show_widget todo");
  });

  it("opens them when the user was faster than this page", async () => {
    native.mainVisible = true;
    await start();
    expect(take()).toEqual(["set_floating true", "open dock", "open todo", "main hide", "update_tray_text Hide Widgets"]);
  });
});

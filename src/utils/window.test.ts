import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Box = { x: number; y: number; width: number; height: number };
type Mon = { name: string; box: Box; scale: number };
/** One window as Windows and tao treat it: crossing to another scale resizes it. */
const os = vi.hoisted(() => ({
  rect: { x: 0, y: 0, width: 0, height: 0 }, scale: 1, zoom: 1, minimized: false, moves: 0, dragging: false, monitors: [] as Mon[], listeners: new Set<() => void>(),
}));
const on = vi.hoisted(() => (r: Box) => {
  const seen = ({ box: b }: Mon) => Math.max(0, Math.min(r.x + r.width, b.x + b.width) - Math.max(r.x, b.x)) * Math.max(0, Math.min(r.y + r.height, b.y + b.height) - Math.max(r.y, b.y));
  return [...os.monitors].sort((a, b) => seen(b) - seen(a))[0];
});
const change = vi.hoisted(() => (part: Partial<Box>) => {
  os.moves++;
  Object.assign(os.rect, part);
  const { scale } = on(os.rect);
  if (scale !== os.scale) {
    os.rect.width = Math.round(os.rect.width / os.scale * scale);
    os.rect.height = Math.round(os.rect.height / os.scale * scale);
    os.scale = scale;
  }
  os.listeners.forEach((f) => f());
});
const monitor = vi.hoisted(() => (m: Mon) => ({ name: m.name, scaleFactor: m.scale, workArea: { position: { x: m.box.x, y: m.box.y }, size: { width: m.box.width, height: m.box.height } } }));
vi.mock("@tauri-apps/api/window", () => ({
  PhysicalPosition: class { constructor(public x: number, public y: number) {} },
  PhysicalSize: class { constructor(public width: number, public height: number) {} },
  availableMonitors: async () => os.monitors.map(monitor),
  currentMonitor: async () => monitor(on(os.rect)),
  primaryMonitor: async () => monitor(os.monitors[0]),
  getCurrentWindow: () => ({
    outerPosition: async () => ({ x: os.rect.x, y: os.rect.y }), innerSize: async () => ({ width: os.rect.width, height: os.rect.height }),
    isMinimized: async () => os.minimized,
    setPosition: async ({ x, y }: Box) => change({ x, y }), setSize: async ({ width, height }: Box) => change({ width, height }),
    onMoved: async (f: () => void) => { os.listeners.add(f); return () => os.listeners.delete(f); },
    onResized: async () => () => {}, onScaleChanged: async () => () => {},
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string) => cmd === "is_dragging" && os.dragging }));
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ setZoom: async (zoom: number) => { os.zoom = zoom; } }) }));
vi.mock("@tauri-apps/plugin-window-state", () => ({ saveWindowState: vi.fn(async () => {}), StateFlags: {} }));

import { saveWindowState } from "@tauri-apps/plugin-window-state";
import { quitApp } from "../components/QuitModal";
import { useAppStore } from "../store/useAppStore";
import { BOTTOM } from "./layout";
import { fakeMaximize, isFakeMaximized, placeDashboard, restoreWindow, settleDashboard, useInView, useWindowBoundaryGuard } from "./window";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const A: Mon = { name: "A", box: { x: 0, y: 0, width: 1920, height: 1032 }, scale: 1 };
const B: Mon = { name: "B", box: { x: 1920, y: 0, width: 1920, height: 1020 }, scale: 1.25 };
const START = { x: 48, y: 26, width: 1824, height: 980 };
const store = () => useAppStore.getState();
const size = async (uiSize: number) => { store().setUiSize(uiSize); await placeDashboard(); };

it("shows a widget inside a smaller window, and back at its place in a bigger one", () => {
  Object.assign(window, { innerWidth: 1824, innerHeight: 980 });
  let seen = {};
  const Probe = () => { seen = useInView({ x: 1096, y: 106, width: 480, height: 700 }, 320, 280); return null; };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Probe)));
  const at = (innerWidth: number, innerHeight: number) => {
    Object.assign(window, { innerWidth, innerHeight });
    act(() => { window.dispatchEvent(new Event("resize")); });
    return seen;
  };
  expect(at(1200, 980)).toEqual({ x: 720, y: 106, width: 480, height: 700 });
  expect(at(400, 500)).toEqual({ x: 0, y: 0, width: 400, height: 500 });
  expect(at(100, 100)).toEqual({ x: 0, y: 0, width: 320, height: 280 });
  expect(at(1824, 980)).toEqual({ x: 1096, y: 106, width: 480, height: 700 });

  // The screen has no room for the whole window: then the dock gets a place of its own.
  act(() => useAppStore.setState({ dashboardPlace: { x: 48, y: 26, width: 1824, height: 980 } }));
  expect(at(1824, 980)).toMatchObject({ y: 106, height: 700 });
  expect(at(960, 516)).toEqual({ x: 480, y: 0, width: 480, height: 516 - BOTTOM });
  expect(at(1824, 850)).toMatchObject({ y: 850 - BOTTOM - 700, height: 700 });
  act(() => root.unmount());
});

describe("the dashboard window", () => {
  beforeEach(async () => {
    Object.assign(os, { rect: { ...START }, scale: 1, zoom: 1, minimized: false, monitors: [A, B] });
    await restoreWindow();
    useAppStore.setState({ uiSize: 1, fitToScreen: true });
    Object.assign(os.rect, START);
    await settleDashboard();
    os.moves = 0;
  });

  it("is left alone at 1x", async () => {
    await placeDashboard();
    expect(os).toMatchObject({ rect: START, zoom: 1, moves: 0 });
    expect(store().dashboardPlace).toEqual({ ...START, monitor: "A", home: { width: 1920, height: 1032 } });
  });

  it("grows and shrinks with the size, and comes back to the same pixels", async () => {
    for (const [s, rect] of [[0.5, { x: 48, y: 26, width: 912, height: 490 }], [2, { x: 0, y: 0, width: 1920, height: 1032 }], [1, START]] as const) {
      await size(s);
      expect(os).toMatchObject({ rect, zoom: s });
    }
  });

  it("takes over a resize by the user, also at another size", async () => {
    await size(0.5);
    change({ width: 700 });
    await placeDashboard();
    expect(os.rect).toMatchObject({ width: 700, height: 490 });
    await size(1);
    expect(os.rect).toEqual({ ...START, width: 1400 });
  });

  it("stays wholly on its screen", async () => {
    change({ x: -200, y: 300 });
    await placeDashboard();
    expect(os.rect).toEqual({ ...START, x: 0, y: 52 });
  });

  it("is not cut back when the user stretched it across both monitors", async () => {
    const wide = { x: 0, y: 20, width: 3400, height: 900 };
    change(wide);
    await placeDashboard();
    expect(os.rect).toEqual(wide);
    await size(2);
    expect(os).toMatchObject({ rect: { ...wide, y: 0, height: 1032 }, zoom: 2 });
    await size(1);
    expect(os.rect).toEqual(wide);
    // Only big at 1x, so it was never stretched.
    await size(0.5);
    change({ width: 1500 });
    await placeDashboard();
    await size(1);
    expect(os.rect.width).toBe(1920);
  });

  it("keeps a move made just before quitting", async () => {
    change({ x: 5, y: 5 });
    let kept;
    vi.mocked(saveWindowState).mockImplementation(async () => { kept = store().dashboardPlace; });
    await quitApp();
    expect(kept).toMatchObject({ x: 5, y: 5 });
  });

  it("does nothing while minimized", async () => {
    Object.assign(os, { minimized: true, rect: { x: -32000, y: -32000, width: 160, height: 28 } });
    await placeDashboard();
    expect(os.moves).toBe(0);
    expect(store().dashboardPlace).toMatchObject(START);
  });

  it("follows the setting at once, and a move a moment later", async () => {
    vi.useFakeTimers();
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(() => { useWindowBoundaryGuard(); return null; })));
    await vi.advanceTimersByTimeAsync(0);
    store().setUiSize(0.5);
    await vi.advanceTimersByTimeAsync(0);
    expect(os.zoom).toBe(0.5);
    change({ x: -90 });
    await vi.advanceTimersByTimeAsync(500);
    expect(os.rect.x).toBe(-90);
    await vi.advanceTimersByTimeAsync(200);
    expect(os.rect.x).toBe(0);
    act(() => root.unmount());
    vi.useRealTimers();
  });

  describe("on another monitor", () => {
    const to = async (part: Partial<Box>) => { change(part); await placeDashboard(); };
    /** What the page gets as innerWidth and innerHeight. */
    const css = () => [os.rect.width, os.rect.height].map((v) => v / os.scale / os.zoom);
    it.each([1, 0.5, 1.25])("keeps its share of the screen, and comes back exactly, at %sx", async (s) => {
      await size(s);
      const { rect, zoom } = structuredClone({ rect: os.rect, zoom: os.zoom });
      for (let i = 0; i < 5; i++) {
        await to({ x: 1980 + i, y: 30 });
        expect(os.zoom).toBeCloseTo(s === 0.5 ? 0.5 * 816 / 1032 < 0.6 ? 0.5 : 0 : s * 816 / 1032);
        if (s === 1) { expect(css()[0]).toBeCloseTo(1824, -0.5); expect(css()[1]).toBeCloseTo(980, -0.5); }
        await to({ x: 2000 });
        expect(store().dashboardPlace).toMatchObject({ monitor: "B", home: { width: 1920, height: 1032 } });
        await to({ x: rect.x, y: rect.y });
        expect(os).toMatchObject({ rect, zoom });
        expect(store().dashboardPlace).toMatchObject({ width: 1824, height: 980, monitor: "A", home: { width: 1920, height: 1032 } });
      }
    });
    it("only keeps the size with the setting off, and fits when it is turned on there", async () => {
      store().setFitToScreen(false);
      await size(0.75);
      await to({ x: 1980, y: 30 });
      expect(os).toMatchObject({ zoom: 0.75, rect: { width: 1710, height: 919 } });
      await size(1);
      store().setFitToScreen(true);
      await placeDashboard();
      expect(os.zoom).toBeCloseTo(816 / 1032);
    });
    it("is no bigger than it with the setting off", async () => {
      store().setFitToScreen(false);
      await to({ x: 1980, y: 30 });
      expect(os).toMatchObject({ zoom: 1, rect: B.box });
    });
    it("takes over a resize there, in the units of home", async () => {
      await to({ x: 1980, y: 30 });
      await to({ width: 1000 });
      expect(os.rect.width).toBe(1000);
      await to({ x: 48, y: 26 });
      expect(os.rect.width).toBe(Math.round(1000 / 1.25 / (816 / 1032)));
    });
    it("fills it when maximized", async () => {
      await fakeMaximize();
      await to({ x: 1950 });
      expect(os.rect).toEqual(B.box);
      expect(os.zoom).toBeCloseTo(816 / 1032);
      await to({ x: 0 });
      await restoreWindow();
      expect(os).toMatchObject({ rect: START, zoom: 1 });
    });
    it("survives losing that monitor, and another resolution", async () => {
      await to({ x: 1980, y: 30 });
      os.monitors = [A];
      await to({ x: 40, y: 26 });
      expect(os.rect).toEqual({ ...START, x: 40 });
      os.monitors = [{ ...A, box: { x: 0, y: 0, width: 1280, height: 672 } }];
      await placeDashboard();
      expect(os.zoom).toBeCloseTo(672 / 1032);
      os.monitors = [A];
      await placeDashboard();
      expect(os).toMatchObject({ rect: { ...START, x: 40 }, zoom: 1 });
    });
    it("waits for the end of the drag", async () => {
      vi.useFakeTimers();
      const root = createRoot(document.createElement("div"));
      act(() => root.render(createElement(() => { useWindowBoundaryGuard(); return null; })));
      await vi.advanceTimersByTimeAsync(0);
      os.dragging = true;
      change({ x: 1980, y: 30 });
      await vi.advanceTimersByTimeAsync(5000);
      expect(os.zoom).toBe(1);
      os.dragging = false;
      await vi.advanceTimersByTimeAsync(300);
      expect(os.zoom).toBeCloseTo(816 / 1032);
      act(() => root.unmount());
      vi.useRealTimers();
    });
  });

  describe("maximized", () => {
    const full = { x: 0, y: 0, width: 1920, height: 1032 };
    it("fills the work area at any size, and restores the place it had", async () => {
      await fakeMaximize();
      expect(os).toMatchObject({ rect: full, zoom: 1 });
      expect(isFakeMaximized()).toBe(true);
      await size(1.5);
      expect(os).toMatchObject({ rect: full, zoom: 1.5 });
      await size(1);
      await restoreWindow();
      expect(os.rect).toEqual(START);
      expect(isFakeMaximized()).toBe(false);
    });
    it("takes the move just before it along", async () => {
      change({ x: 60, y: 40 });
      await fakeMaximize();
      await restoreWindow();
      expect(os.rect).toEqual({ ...START, x: 60, y: 40 });
    });
    it("leaves a resize alone, and restores the place on the monitor it was dragged to", async () => {
      await fakeMaximize();
      change({ width: 1500 });
      await placeDashboard();
      expect(os.rect.width).toBe(1500);
      change({ x: 2000 });
      await placeDashboard();
      expect(os.rect).toEqual(B.box);
      await restoreWindow();
      expect(os.rect.x).toBeGreaterThanOrEqual(1920);
      expect(store().dashboardPlace?.monitor).toBe("B");
    });
  });
});

describe("started again", () => {
  const again = async (rect: Box) => {
    vi.resetModules();
    Object.assign(os, { rect: { ...rect }, scale: on(rect).scale, zoom: 1 });
    const fresh = { ...(await import("./window")), store: (await import("../store/useAppStore")).useAppStore };
    return fresh;
  };
  beforeEach(() => { Object.assign(os, { minimized: false, monitors: [A, B] }); localStorage.clear(); });

  it("keeps the size and the place, whatever was restored", async () => {
    const w = await again(START);
    w.store.setState({ uiSize: 0.5, dashboardPlace: { ...START, home: { width: 1920, height: 1032 } } });
    await w.placeDashboard();
    expect(os).toMatchObject({ rect: { x: 48, y: 26, width: 912, height: 490 }, zoom: 0.5 });
  });
  it("is the same on the other monitor", async () => {
    const small = { x: 1980, y: 30, width: Math.round(1824 * 816 / 1032 * 1.25), height: Math.round(980 * 816 / 1032 * 1.25) };
    const w = await again(small);
    w.store.setState({ dashboardPlace: { x: 48, y: 30 / 1020 * 1032, width: 1824, height: 980, home: { width: 1920, height: 1032 }, monitor: "B" } });
    await w.placeDashboard();
    expect(os.rect).toEqual({ ...small, x: 1968 });
    expect(os.zoom).toBeCloseTo(816 / 1032);
  });
  it("takes the window as it is when nothing was saved, as after an update", async () => {
    const w = await again(START);
    await w.placeDashboard();
    expect(os).toMatchObject({ rect: START, zoom: 1 });
    expect(w.store.getState().dashboardPlace).toMatchObject(START);
  });
  it("stays as big as it was when closed while maximized", async () => {
    localStorage.setItem("is_fake_maximized", "true");
    const w = await again(A.box);
    w.store.setState({ dashboardPlace: { ...START, home: { width: 1920, height: 1032 } } });
    await w.placeDashboard();
    expect(os.rect).toEqual(A.box);
    expect(w.store.getState().dashboardPlace).toMatchObject(A.box);
  });
});

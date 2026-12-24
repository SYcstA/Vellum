import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const listeners = vi.hoisted(() => new Map<string, (e: { payload: unknown }) => void>());
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, cb: (e: { payload: unknown }) => void) => { listeners.set(name, cb); return () => listeners.delete(name); },
  emitTo: async () => {},
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ onFocusChanged: async () => () => {} }), availableMonitors: async () => [], currentMonitor: async () => null, primaryMonitor: async () => null,
}));
const pill = vi.hoisted(() => ({ enterMini: vi.fn(), exitMini: vi.fn(async () => {}), destroyPill: vi.fn(async () => {}), closePill: vi.fn(async () => {}), sendView: vi.fn(), fitPill: vi.fn(async () => {}) }));
vi.mock("./miniWindow", async (original) => ({ ...(await original<object>()), ...pill }));
const shown = vi.hoisted(() => ({ focus: true }));
vi.mock("./floatWindows", () => ({ isWidgetShown: () => shown.focus }));

import { useAppStore } from "../store/useAppStore";
import { useFocusStore } from "../store/useFocusStore";
import { shrinkToPill, startSession, useMiniSync } from "./useMiniSync";

const store = () => useAppStore.getState();
const tick = () => new Promise((r) => setTimeout(r));
const ready = () => { listeners.get("mini-ready")!({ payload: null }); return tick(); };
const root = createRoot(document.createElement("div"));
/** enterMini, stopped at the moment the pill has been asked for. */
let answer: (ok: boolean) => Promise<void>;

beforeEach(() => {
  vi.clearAllMocks();
  shown.focus = true;
  pill.enterMini.mockImplementation((_wanted: () => boolean, hide?: () => Promise<void>) => new Promise<boolean>((resolve) => {
    answer = async (ok) => { if (ok) await hide?.(); resolve(ok); await Promise.resolve(); await Promise.resolve(); };
  }));
  useAppStore.setState({ displayMode: "floating", focusShrunk: false, widgetsHidden: false, isFocusOpen: true });
  act(() => root.render(createElement(() => { useMiniSync(); return null; })));
});
afterEach(() => { act(() => root.render(null)); useFocusStore.getState().reset(); });

describe("the pill in floating mode", () => {
  it("takes the Focus window's place once it is there", async () => {
    shrinkToPill();
    expect(store().focusShrunk).toBe(false);
    await answer(true);
    expect(store()).toMatchObject({ focusShrunk: true, isFocusOpen: true, widgetsHidden: false });
  });

  it("leaves the Focus window when the pill fails", async () => {
    shrinkToPill();
    await answer(false);
    expect(store().focusShrunk).toBe(false);
  });

  it("does not flash a Focus window that the same click opened", async () => {
    shown.focus = false;
    useFocusStore.getState().setAutoMini(true);
    store().openFocus();
    startSession({ id: "t1", title: "Essay" });
    expect(store().focusShrunk).toBe(true);
    await answer(false);
    expect(store().focusShrunk).toBe(false);
  });

  it("brings the Focus window back on expand, without the dashboard", async () => {
    useAppStore.setState({ focusShrunk: true, widgetsHidden: true });
    await act(async () => listeners.get("mini-command")!({ payload: "expand" }));
    expect(store()).toMatchObject({ focusShrunk: false, isFocusOpen: true, widgetsHidden: false });
    expect(pill.destroyPill).toHaveBeenCalledTimes(1);
    expect(pill.exitMini).not.toHaveBeenCalled();
  });

  it("tells the pill about a new theme", () => {
    useAppStore.setState({ widgetThemeColor: "dark" });
    pill.sendView.mockClear();
    useAppStore.setState({ widgetThemeColor: "light" });
    expect(pill.sendView.mock.calls).toEqual([[expect.objectContaining({ theme: "light" })]]);
  });

  it("places the pill before it is drawn, after a move, and with a new size", async () => {
    const order: string[] = [];
    pill.fitPill.mockImplementation(async () => { order.push("place"); });
    pill.sendView.mockImplementation(() => { order.push("view"); });
    await ready();
    expect(order).toEqual(["place", "view"]);
    listeners.get("mini-moved")!({ payload: { x: 5, y: 6 } });
    await tick();
    expect(pill.fitPill).toHaveBeenLastCalledWith([], { size: 1, fit: false }, undefined, { x: 5, y: 6 });
    store().setUiSize(1.5);
    await tick();
    expect(pill.fitPill).toHaveBeenLastCalledWith([], { size: 1.5, fit: false }, undefined, undefined);
    store().setUiSize(1);
  });

  it("tells the pill what its expand button brings back", async () => {
    await ready();
    expect(pill.sendView).toHaveBeenLastCalledWith(expect.objectContaining({ floating: true }));
    useAppStore.setState({ displayMode: "dashboard" });
    await ready();
    expect(pill.sendView).toHaveBeenLastCalledWith(expect.objectContaining({ floating: false }));
  });

  it("expands when Focus is clicked in the dock", async () => {
    useAppStore.setState({ focusShrunk: true });
    await act(async () => store().toggleFocus());
    expect(store()).toMatchObject({ focusShrunk: false, isFocusOpen: true });
    expect(pill.destroyPill).toHaveBeenCalledTimes(1);
  });

  it("stays when Floating is picked again, and goes with the mode", async () => {
    useAppStore.setState({ focusShrunk: true });
    await act(async () => store().setDisplayMode("floating"));
    expect(store().focusShrunk).toBe(true);
    expect(pill.destroyPill).not.toHaveBeenCalled();
    await act(async () => store().setDisplayMode("dashboard"));
    expect(store().focusShrunk).toBe(false);
    expect(pill.destroyPill).toHaveBeenCalledTimes(1);
  });

  it("is no longer wanted when the mode changed while it was loading", () => {
    startSession(null);
    shrinkToPill();
    const wanted = pill.enterMini.mock.calls[0][0] as () => boolean;
    expect(wanted()).toBe(true);
    store().setDisplayMode("dashboard");
    expect(wanted()).toBe(false);
  });
});

describe("the pill in dashboard mode", () => {
  it("still swaps with the whole dashboard", async () => {
    useAppStore.setState({ displayMode: "dashboard" });
    pill.destroyPill.mockClear(); // the switch itself closes one
    shrinkToPill();
    expect(pill.enterMini).toHaveBeenCalledWith(expect.any(Function), undefined);
    await answer(true);
    expect(store().focusShrunk).toBe(false);
    await act(async () => listeners.get("mini-command")!({ payload: "expand" }));
    expect(pill.exitMini).toHaveBeenCalledTimes(1);
    expect(pill.destroyPill).not.toHaveBeenCalled();
    store().toggleFocus();
    expect(store().isFocusOpen).toBe(false);
  });
});

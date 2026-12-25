import { useEffect, useReducer } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  availableMonitors, currentMonitor, getCurrentWindow, PhysicalPosition, PhysicalSize, primaryMonitor,
} from "@tauri-apps/api/window";
import { useAppStore, type AppState } from "../store/useAppStore";
import { BOTTOM, type Rect } from "./layout";
import { areaOf, fromScreen, ROUNDING, toScreen, zoomOn, type Look, type Place, type Placed, type Screen } from "./zoom";

/** All screens, the one the dashboard is on first, else the primary one. */
export async function getScreens(dashboardFirst = true): Promise<Screen[]> {
  const [current, primary, all] = await Promise.all([currentMonitor(), primaryMonitor(), availableMonitors()]);
  const rank = (name: string | null) => (dashboardFirst && name === current?.name ? 0 : name === primary?.name ? 1 : 2);
  return all.sort((a, b) => rank(a.name) - rank(b.name)).map((m) => ({
    name: m.name, scale: m.scaleFactor,
    x: m.workArea.position.x, y: m.workArea.position.y, width: m.workArea.size.width, height: m.workArea.size.height,
  }));
}

export const lookNow = (): Look => ({ size: useAppStore.getState().uiSize, fit: useAppStore.getState().fitToScreen });
export const lookChanged = (s: AppState, prev: AppState): boolean => s.uiSize !== prev.uiSize || s.fitToScreen !== prev.fitToScreen;

/** Resolves once no window is being dragged or resized; the page itself cannot tell. */
export async function dragEnd(): Promise<void> {
  while (await invoke<boolean>("is_dragging")) await new Promise((r) => setTimeout(r, 100));
}

const SETTLE_MS = 600;

/** Calls back a moment after a monitor came, went or changed. */
export function onScreensChanged(run: () => void): () => void {
  let debounce: ReturnType<typeof setTimeout> | undefined;
  const later = () => { clearTimeout(debounce); debounce = setTimeout(run, SETTLE_MS); };
  // Not in TypeScript's Screen yet, nor in jsdom.
  const screen = window.screen as unknown as Partial<EventTarget>;
  screen.addEventListener?.("change", later);
  return () => { clearTimeout(debounce); screen.removeEventListener?.("change", later); };
}

const MAXIMIZED_KEY = "is_fake_maximized";
let maximized = false;
/** The screen and size a maximized window was last made to fill. */
let filled = "";
let last: Placed | undefined;
let zoom = 1;

export function isFakeMaximized(): boolean {
  return maximized;
}

async function find(): Promise<{ rect: Rect; s: Screen } | null> {
  const w = getCurrentWindow();
  const [at, size, minimized, screens] = await Promise.all([w.outerPosition(), w.innerSize(), w.isMinimized(), getScreens()]);
  if (minimized || screens.length === 0) return null;
  return { rect: { x: at.x, y: at.y, width: size.width, height: size.height }, s: screens[0] };
}

async function put(now: Rect, next: Rect & { zoom: number }): Promise<void> {
  if (next.zoom !== zoom) {
    await getCurrentWebview().setZoom(next.zoom);
    zoom = next.zoom;
  }
  if ((["x", "y", "width", "height"] as const).every((k) => now[k] === next[k])) return;
  const w = getCurrentWindow();
  const size = new PhysicalSize(next.width, next.height);
  // Twice, as in lib.rs: a screen with another scale resizes the window by itself.
  await w.setSize(size);
  await w.setPosition(new PhysicalPosition(next.x, next.y));
  await w.setSize(size);
}

async function place(p: Place, now: Rect, s: Screen): Promise<void> {
  const next = toScreen(p, s, lookNow(), undefined, now);
  last = { rect: { x: next.x, y: next.y, width: next.width, height: next.height }, scale: s.scale, place: p };
  if (p !== useAppStore.getState().dashboardPlace) useAppStore.setState({ dashboardPlace: p });
  await put(now, next);
}

/** Keeps a maximized window on its screen, and fills it anew when that or the size changed. */
async function fill(now: Rect, s: Screen): Promise<void> {
  const look = lookNow(), area = areaOf(s);
  const key = JSON.stringify([s, look]);
  const { width, height } = key === filled ? now : s;
  filled = key;
  await put(now, {
    x: Math.max(s.x, Math.min(now.x, s.x + s.width - width)), y: Math.max(s.y, Math.min(now.y, s.y + s.height - height)), width, height,
    zoom: zoomOn(area, useAppStore.getState().dashboardPlace?.home ?? area, { width: 0, height: 0 }, look),
  });
}

async function settle(): Promise<void> {
  const at = await find();
  if (!at) return;
  if (maximized) return fill(at.rect, at.s);
  const saved = useAppStore.getState().dashboardPlace;
  if (!last && saved) {
    // Started again. Closed while maximized, it is still that big and stays so.
    if (localStorage.getItem(MAXIMIZED_KEY) !== "true") return place(saved, at.rect, at.s);
    localStorage.setItem(MAXIMIZED_KEY, "false");
    last = { rect: { x: 0, y: 0, width: 0, height: 0 }, scale: 1, place: saved };
  }
  await place(fromScreen(at.rect, at.s, lookNow(), last), at.rect, at.s);
}

let queue = Promise.resolve();
const next = (what: string, run: () => Promise<void>): Promise<void> =>
  (queue = queue.then(run).catch((err) => console.error(`${what} failed:`, err)));

/** Give the dashboard its zoom and size, wholly on the screen it is on now. */
export const placeDashboard = (): Promise<void> => next("Placing the dashboard", settle);

/** The dashboard is new here: forget where it was made for. */
export const settleDashboard = (): Promise<void> => next("Placing the dashboard", async () => {
  last = undefined;
  useAppStore.setState({ dashboardPlace: null });
  await settle();
});

export const fakeMaximize = (): Promise<void> => next("fakeMaximize", async () => {
  await settle();
  maximized = true;
  filled = "";
  await settle();
  localStorage.setItem(MAXIMIZED_KEY, "true");
});

export const restoreWindow = (): Promise<void> => next("restoreWindow", async () => {
  // Also records the user's intent, so the next launch doesn't take it for maximized.
  localStorage.setItem(MAXIMIZED_KEY, "false");
  const saved = useAppStore.getState().dashboardPlace;
  if (!maximized || !saved) return;
  const at = await find();
  if (!at) return;
  maximized = false;
  const { monitor: _, ...rest } = saved;
  await place({ ...rest, ...(at.s.name !== null && { monitor: at.s.name }) }, at.rect, at.s);
});

/** Keeps the dashboard at its size and strictly on its screen, however it is moved. */
export function useWindowBoundaryGuard(): void {
  useEffect(() => {
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => void dragEnd().then(placeDashboard), SETTLE_MS);
    };
    const w = getCurrentWindow();
    const unlisteners = [w.onMoved(schedule), w.onResized(schedule), w.onScaleChanged(schedule)];
    const unwatch = onScreensChanged(placeDashboard);
    const unsubscribe = useAppStore.subscribe((s, prev) => {
      if (lookChanged(s, prev)) void placeDashboard();
    });
    // No initial pass: App.tsx's initApp() is the single source of truth for startup positioning.
    return () => {
      clearTimeout(debounce);
      unwatch();
      unsubscribe();
      unlisteners.forEach((u) => void u.then((un) => un()));
    };
  }, []);
}

/**
 * Clamp widget pixel coords so the widget never leaves the viewport.
 */
export function clampWidgetPosition(
  x: number,
  y: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const maxX = Math.max(0, window.innerWidth - width);
  const maxY = Math.max(0, window.innerHeight - height);
  return {
    x: Math.max(0, Math.min(x, maxX)),
    y: Math.max(0, Math.min(y, maxY)),
  };
}

/**
 * Where a widget is drawn: its saved place, pulled into the viewport. The place itself
 * stays, so it is back there once the window is big enough again.
 */
export function inView(pos: Rect, minWidth: number, minHeight: number): Rect {
  const wanted = useAppStore.getState().dashboardPlace?.height ?? 0;
  // The screen is too small for this size: then nothing goes behind the dock.
  const room = window.innerHeight - (window.innerHeight < wanted - ROUNDING ? BOTTOM : 0);
  const width = Math.max(minWidth, Math.min(pos.width, window.innerWidth));
  const height = Math.max(minHeight, Math.min(pos.height, room));
  const { x, y } = clampWidgetPosition(pos.x, pos.y, width, height);
  return { x, y: Math.max(0, Math.min(y, room - height)), width, height };
}

export function useInView(pos: Rect, minWidth: number, minHeight: number): Rect {
  useAppStore((s) => s.dashboardPlace?.height);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    window.addEventListener("resize", redraw);
    return () => window.removeEventListener("resize", redraw);
  }, []);
  return inView(pos, minWidth, minHeight);
}

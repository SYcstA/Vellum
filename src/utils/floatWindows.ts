import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { availableMonitors, currentMonitor, getCurrentWindow, primaryMonitor } from "@tauri-apps/api/window";
import { fromMain, openWidget, type WidgetName } from "../store/shared";
import { useAppStore, type AppState, type FloatPosition } from "../store/useAppStore";
import { tidyLayout, type Rect } from "./layout";
import type { Area } from "./miniWindow";

/* Floating mode, seen from the main window: it stays hidden and keeps one window open
 * per widget flag in the store. Everything follows from the store (displayMode, the
 * is...Open flags, widgetsHidden, focusShrunk); syncWindows() makes it so. */

type Widget = Exclude<WidgetName, "dock">;
const FLAGS = {
  todo: "isToDoOpen", calendar: "isCalendarOpen", notes: "isNotesOpen", log: "isLogOpen",
  focus: "isFocusOpen", sound: "isSoundOpen", settings: "isSettingsOpen",
} as const satisfies Record<Widget, keyof AppState>;

/** The dock window; DockWindow.tsx fills it. */
export const DOCK = { width: 740, height: 68 };
const DOCK_MARGIN = 16;
const MIN: Record<WidgetName, [number, number]> = {
  todo: [320, 280], calendar: [300, 340], notes: [380, 280], log: [300, 200],
  focus: [280, 260], sound: [280, 260], settings: [280, 260], dock: [DOCK.width, DOCK.height],
};
const SAVE_DELAY_MS = 300;

export type Screen = Area & { name: string | null };

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

/** Where a window goes, in physical pixels: its saved place, or a tidy one, always wholly on a screen. */
export function floatPlacement(name: WidgetName, saved: FloatPosition | undefined, screens: Screen[]): Rect | null {
  if (screens.length === 0) return null;
  const s = screens.find((a) => a.name === saved?.monitor) ?? screens[0];
  const w = s.width / s.scale, h = s.height / s.scale;
  const { x, y, width, height } = saved ?? {};
  const at = [x, y, width, height].every(Number.isFinite) ? { x, y, width, height } as Rect
    : name === "dock" ? { x: (w - DOCK.width) / 2, y: h - DOCK.height - DOCK_MARGIN, ...DOCK }
    : tidyLayout(w, h)[name];
  const size = name === "dock" ? DOCK : at;
  const outW = Math.round(clamp(size.width, MIN[name][0], w) * s.scale);
  const outH = Math.round(clamp(size.height, MIN[name][1], h) * s.scale);
  return {
    x: s.x + clamp(Math.round(at.x * s.scale), 0, s.width - Math.min(outW, s.width)),
    y: s.y + clamp(Math.round(at.y * s.scale), 0, s.height - Math.min(outH, s.height)),
    width: Math.min(outW, s.width), height: Math.min(outH, s.height),
  };
}

/** What to save for a window at these physical pixels; null if no screen shows it. */
export function floatRecord(rect: Rect, screens: Screen[]): FloatPosition | null {
  const seen = (s: Screen) =>
    Math.max(0, Math.min(rect.x + rect.width, s.x + s.width) - Math.max(rect.x, s.x)) *
    Math.max(0, Math.min(rect.y + rect.height, s.y + s.height) - Math.max(rect.y, s.y));
  const s = [...screens].sort((a, b) => seen(b) - seen(a))[0];
  if (!s || seen(s) === 0) return null;
  return {
    ...(s.name !== null && { monitor: s.name }),
    x: (rect.x - s.x) / s.scale, y: (rect.y - s.y) / s.scale, width: rect.width / s.scale, height: rect.height / s.scale,
  };
}

/** All screens, the one the dashboard is on first. */
async function getScreens(): Promise<Screen[]> {
  const [current, primary, all] = await Promise.all([currentMonitor(), primaryMonitor(), availableMonitors()]);
  const rank = (name: string | null) => (name === current?.name ? 0 : name === primary?.name ? 1 : 2);
  return all.sort((a, b) => rank(a.name) - rank(b.name)).map((m) => ({
    name: m.name, scale: m.scaleFactor,
    x: m.workArea.position.x, y: m.workArea.position.y, width: m.workArea.size.width, height: m.workArea.size.height,
  }));
}

export function wantedWindows(s: AppState): WidgetName[] {
  if (s.displayMode !== "floating") return [];
  const widgets = (Object.keys(FLAGS) as Widget[]).filter((n) => s[FLAGS[n]] && !(n === "focus" && s.focusShrunk));
  return ["dock", ...widgets];
}

/** Closing the dock would leave nothing to click, so that hides everything instead. */
export function closeWidget(name: WidgetName): void {
  useAppStore.setState(name === "dock" ? { widgetsHidden: true } : { [FLAGS[name]]: false });
}

type OpenWindow = {
  page: Window;
  /** Its content is there, so it may be shown. */
  ready: boolean;
  /** The user asked for it, so it may take the keyboard when it first shows. */
  focus: boolean;
  /** The screens it was last placed for. */
  screens?: string;
  /** Where we put it. Not saved: it may only be there because its own monitor is gone. */
  placed?: Rect | null;
  /** Where the user moved it to, not saved yet. */
  moved?: Rect;
  timer?: ReturnType<typeof setTimeout>;
};
const windows = new Map<WidgetName, OpenWindow>();

/** Is this widget's window on screen? */
export const isWidgetShown = (name: WidgetName): boolean => !hidden && windows.get(name)?.ready === true;

async function show(name: WidgetName, focus: boolean): Promise<void> {
  const screens = await getScreens();
  const w = windows.get(name);
  if (!w || hidden) return;
  // Still where the user left it, unless a monitor came or went.
  if (w.screens === JSON.stringify(screens)) { await invoke("show_widget", { name, place: null, focus }); return; }
  const saved = useAppStore.getState().floatPositions[name];
  const rect = floatPlacement(name, saved, screens);
  w.screens = JSON.stringify(screens);
  w.placed = rect;
  await invoke("show_widget", { name, place: rect && { ...rect, min: MIN[name], pin: saved?.pin ?? false }, focus });
}

async function showAll(): Promise<void> {
  const ready = [...windows.keys()].filter((n) => windows.get(n)?.ready);
  // The dock last, so nothing covers it and it has the keyboard.
  for (const name of ready.sort((a, b) => Number(a === "dock") - Number(b === "dock"))) await show(name, name === "dock");
}

/** A widget window calls this once its content is there. */
export const widgetReady = fromMain("widgetReady", () => async (name: WidgetName): Promise<void> => {
  const w = windows.get(name);
  if (!w) return;
  w.ready = true;
  if (!hidden) await show(name, w.focus).catch((err) => console.error(`Showing "${name}" failed:`, err));
});

/** Is the monitor this window was placed on gone or rescaled? Then Windows moved it, not the user. */
function homeLost(name: WidgetName, w: OpenWindow, screens: Screen[]): boolean {
  const before: Screen[] = JSON.parse(w.screens ?? "[]");
  const home = before.find((s) => s.name === useAppStore.getState().floatPositions[name]?.monitor) ?? before[0];
  return home !== undefined && !screens.some((s) => s.name === home.name && s.scale === home.scale);
}

async function savePlace(name: WidgetName): Promise<void> {
  const w = windows.get(name);
  clearTimeout(w?.timer);
  if (!w?.moved) return;
  const { moved, placed } = w;
  w.moved = undefined;
  const screens = await getScreens();
  if (homeLost(name, w, screens)) return show(name, false);
  if (placed && (["x", "y", "width", "height"] as const).every((k) => placed[k] === moved[k])) return;
  w.placed = undefined;
  const pos = floatRecord(moved, screens);
  if (pos) useAppStore.getState().setFloatPosition(name, pos);
}

function onMoved([name, x, y, width, height]: [WidgetName, number, number, number, number]): void {
  const w = windows.get(name);
  if (!w?.ready || hidden) return;
  w.moved = { x, y, width, height };
  clearTimeout(w.timer);
  w.timer = setTimeout(() => { savePlace(name).catch((err) => console.error("Saving a window's place failed:", err)); }, SAVE_DELAY_MS);
}

async function closeWindows(names: WidgetName[]): Promise<void> {
  for (const name of names) {
    try {
      await savePlace(name);
      // Lets the page save what is typed; destroying it runs none of its code.
      windows.get(name)?.page.dispatchEvent(new Event("vellum-close"));
    } catch (err) {
      console.error(`Tidying up "${name}" failed:`, err);
    }
    windows.delete(name);
  }
  await invoke("close_widgets", { names });
}

/** What is on screen now, as opposed to what the store asks for. */
let dashboard = true;
let hidden = false;
/** Started by the reminder task or by Windows at sign-in: no windows until the user asks for them. */
let asleep = false;
/** Starting up by itself: the windows come one by one and must not take the keyboard. */
let starting = false;
let onDashboard: (on: boolean) => void = () => {};
let onNotice: (text: string) => void = () => {};

async function pass(): Promise<void> {
  const s = useAppStore.getState();
  const floating = s.displayMode === "floating";
  const want = asleep ? [] : wantedWindows(s);
  const gone = [...windows.keys()].filter((n) => !want.includes(n));
  if (gone.length > 0) await closeWindows(gone);

  if (!floating) {
    hidden = false;
    if (dashboard) return;
    dashboard = true;
    await invoke("set_floating", { on: false });
    onDashboard(true);
    const main = getCurrentWindow();
    await main.unminimize();
    await main.show();
    await main.setFocus();
    await invoke("update_tray_text", { text: "Hide Dashboard" });
    return;
  }

  if (dashboard) {
    await invoke("set_floating", { on: true });
    onDashboard(false);
  }
  if (asleep) { dashboard = false; return; }
  const first = !windows.has("dock");
  for (const name of want) {
    if (windows.has(name)) continue;
    const page = openWidget(name, "popup,width=400,height=300");
    if (!page) {
      dashboard = false;
      onNotice("Floating windows could not be opened.");
      s.setDisplayMode("dashboard");
      return;
    }
    windows.set(name, { page, ready: false, focus: first ? name === "dock" && !starting : true });
  }
  dashboard = false;
  if (first) await getCurrentWindow().hide();
  if (first || hidden !== s.widgetsHidden) {
    hidden = s.widgetsHidden;
    if (hidden) await invoke("hide_widgets");
    else await showAll();
    await invoke("update_tray_text", { text: hidden ? "Show Widgets" : "Hide Widgets" });
  }
}

let syncing: Promise<void> | null = null;
let again = false;
/** Make the windows match the store. Changes that come in meanwhile are picked up by the same run. */
export function syncWindows(): Promise<void> {
  again = true;
  return (syncing ??= (async () => {
    // Lets a click finish first: To-Do's play button opens Focus and shrinks it at once.
    await Promise.resolve();
    try {
      while (again) { again = false; await pass(); }
    } catch (err) {
      console.error("Floating windows failed:", err);
    } finally {
      syncing = null;
    }
  })());
}

/** Main window: follow the display mode from now on. `dashboardOn` draws or clears the dashboard. */
export function startDisplayMode(dashboardOn: (on: boolean) => void, notice: (text: string) => void): () => void {
  let stopped = false;
  onDashboard = dashboardOn;
  onNotice = notice;
  dashboard = useAppStore.getState().displayMode !== "floating";
  asleep = starting = true;

  const unsubscribe = useAppStore.subscribe((s, prev) => {
    if (s.displayMode !== prev.displayMode) asleep = starting = false;
    if (s.raised !== prev.raised && s.raised && isWidgetShown(s.raised.name)) {
      invoke("show_widget", { name: s.raised.name, place: null, focus: true }).catch((err) => console.error("Raising a window failed:", err));
    }
    if (s.displayMode !== prev.displayMode || s.widgetsHidden !== prev.widgetsHidden || String(wantedWindows(s)) !== String(wantedWindows(prev))) void syncWindows();
  });
  const wake = (hide: boolean) => {
    const asked = !asleep && useAppStore.getState().widgetsHidden === hide;
    asleep = starting = false;
    useAppStore.setState({ widgetsHidden: hide });
    if (asked) showAll().catch((err) => console.error("Raising the windows failed:", err));
    else void syncWindows();
  };
  const unlisteners = [
    // Tray and second launch.
    listen<"toggle" | "show">("floating", (e) => wake(e.payload === "toggle" && !asleep && !useAppStore.getState().widgetsHidden)),
    listen<boolean>("ghost-mode-changed", (e) => useAppStore.setState({ ghost: e.payload })),
    listen<WidgetName>("widget-closed", (e) => closeWidget(e.payload)),
    listen<[WidgetName, number, number, number, number]>("widget-moved", (e) => onMoved(e.payload)),
  ];
  void (async () => {
    await invoke("set_floating", { on: !dashboard });
    // Visible means the user launched Vellum again before this page was there to hear it.
    const alone = (await invoke<boolean>("launched_for_reminder")) || (await invoke<boolean>("launched_at_sign_in"));
    const wait = alone && !(await getCurrentWindow().isVisible());
    if (stopped) return;
    asleep &&= wait;
    if (asleep && !dashboard) await invoke("update_tray_text", { text: "Show Widgets" });
    await syncWindows();
  })().catch((err) => console.error("Starting the display mode failed:", err));

  return () => {
    stopped = true;
    unsubscribe();
    unlisteners.forEach((u) => void u.then((un) => un()));
  };
}

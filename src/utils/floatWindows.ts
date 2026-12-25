import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { fromMain, openWidget, type WidgetName } from "../store/shared";
import { useAppStore, zoomedPlaces, type AppState, type FloatPosition } from "../store/useAppStore";
import { useSoundStore } from "../store/useSoundStore";
import { freePlace, MIN as WIDGET_MIN, RANK, tidyScreen, unfold, untouched, type PlaceName, type Rect } from "./layout";
import { dragEnd, getScreens, lookChanged, lookNow, onScreensChanged } from "./window";
import { FLAGS, openWidgets, placeName, type Widget } from "./widgets";
import { alike, areaOf, fromScreen, toScreen, zoomOn, type Extent, type Look, type Place, type Placed, type Screen } from "./zoom";

/* Floating mode, seen from the main window: it stays hidden and keeps one window open
 * per widget flag in the store. Everything follows from the store (displayMode, the
 * is...Open flags, widgetsHidden, focusShrunk); syncWindows() makes it so. */

/** The dock window; DockWindow.tsx fills it. */
export const DOCK = { width: 640, height: 68 };
const DOCK_MARGIN = 16;
type Key = PlaceName | "dock";
const MIN: Record<Key, [number, number]> = { ...WIDGET_MIN, dock: [DOCK.width, DOCK.height] };
const SAVE_DELAY_MS = 300;

const PLAIN: Look = { size: 1, fit: false };

/** The screen and place of a window: its saved ones, or a tidy place made for `home`. */
function spot(name: Key, saved: FloatPosition | undefined, screens: Screen[], look: Look, home?: Extent): { s: Screen; place: Place } | null {
  if (screens.length === 0) return null;
  const s = screens.find((a) => a.name === saved?.monitor) ?? screens[0];
  if ([saved?.x, saved?.y, saved?.width, saved?.height].every(Number.isFinite)) {
    const { pin: _, ...place } = saved as Place & { pin?: boolean };
    // Saved by v0.4, so made for the screen it was on.
    const area = areaOf(s), own = place.home ?? area;
    // The dock was wider once; its middle stays where it was. A place counts in px of the screen, a width without the zoom.
    const shift = (place.width - DOCK.width) / 2 * zoomOn(area, own, DOCK, look) * own.width / area.width;
    return { s, place: { ...place, home: own, ...(name === "dock" && { x: place.x + shift, ...DOCK }) } };
  }
  const area = areaOf(s);
  let zoom = zoomOn(area, home ?? area, { width: 0, height: 0 }, look);
  // A bigger size makes the widgets bigger, not the room for them smaller.
  if (name !== "dock") zoom /= Math.max(look.size, 1);
  const w = area.width / zoom, h = area.height / zoom;
  const at = name === "dock" ? { x: (w - DOCK.width) / 2, y: h - DOCK.height - DOCK_MARGIN, ...DOCK } : untouched((names) => tidyScreen(w, h, 0, DOCK.height + DOCK_MARGIN, names), name === "soundBar")[name]!;
  return { s, place: toPlace(at, area, zoom, home) };
}

/** The place to save for a window `at` these CSS px of a screen that is shown at `zoom`. */
function toPlace(at: Rect, area: Extent, zoom: number, home = area): Place {
  return { ...at, x: at.x * zoom * home.width / area.width, y: at.y * zoom * home.height / area.height, home };
}

/** Where a window was saved for the current Size. */
function savedPlace(name: Key): FloatPosition | undefined {
  const s = useAppStore.getState();
  return zoomedPlaces(s, "floating")?.[name] ?? s.floatPositions[name];
}

/** Where a window goes, in physical pixels: its saved place, or a tidy one, always wholly on a screen. */
export function floatPlacement(name: Key, saved: FloatPosition | undefined, screens: Screen[], look = PLAIN, home?: Extent): Rect & { zoom: number } | null {
  const at = spot(name, saved, screens, look, home);
  return at && toScreen(at.place, at.s, look, MIN[name]);
}

/** The screen that shows most of a window, if any does. */
function screenOf(rect: Rect, screens: Screen[]): Screen | null {
  const seen = (s: Screen) =>
    Math.max(0, Math.min(rect.x + rect.width, s.x + s.width) - Math.max(rect.x, s.x)) *
    Math.max(0, Math.min(rect.y + rect.height, s.y + s.height) - Math.max(rect.y, s.y));
  const s = [...screens].sort((a, b) => seen(b) - seen(a))[0];
  return s && seen(s) > 0 ? s : null;
}

/** What to save for a window at these physical pixels; null if no screen shows it. */
export function floatRecord(rect: Rect, screens: Screen[], look = PLAIN, last?: Placed): Place | null {
  const s = screenOf(rect, screens);
  return s && fromScreen(rect, s, look, last);
}

export function wantedWindows(s: AppState): WidgetName[] {
  if (s.displayMode !== "floating") return [];
  return ["dock", ...openWidgets(s).filter((n) => !(n === "focus" && s.focusShrunk))];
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
  /** The screens and settings it was last placed for. */
  for?: { screens: Screen[]; look: Look };
  /** Where we put it, or found it after the user moved it. */
  last?: Placed;
  /** The name that place is saved under. */
  key?: Key;
  /** What Sound's list adds to it: the places here and in the store are without. */
  list?: { above: number; height: number };
  zoom?: number;
  /** Where the user moved it to, not saved yet. */
  moved?: Rect;
  timer?: ReturnType<typeof setTimeout>;
};
const windows = new Map<WidgetName, OpenWindow>();

/** Is this widget's window on screen? */
export const isWidgetShown = (name: WidgetName): boolean => !hidden && windows.get(name)?.ready === true;

/** Everything Rust needs to put this window there. */
function prepare(name: WidgetName, w: OpenWindow, place: Place, s: Screen): Rect & { zoom: number; min: number[]; maxHeight: number | null; pin: boolean } {
  const key = placeName(name), bar = key === "soundBar";
  const { zoom, ...rect } = toScreen(place, s, lookNow(), MIN[key]);
  w.last = { rect, scale: s.scale, place };
  w.zoom = zoom;
  w.key = key;
  let whole = rect;
  if (bar && useSoundStore.getState().listOpen) {
    const { up, ...open } = unfold(rect, s, zoom * s.scale);
    whole = open;
    useSoundStore.setState({ listUp: up });
  }
  w.list = { above: rect.y - whole.y, height: whole.height - rect.height };
  const [minWidth, minHeight] = MIN[key].map((v) => v * zoom);
  // The bar has one height, so the user can only make it wider.
  const height = whole.height / s.scale;
  return { ...whole, zoom, min: [minWidth, bar ? height : minHeight], maxHeight: bar ? height : null, pin: useAppStore.getState().floatPositions[name]?.pin ?? false };
}

/** Work out where this window goes now; null if nothing changed since the last time. */
function newPlace(name: WidgetName, w: OpenWindow, screens: Screen[]): object | null {
  const look = lookNow();
  if (JSON.stringify(w.for) === JSON.stringify({ screens, look })) return null;
  const key = placeName(name);
  const at = spot(key, savedPlace(key), screens, look, useAppStore.getState().dashboardPlace?.home);
  w.for = { screens, look };
  return at && prepare(name, w, at.place, at.s);
}

async function show(name: WidgetName, focus: boolean): Promise<void> {
  const screens = await getScreens();
  const w = windows.get(name);
  if (!w || hidden) return;
  // Null: still where the user left it.
  await invoke("show_widget", { name, place: newPlace(name, w, screens), focus });
}

/** The size or the screens changed. */
async function refit(): Promise<void> {
  for (const [name, w] of [...windows]) {
    await savePlace(name);
    const screens = await getScreens();
    if (hidden || !w.ready || windows.get(name) !== w) continue;
    const place = newPlace(name, w, screens);
    if (place) await invoke("place_widget", { name, place });
  }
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

/** Is the monitor this window was placed on gone or changed? Then Windows moved it, not the user. */
function homeLost(name: WidgetName, w: OpenWindow, screens: Screen[]): boolean {
  const before = w.for?.screens ?? [];
  const home = before.find((s) => s.name === savedPlace(w.key ?? name)?.monitor) ?? before[0];
  return home !== undefined && !screens.some((s) => s.name === home.name && s.scale === home.scale && alike(areaOf(s), areaOf(home)));
}

async function savePlace(name: WidgetName): Promise<void> {
  const w = windows.get(name);
  clearTimeout(w?.timer);
  if (!w?.moved) return;
  const { moved, last } = w;
  w.moved = undefined;
  const screens = await getScreens();
  const key = w.key ?? name;
  if (homeLost(name, w, screens)) return show(name, false);
  const place = floatRecord(moved, screens, lookNow(), last);
  // Not saved where we put it: it may only be there because its own monitor is gone.
  if (!place || place === last?.place) return;
  useAppStore.getState().setFloatPosition(key, place);
  if (key !== placeName(name)) return; // the other form of Sound by now, with a place of its own
  const { zoom } = w;
  const s = screenOf(moved, screens)!;
  const to = prepare(name, w, place, s);
  if (to.zoom !== zoom || w.list?.height || w.last!.rect.width !== moved.width || w.last!.rect.height !== moved.height) await invoke("place_widget", { name, place: to });
  // Left where it is, perhaps partly off the screen.
  else w.last = { rect: moved, scale: s.scale, place };
}

function onMoved([name, x, y, width, height]: [WidgetName, number, number, number, number]): void {
  const w = windows.get(name);
  if (!w?.ready || hidden) return;
  w.moved = { x, y: y + (w.list?.above ?? 0), width, height: height - (w.list?.height ?? 0) };
  clearTimeout(w.timer);
  w.timer = setTimeout(() => { dragEnd().then(() => savePlace(name)).catch((err) => console.error("Saving a window's place failed:", err)); }, SAVE_DELAY_MS);
}

/** Saves another place for a widget that is about to open on top of one that is there. */
async function makeRoom(name: Widget): Promise<void> {
  const screens = await getScreens(), look = lookNow(), key = placeName(name);
  const at = spot(key, savedPlace(key), screens, look, useAppStore.getState().dashboardPlace?.home);
  if (!at) return;
  const { zoom, ...own } = toScreen(at.place, at.s, look, MIN[key]);
  const px = zoom * at.s.scale;
  const taken = [...windows].filter(([n]) => n !== name).flatMap(([, w]) => w.moved ?? w.last?.rect ?? []);
  const gap = Math.round(16 * px);
  const room = { x: at.s.x + gap, y: at.s.y + gap, width: at.s.width - 2 * gap, height: at.s.height - 2 * gap };
  const free = freePlace(own, taken, room, gap);
  const place = free && floatRecord(free, screens, look, { rect: own, scale: at.s.scale, place: at.place });
  if (place) useAppStore.getState().setFloatPosition(key, place);
}

/** Sound took its other form, or its list folds out or in. */
async function reshapeSound(): Promise<void> {
  await savePlace("sound");
  const w = windows.get("sound");
  if (!w) return;
  if (!savedPlace(placeName("sound"))) await makeRoom("sound");
  w.for = undefined;
  const place = w.ready && !hidden && newPlace("sound", w, await getScreens());
  if (place) await invoke("place_widget", { name: "sound", place });
}

/** Has any window a place of its own, at any Size? A pin alone is none. */
const placed = ({ floatPositions, zoomed }: AppState): boolean =>
  [floatPositions, zoomed.floating?.places ?? {}].some((places) => Object.values(places).some((p) => Number.isFinite(p?.x)));

/** Tidies the open widgets on the monitor the dock is on, the least relevant ones in front. */
export const tidyFloating = fromMain("tidyFloating", () => async (): Promise<void> => {
  await savePlace("dock");
  const screens = await getScreens(), look = lookNow();
  const state = useAppStore.getState();
  const shown = windows.get("dock")?.last;
  const dock = shown ? { s: screenOf(shown.rect, screens) ?? screens[0], place: shown.place } : spot("dock", savedPlace("dock"), screens, look, state.dashboardPlace?.home);
  if (!dock?.s) return;
  const { s } = dock, area = areaOf(s), home = state.dashboardPlace?.home ?? area;
  const names = wantedWindows(state).filter((n): n is Widget => n !== "dock"), keys = names.map(placeName);

  /** Free above or below the dock; a dock in the middle goes back to the bottom. */
  const { y, height } = toScreen(dock.place, s, look, MIN.dock);
  const above = y - s.y, below = s.height - above - height;
  const stays = Math.max(above, below) >= 0.6 * s.height;
  const layout = (size: number, dockAt: FloatPosition | undefined) => {
    const zoom = zoomOn(area, home, { width: 0, height: 0 }, { ...look, size });
    const bar = toScreen(spot("dock", stays ? dockAt : undefined, [s], { ...look, size }, home)!.place, s, { ...look, size }, MIN.dock);
    const px = zoom * s.scale;
    const top = bar.y - s.y, bottom = s.height - top - bar.height;
    const reserved = top >= bottom ? [0, (s.height - top) / px] : [(top + bar.height) / px, 0];
    const places = Object.entries(tidyScreen(area.width / zoom, area.height / zoom, reserved[0], reserved[1], keys)) as [PlaceName, Rect][];
    return Object.fromEntries(places.map(([n, at]) => [n, { ...(s.name !== null && { monitor: s.name }), ...toPlace(at, area, zoom, home) }]));
  };

  const floatPositions = { ...state.floatPositions }, dockAt = savedPlace("dock");
  const set = (n: Key, place: FloatPosition) => { floatPositions[n] = { ...place, ...(floatPositions[n]?.pin !== undefined && { pin: floatPositions[n].pin }) }; };
  for (const [n, place] of Object.entries(layout(1, floatPositions.dock)) as [PlaceName, Place][]) set(n, place);
  if (!stays) set("dock", s.name !== null ? { monitor: s.name } : {});
  const { dock: _, ...earlier } = zoomedPlaces(state, "floating") ?? {};
  const zoomed = { size: look.size, places: { ...earlier, ...(stays && dockAt?.home && { dock: dockAt }), ...layout(look.size, dockAt) } };
  useAppStore.setState({ floatPositions, zoomed: { ...state.zoomed, floating: look.size === 1 ? undefined : zoomed } });

  for (const name of [...RANK.filter((n): n is Widget => n !== "soundBar" && names.includes(n)), ...(stays ? [] : ["dock" as const])]) {
    const w = windows.get(name);
    if (!w) continue; // about to open, see pass()
    clearTimeout(w.timer);
    w.moved = w.for = undefined;
    if (w.ready) await show(name, false);
  }
});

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
/** The widgets that were open the last time, also a Focus that is a pill now. */
let known: Widget[] = [];
/** Started by the reminder task or by Windows at sign-in: no windows until the user asks for them. */
let asleep = false;
/** Starting up by itself: the windows come one by one and must not take the keyboard. */
let starting = false;
let onDashboard: (on: boolean) => void = () => {};
let onNotice: (text: string) => void = () => {};

async function pass(): Promise<void> {
  const s = useAppStore.getState();
  const floating = s.displayMode === "floating";
  const before = known;
  known = openWidgets(s);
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
  // The first time in Floating mode: laid out for what is open, not at places made for all widgets.
  if (first && dashboard && !placed(s)) await tidyFloating();
  if (!first) for (const name of openWidgets(s).filter((n) => !before.includes(n))) await makeRoom(name);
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
    if (lookChanged(s, prev)) refitAll();
    if (s.displayMode !== prev.displayMode || s.widgetsHidden !== prev.widgetsHidden || String(wantedWindows(s)) !== String(wantedWindows(prev))) void syncWindows();
  });
  const unsubscribeSound = useSoundStore.subscribe((s, prev) => {
    if (s.form !== prev.form || s.listOpen !== prev.listOpen) reshapeSound().catch((err) => console.error("Reshaping Sound failed:", err));
  });
  const wake = (hide: boolean) => {
    const asked = !asleep && useAppStore.getState().widgetsHidden === hide;
    asleep = starting = false;
    useAppStore.setState({ widgetsHidden: hide });
    if (asked) showAll().catch((err) => console.error("Raising the windows failed:", err));
    else void syncWindows();
  };
  const refitAll = () => { refit().catch((err) => console.error("Resizing the windows failed:", err)); };
  const unwatch = onScreensChanged(refitAll);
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
    unwatch();
    unsubscribe();
    unsubscribeSound();
    unlisteners.forEach((u) => void u.then((un) => un()));
  };
}

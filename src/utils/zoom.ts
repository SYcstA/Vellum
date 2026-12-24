import type { Rect } from "./layout";

/* "Size" and "Fit to screen": how big a window is on a screen, for the Dashboard, the
 * widget windows and the pill. All of it starts from the saved place and never from what
 * is on screen now, so moving away and back ends at the same pixels. */

export type Extent = { width: number; height: number };
/** A monitor's work area in physical pixels. */
export type Screen = Rect & { scale: number; name: string | null };
/** The two settings. */
export type Look = { size: number; fit: boolean };
/** A saved place. The size is in CSS px; x and y count from the corner of the work area, as
 *  if that were as large as `home`: the work area (logical px) the window was made for. */
export type Place = Rect & { monitor?: string; home?: Extent };
/** Where a window was last put or found. */
export type Placed = { rect: Rect; scale: number; place: Place };

export const SIZES = [0.5, 0.75, 1, 1.25, 1.5, 2];
/** Fitting alone does not make things smaller than this. */
const MIN_FITTED = 0.6;
/** Work areas this close differ by their taskbar, not by their resolution. */
const TASKBAR = 0.07;
/** Rescaling by Windows rounds; logical px. */
export const ROUNDING = 2;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
const ratio = (a: Extent, b: Extent) => Math.min(a.width / b.width, a.height / b.height);
export const areaOf = (s: Screen): Extent => ({ width: s.width / s.scale, height: s.height / s.scale });
export const alike = (a: Extent, b: Extent) => Math.abs(ratio(a, b) - 1) < TASKBAR && Math.abs(ratio(b, a) - 1) < TASKBAR;

/** The zoom of a window of `win` CSS px on a screen of `area`, both logical. */
export function zoomOn(area: Extent, home: Extent, win: Extent, { size, fit }: Look): number {
  const roomy = win.width * size <= area.width && win.height * size <= area.height;
  if (!fit || (alike(area, home) && roomy)) return size;
  return Math.max(size * ratio(area, home), Math.min(size, MIN_FITTED));
}

/** Physical pixels and zoom for a saved place, wholly on that screen. Only a window that is
 *  bigger than its screen by the user's doing, across two of them, stays as big as it is `now`. */
export function toScreen(p: Place, s: Screen, look: Look, min: [number, number] = [0, 0], now?: Extent): Rect & { zoom: number } {
  const area = areaOf(s), home = p.home ?? area;
  const win = { width: Math.max(p.width, min[0]), height: Math.max(p.height, min[1]) };
  const zoom = zoomOn(area, home, win, look);
  const most = (side: "width" | "height") => (now && p[side] > home[side] ? Math.max(s[side], now[side]) : s[side]);
  const width = Math.min(Math.round(win.width * zoom * s.scale), most("width"));
  const height = Math.min(Math.round(win.height * zoom * s.scale), most("height"));
  return {
    x: s.x + clamp(Math.round(p.x * (area.width / home.width) * s.scale), 0, s.width - width),
    y: s.y + clamp(Math.round(p.y * (area.height / home.height) * s.scale), 0, s.height - height),
    width, height, zoom,
  };
}

/** What to save for a window found at these physical pixels. */
export function fromScreen(rect: Rect, s: Screen, look: Look, last?: Placed): Place {
  if (last && (["x", "y", "width", "height"] as const).every((k) => last.rect[k] === rect[k])) return last.place;
  const area = areaOf(s), home = last?.place.home ?? area;
  const now = { width: rect.width / s.scale, height: rect.height / s.scale };
  const same = (scale: number) => last !== undefined
    && Math.abs(rect.width / scale - last.rect.width / last.scale) <= ROUNDING
    && Math.abs(rect.height / scale - last.rect.height / last.scale) <= ROUNDING;
  const zoom = zoomOn(area, home, { width: now.width / look.size, height: now.height / look.size }, look);
  const win = last && (same(s.scale) || same(last.scale)) ? last.place : { width: now.width / zoom, height: now.height / zoom };
  return {
    ...(s.name !== null && { monitor: s.name }),
    x: (rect.x - s.x) / s.scale * (home.width / area.width), y: (rect.y - s.y) / s.scale * (home.height / area.height),
    width: win.width, height: win.height, home,
  };
}

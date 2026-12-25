export type Rect = { x: number; y: number; width: number; height: number };
export type WidgetName = "todo" | "calendar" | "notes" | "log" | "settings" | "focus" | "sound";

const SIDE = 16;
const CONTROLS = 48; // window controls, top right
export const BOTTOM = 92; // MasterDock: bottom-6 plus its height
const GAP = 24;
const MIN_GAP = 4;
const MAX_NUDGE = 96; // furthest the group may leave the centre; a first start on 1920x1080 (1824 wide) needs 92

// One entry per column. `width` and `min` are [preferred, minimum] of the widest
// widget in it; the heights are the two widgets' own minimums.
type Column = { top: WidgetName; bottom: WidgetName; width: number; min: number; topMin: number; bottomMin: number };
const COLUMNS: Column[] = [
  { top: "todo", bottom: "focus", width: 420, min: 320, topMin: 280, bottomMin: 260 },
  { top: "calendar", bottom: "log", width: 380, min: 300, topMin: 340, bottomMin: 200 },
  { top: "notes", bottom: "sound", width: 480, min: 380, topMin: 280, bottomMin: 260 },
];
const SETTINGS_WIDTH = 320;
// Rows line up once both fit these: the tallest minimum of each row.
const ROW = { topMin: 340, top: 400, bottomMin: 260, bottom: 300 };

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/**
 * Widgets in centred columns of two, between the window controls and the dock.
 * Settings is mostly closed, so it goes to the right of the group and doesn't
 * push it off centre, except by up to MAX_NUDGE when that keeps it clear. Too small a window overlaps rather than spills out.
 */
export function tidyLayout(width: number, height: number): Record<WidgetName, Rect> {
  const freeW = width - 2 * SIDE;
  const minH = Math.max(...COLUMNS.map((c) => c.topMin + c.bottomMin));
  // Short window (1080p at 150%): beside the controls is better than on top of each other.
  const ceiling = Math.min(CONTROLS, Math.max(0, height - BOTTOM - minH - MIN_GAP));
  const freeH = height - ceiling - BOTTOM;

  const minW = sum(COLUMNS.map((c) => c.min));
  const prefW = sum(COLUMNS.map((c) => c.width));
  const gap = Math.max(MIN_GAP, Math.min(GAP, Math.floor((freeW - minW) / (COLUMNS.length - 1)), freeH - minH));

  const shrink = Math.max(0, Math.min(1, (freeW - gap * (COLUMNS.length - 1) - minW) / (prefW - minW)));
  const widths = COLUMNS.map((c) => Math.min(width, c.min + Math.floor((c.width - c.min) * shrink)));
  const groupW = sum(widths) + gap * (COLUMNS.length - 1);
  const centred = Math.max(0, Math.floor((width - groupW) / 2));
  const over = centred + groupW + MIN_GAP + SETTINGS_WIDTH + SIDE - width;
  const left = over > 0 && over <= Math.min(MAX_NUDGE, centred - SIDE) ? centred - over : centred;

  const both = Math.min(ROW.top + ROW.bottom, freeH - gap);
  const aligned = both >= ROW.topMin + ROW.bottomMin;
  const groupH = Math.max(minH, both) + gap;
  const top = Math.max(0, ceiling + Math.floor(Math.max(0, freeH - groupH) / 2));

  const rect = (x: number, y: number, w: number, h: number): Rect => {
    const fit = Math.min(h, height);
    return {
      x: Math.max(0, Math.min(x, width - w)),
      y: Math.max(0, Math.min(y, height - fit)),
      width: w,
      height: fit,
    };
  };

  const out = {} as Record<WidgetName, Rect>;
  let x = left;
  COLUMNS.forEach((c, i) => {
    // Short window: each column splits by its own minimums.
    const topH = aligned
      ? ROW.topMin + Math.round((both - ROW.topMin - ROW.bottomMin) * 0.6)
      : c.topMin + Math.max(0, Math.floor((both - c.topMin - c.bottomMin) / 2));
    // When the columns cannot sit side by side, spread them across the window.
    const at = groupW > width ? Math.floor(((width - widths[i]) * i) / (COLUMNS.length - 1)) : x;
    out[c.top] = rect(at, top, widths[i], topH);
    const bottomH = aligned ? both - topH : Math.max(c.bottomMin, both - topH);
    out[c.bottom] = rect(at, Math.min(top + topH + gap, ceiling + freeH - bottomH), widths[i], bottomH);
    x += widths[i] + gap;
  });
  const w = Math.min(SETTINGS_WIDTH, width);
  out.settings = rect(Math.min(x, width - SIDE - w), top, w, out.todo.height);
  return out;
}

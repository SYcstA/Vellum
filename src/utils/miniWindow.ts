import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow, PhysicalPosition, PhysicalSize } from "@tauri-apps/api/window";
import type { WidgetTheme } from "./glass";
import type { FocusState } from "./focusTimer";
import type { Rect } from "./layout";
import { areaOf, zoomOn, type Extent, type Look, type Screen } from "./zoom";

/* Mini mode: the dashboard hides and a small always-on-top window ("mini")
 * shows the timer. It is a second window, not a shrunken main window, so the
 * dashboard's saved size and widget positions are never touched.
 *
 * Handshake: pill mounts -> "mini-ready" -> main places it and sends "mini-view" -> pill
 * shows itself -> "mini-shown" -> main hides. If the pill never shows, the
 * dashboard simply stays. */

export const MINI = "mini";
export const PILL = { width: 300, height: 56 };
const MARGIN = 16;
const SHOW_TIMEOUT_MS = 4000;

/** Everything the pill draws. It must not touch the stores (they write localStorage). */
export type MiniView = { timer: FocusState; theme: WidgetTheme; floating: boolean };
export type MiniCommand = "pause" | "resume" | "start" | "skip" | "expand";

/** A monitor's work area in physical pixels. */
export type Area = { x: number; y: number; width: number; height: number; scale: number };
export type Point = { x: number; y: number };

/** Where the pill goes: the saved spot if its middle is still on a screen, else bottom right. */
export function pillPosition(saved: Point | null, areas: Area[]): Point | null {
  if (areas.length === 0) return null;
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    for (const a of areas) {
      const w = PILL.width * a.scale;
      const h = PILL.height * a.scale;
      const cx = saved.x + w / 2;
      const cy = saved.y + h / 2;
      if (cx < a.x || cx >= a.x + a.width || cy < a.y || cy >= a.y + a.height) continue;
      return {
        x: Math.round(Math.max(a.x, Math.min(saved.x, a.x + a.width - w))),
        y: Math.round(Math.max(a.y, Math.min(saved.y, a.y + a.height - h))),
      };
    }
  }
  const a = areas[0];
  return {
    x: Math.round(a.x + a.width - (PILL.width + MARGIN) * a.scale),
    y: Math.round(a.y + a.height - (PILL.height + MARGIN) * a.scale),
  };
}

/** The pill's place and zoom. `home`: the work area the dashboard was made for. */
export function pillRect(saved: Point | null, screens: Screen[], look: Look, home?: Extent): (Rect & { zoom: number }) | null {
  const zoomed = screens.map((s) => {
    const zoom = zoomOn(areaOf(s), home ?? areaOf(s), PILL, look);
    return { ...s, zoom, scale: s.scale * zoom };
  });
  const at = pillPosition(saved, zoomed);
  if (!at) return null;
  const on = zoomed.find((s) => at.x >= s.x && at.x < s.x + s.width && at.y >= s.y && at.y < s.y + s.height)!;
  return { ...at, width: Math.round(PILL.width * on.scale), height: Math.round(PILL.height * on.scale), zoom: on.zoom };
}

const POS_KEY = "vellum_mini_pos";

function savedPosition(): Point | null {
  try { return JSON.parse(localStorage.getItem(POS_KEY) ?? "null"); } catch { return null; }
}

/** Where we put it. Not saved: it may only be pulled in there. */
let put: ReturnType<typeof pillRect> = null;

/** Main window: give the pill its place, size and zoom. `at`: where the user dropped it. */
export async function fitPill(screens: Screen[], look: Look, home?: Extent, at?: Point): Promise<void> {
  if (at && at.x === put?.x && at.y === put.y) return;
  if (at) { try { localStorage.setItem(POS_KEY, JSON.stringify(at)); } catch { /* best-effort */ } }
  const pill = await WebviewWindow.getByLabel(MINI);
  const to = pillRect(at ?? savedPosition(), screens, look, home);
  if (!pill || !to || (at && to.zoom === put?.zoom)) return;
  put = to;
  await pill.setZoom(to.zoom);
  const size = new PhysicalSize(to.width, to.height);
  // Twice, as in lib.rs: a screen with another scale resizes the window by itself.
  await pill.setSize(size);
  await pill.setPosition(new PhysicalPosition(to.x, to.y));
  await pill.setSize(size);
}

let entering = false;

async function hideDashboard(): Promise<void> {
  await invoke("update_tray_text", { text: "Show Dashboard" });
  await getCurrentWindow().hide();
}

/** Main window: swap the dashboard for the pill, or whatever `hide` puts away. `wanted`
 *  is asked again once the pill has loaded, because the session may have been stopped
 *  meanwhile. Resolves false if the pill did not come. */
export async function enterMini(wanted: () => boolean, hide = hideDashboard): Promise<boolean> {
  if (entering) return false;
  entering = true;
  try {
    await destroyPill();
    let shown!: (ok: boolean) => void;
    const result = new Promise<boolean>((resolve) => { shown = resolve; });
    const unlisten = await listen("mini-shown", () => shown(true));
    const pill = new WebviewWindow(MINI, {
      title: "Vellum focus", ...PILL, decorations: false, transparent: true, shadow: false,
      resizable: false, maximizable: false, minimizable: false, alwaysOnTop: true,
      skipTaskbar: true, focus: false, dragDropEnabled: false,
    });
    // Not `visible: false`: WebView2 may take many seconds to start in a hidden window (see
    // open_widget in lib.rs), and the pill has SHOW_TIMEOUT_MS. Nothing is drawn yet.
    void pill.once("tauri://created", () => { pill.hide().catch(() => { /* already gone */ }); });
    void pill.once("tauri://error", (e) => { console.error("Pill window failed:", e.payload); shown(false); });
    const timeout = setTimeout(() => shown(false), SHOW_TIMEOUT_MS);
    const ok = await result;
    clearTimeout(timeout);
    unlisten();
    if (!ok || !wanted()) { await pill.destroy().catch(() => { /* never created */ }); return false; }
    await hide();
    return true;
  } catch (err) {
    console.error("Mini mode failed:", err);
    return false;
  } finally {
    entering = false;
  }
}

export const destroyPill = async (): Promise<void> => { await (await WebviewWindow.getByLabel(MINI))?.destroy(); };

/** Main window: close the pill, if any. The dashboard is already on its way back. */
export async function closePill(): Promise<void> {
  if (entering) return;
  // A focus event from just before hide() can arrive late; the pill must survive it.
  if (!(await getCurrentWindow().isVisible())) return;
  await destroyPill();
}

/** Main window: bring the dashboard back. */
export async function exitMini(): Promise<void> {
  const main = getCurrentWindow();
  await main.unminimize();
  await main.show();
  await main.setFocus();
  await invoke("update_tray_text", { text: "Hide Dashboard" });
  await closePill();
}

export function sendView(view: MiniView): void {
  emitTo(MINI, "mini-view", view).catch(() => { /* no pill open */ });
}

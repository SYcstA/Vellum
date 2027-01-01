import { useLayoutEffect, type RefObject } from "react";
import { addDays } from "./date";

/* A floating widget window can be as small as the widget, and nothing is drawn outside it. */

const GAP = 4;

export type Box = { top: number; bottom: number; left: number };
export type Size = { width: number; height: number };

/** Where a popup goes: below the anchor, else above it, else over it. It is only
 *  made shorter (to scroll) if a side still offers `minHeight`, or the window is too low. */
export function placePopup(anchor: Box, popup: Size, viewport: Size, minHeight = popup.height) {
  let left = anchor.left;
  if (left + popup.width > viewport.width) left = viewport.width - GAP - popup.width;
  if (left < 0) left = GAP;

  const under = anchor.bottom + GAP;
  if (under + popup.height <= viewport.height) return { top: under, left, maxHeight: popup.height };

  const below = viewport.height - GAP - under;
  const above = anchor.top - GAP * 2;
  if (Math.max(below, above) >= minHeight) {
    const height = Math.min(popup.height, Math.max(below, above));
    return { top: below >= above ? under : anchor.top - GAP - height, left, maxHeight: height };
  }
  const maxHeight = Math.min(popup.height, viewport.height - GAP * 2);
  return { top: viewport.height - GAP - maxHeight, left, maxHeight };
}

const DAY_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/** Where a key takes the keyboard from `day` in a month of days, or null for another key. */
export function stepDay(day: string, key: string): string | null {
  if (key in DAY_STEPS) return addDays(day, DAY_STEPS[key]);
  if (key !== "PageUp" && key !== "PageDown") return null;
  const [y, m, d] = day.split("-").map(Number);
  const month = m - 1 + (key === "PageUp" ? -1 : 1);
  // The 31st goes to the last day of a shorter month.
  const to = new Date(Date.UTC(y, month, Math.min(d, new Date(Date.UTC(y, month + 1, 0)).getUTCDate())));
  return to.toISOString().slice(0, 10);
}

/** Keeps a `position: fixed` popup by its anchor. `size` lists what changes the popup's height. */
export function usePlacedPopup(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  popupRef: RefObject<HTMLElement | null>,
  { minWidth = 0, minHeight }: { minWidth?: number; minHeight?: number },
  size: unknown[],
) {
  useLayoutEffect(() => {
    if (!open) return;
    const place = (e?: Event) => {
      const anchor = anchorRef.current;
      const popup = popupRef.current;
      if (!anchor || !popup || (e?.target instanceof Node && popup.contains(e.target))) return;
      const rect = anchor.getBoundingClientRect();
      const width = Math.max(minWidth, rect.width);
      Object.assign(popup.style, { width: `${width}px`, maxHeight: "" });
      const at = placePopup(rect, { width, height: popup.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, minHeight);
      Object.assign(popup.style, { top: `${at.top}px`, left: `${at.left}px`, maxHeight: `${at.maxHeight}px` });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, ...size]);
}

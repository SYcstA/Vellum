import { act, createElement, useRef } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { placePopup, stepDay, usePlacedPopup } from "./popup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const view = { width: 400, height: 500 };
const popup = { width: 220, height: 250 };
const at = (top: number, left = 20) => ({ top, bottom: top + 30, left });

describe("placePopup", () => {
  it("opens below the anchor when it fits, even touching the edges", () => {
    expect(placePopup(at(40), popup, view)).toEqual({ top: 74, left: 20, maxHeight: 250 });
    expect(placePopup(at(216, 180), popup, view)).toEqual({ top: 250, left: 180, maxHeight: 250 });
  });

  it("flips above when there is no room below", () => {
    expect(placePopup(at(400), popup, view)).toEqual({ top: 146, left: 20, maxHeight: 250 });
  });

  it("shifts left when it would leave the right side", () => {
    expect(placePopup(at(40, 300), popup, view).left).toBe(176);
  });

  it("stays inside the left side", () => {
    expect(placePopup(at(40, -30), popup, view).left).toBe(4);
  });

  it("covers the anchor when neither side fits", () => {
    expect(placePopup(at(100), popup, { width: 320, height: 280 })).toEqual({ top: 26, left: 20, maxHeight: 250 });
  });

  it("limits the height to the window", () => {
    expect(placePopup(at(100), popup, { width: 320, height: 200 })).toEqual({ top: 4, left: 20, maxHeight: 192 });
  });

  it("shrinks on the roomier side when that leaves at least minHeight", () => {
    const small = { width: 320, height: 340 };
    expect(placePopup(at(80), popup, small, 120)).toEqual({ top: 114, left: 20, maxHeight: 222 });
    expect(placePopup(at(220), popup, small, 120)).toEqual({ top: 4, left: 20, maxHeight: 212 });
  });
});

describe("placePopup with a scrollable popup", () => {
  it("prefers showing it whole above to shrinking it below", () => {
    expect(placePopup({ top: 300, bottom: 330, left: 20 }, popup, view, 120)).toEqual({ top: 46, left: 20, maxHeight: 250 });
  });
});

describe("usePlacedPopup", () => {
  it("follows its anchor when the window is resized or scrolled, but not when the popup itself scrolls", () => {
    const failed = vi.fn((e: ErrorEvent) => e.preventDefault());
    window.addEventListener("error", failed);
    const div = document.body.appendChild(document.createElement("div"));
    act(() => createRoot(div).render(createElement(() => {
      const anchor = useRef<HTMLButtonElement>(null), popup = useRef<HTMLDivElement>(null);
      usePlacedPopup(true, anchor, popup, {}, []);
      return createElement("p", null, createElement("button", { ref: anchor }), createElement("div", { ref: popup }));
    })));
    const popup = div.querySelector("div")!;
    const moveTo = (bottom: number) => { div.querySelector("button")!.getBoundingClientRect = () => ({ top: bottom - 30, bottom, left: 20, width: 100 }) as DOMRect; };
    moveTo(50);
    window.dispatchEvent(new Event("resize"));
    expect(popup.style.top).toBe("54px");
    moveTo(90);
    popup.dispatchEvent(new Event("scroll"));
    expect(popup.style.top).toBe("54px");
    document.dispatchEvent(new Event("scroll"));
    expect(popup.style.top).toBe("94px");
    expect(failed).not.toHaveBeenCalled();
    window.removeEventListener("error", failed);
  });
});

describe("stepDay", () => {
  it("knows the day and week arrows and the month keys, and no other key", () => {
    expect(stepDay("2027-03-01", "ArrowLeft")).toBe("2027-02-28");
    expect(stepDay("2027-02-28", "ArrowRight")).toBe("2027-03-01");
    expect(stepDay("2027-01-03", "ArrowUp")).toBe("2026-12-27");
    expect(stepDay("2026-12-27", "ArrowDown")).toBe("2027-01-03");
    expect(stepDay("2027-01-15", "PageUp")).toBe("2026-12-15");
    expect(stepDay("2028-01-31", "PageDown")).toBe("2028-02-29");
    expect(stepDay("2027-01-15", "Enter")).toBeNull();
  });
});

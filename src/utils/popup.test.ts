import { describe, expect, it } from "vitest";
import { placePopup } from "./popup";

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

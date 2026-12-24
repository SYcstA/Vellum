import { beforeEach, describe, expect, it, vi } from "vitest";

const pill = vi.hoisted(() => ({ setZoom: vi.fn(), setSize: vi.fn(), setPosition: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({ WebviewWindow: { getByLabel: async () => pill } }));

import { fitPill, pillPosition, pillRect } from "./miniWindow";

const area = (x: number, y: number, w: number, h: number, scale = 1) => ({ x, y, width: w, height: h, scale });
const laptop = area(0, 0, 1920, 1032);
const left = area(-1920, 0, 1920, 1080);

describe("pillPosition (300x56 pill, physical pixels)", () => {
  it("starts bottom right, 16 px off the edges, on the first screen", () => {
    expect(pillPosition(null, [laptop, left])).toEqual({ x: 1604, y: 960 });
  });
  it("scales with the display", () => {
    expect(pillPosition(null, [area(0, 0, 2880, 1704, 1.5)])).toEqual({ x: 2406, y: 1596 });
  });
  it("keeps a saved spot, also on a second screen left of the first", () => {
    expect(pillPosition({ x: 40, y: 60 }, [laptop, left])).toEqual({ x: 40, y: 60 });
    expect(pillPosition({ x: -500, y: 60 }, [laptop, left])).toEqual({ x: -500, y: 60 });
  });
  it("goes back to the default when that screen is unplugged", () => {
    expect(pillPosition({ x: -500, y: 60 }, [laptop])).toEqual({ x: 1604, y: 960 });
  });
  it("pulls a spot that hangs over an edge back in", () => {
    expect(pillPosition({ x: 1700, y: 1000 }, [laptop])).toEqual({ x: 1620, y: 976 });
    expect(pillPosition({ x: -100, y: -10 }, [laptop])).toEqual({ x: 0, y: 0 });
  });
  it("ignores junk and survives having no screen info", () => {
    expect(pillPosition({ x: NaN, y: 3 }, [laptop])).toEqual({ x: 1604, y: 960 });
    expect(pillPosition(null, [])).toBeNull();
  });
});

const HOME = { width: 1920, height: 1032 };
const A = { ...laptop, name: "A" }, B = { ...area(1920, 0, 1920, 1020, 1.25), name: "B" };
const plain = { size: 1, fit: false };

describe("pillRect", () => {
  it("is as before at 1x", () => {
    expect(pillRect(null, [A, B], plain, HOME)).toEqual({ x: 1604, y: 960, width: 300, height: 56, zoom: 1 });
    expect(pillRect({ x: 2000, y: 60 }, [A, B], plain, HOME)).toEqual({ x: 2000, y: 60, width: 375, height: 70, zoom: 1 });
  });
  it("grows into the corner, and is smaller on the smaller monitor", () => {
    expect(pillRect(null, [A, B], { size: 2, fit: false }, HOME)).toEqual({ x: 1288, y: 888, width: 600, height: 112, zoom: 2 });
    const r = pillRect({ x: 2000, y: 60 }, [A, B], { size: 1, fit: true }, HOME)!;
    expect(r.zoom).toBeCloseTo(816 / 1032);
    expect(r.width).toBe(Math.round(375 * 816 / 1032));
  });
});

describe("fitPill", () => {
  const SAVED = "vellum_mini_pos";
  const at = () => pill.setPosition.mock.lastCall?.[0];
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });
  it("remembers where the user put it, not where a bigger size pulled it", async () => {
    await fitPill([A], plain, HOME);
    await fitPill([A], plain, HOME, { x: 1604, y: 960 });
    expect(localStorage.getItem(SAVED)).toBeNull();
    await fitPill([A], plain, HOME, { x: 1500, y: 970 });
    expect(JSON.parse(localStorage.getItem(SAVED)!)).toEqual({ x: 1500, y: 970 });
    await fitPill([A], { size: 2, fit: false }, HOME);
    expect(at()).toMatchObject({ x: 1320, y: 920 });
    await fitPill([A], { size: 2, fit: false }, HOME, { x: 1320, y: 920 });
    await fitPill([A], plain, HOME);
    expect(at()).toMatchObject({ x: 1500, y: 970 });
    expect(pill.setSize.mock.lastCall![0]).toMatchObject({ width: 300, height: 56 });
  });
  it("only gets another zoom from a move to another monitor", async () => {
    const fit = { size: 1, fit: true };
    await fitPill([A, B], fit, HOME);
    vi.clearAllMocks();
    await fitPill([A, B], fit, HOME, { x: 100, y: 100 });
    expect(pill.setZoom).not.toHaveBeenCalled();
    await fitPill([A, B], fit, HOME, { x: 2500, y: 100 });
    expect(pill.setZoom).toHaveBeenLastCalledWith(816 / 1032);
    await fitPill([A, B], fit, HOME, { x: 100, y: 100 });
    expect(pill.setZoom).toHaveBeenLastCalledWith(1);
    expect(pill.setSize.mock.lastCall![0]).toMatchObject({ width: 300, height: 56 });
  });
});

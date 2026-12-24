import { describe, expect, it } from "vitest";
import { alike, fromScreen, toScreen, zoomOn, type Look, type Place, type Placed, type Screen } from "./zoom";

const screen = (name: string, x: number, y: number, width: number, height: number, scale = 1): Screen => ({ name, x, y, width, height, scale });
/** The two monitors this was made for: 1920x1080 at 100%, and 1536x864 logical at 125% to its right. */
const home = screen("A", 0, 0, 1920, 1032);
const small = screen("B", 1920, 0, 1920, 1020, 1.25);
const HOME = { width: 1920, height: 1032 }, SMALL = { width: 1536, height: 816 };
const WIDGET = { width: 420, height: 400 };
const look = (size = 1, fit = true): Look => ({ size, fit });
/** A drag that ends there, as Windows and tao leave it: the same logical size on the new screen. */
const drag = (last: Placed, x: number, y: number, to: Screen) => ({
  x, y, width: Math.round(last.rect.width / last.scale * to.scale), height: Math.round(last.rect.height / last.scale * to.scale),
});
/** What the app does after a drop. */
const drop = (last: Placed, x: number, y: number, to: Screen, l: Look): Placed & { zoom: number } => {
  const place = fromScreen(drag(last, x, y, to), to, l, last);
  const { zoom, ...rect } = toScreen(place, to, l);
  return { rect, scale: to.scale, place, zoom };
};
const start = (place: Place, s: Screen, l: Look) => {
  const { zoom, ...rect } = toScreen(place, s, l);
  return { rect, scale: s.scale, place, zoom };
};

describe("zoomOn", () => {
  it.each([0.5, 0.75, 1, 1.25, 1.5, 2])("is just the size at home (%sx)", (size) => {
    expect(zoomOn(HOME, HOME, WIDGET, look(size))).toBe(size);
    expect(zoomOn(HOME, HOME, HOME, look(size))).toBe(size);
  });
  it("follows the smaller ratio of the work areas", () => {
    expect(zoomOn(SMALL, HOME, WIDGET, look())).toBeCloseTo(816 / 1032);
    expect(zoomOn({ width: 1536, height: 1032 }, HOME, WIDGET, look())).toBeCloseTo(0.8);
    expect(zoomOn(SMALL, { width: 1920, height: 1020 }, WIDGET, look())).toBeCloseTo(0.8);
    expect(zoomOn(HOME, SMALL, WIDGET, look(1.5))).toBeCloseTo(1.5 * 1.25);
  });
  it("stays the size with Fit to screen off", () => {
    expect(zoomOn(SMALL, HOME, WIDGET, look(1.25, false))).toBe(1.25);
  });
  it("does not get smaller than 0.6 by itself, but 0.5x stays 0.5x", () => {
    const tiny = { width: 800, height: 560 };
    expect(zoomOn(tiny, HOME, WIDGET, look())).toBe(0.6);
    expect(zoomOn(tiny, HOME, WIDGET, look(0.75))).toBe(0.6);
    expect(zoomOn(tiny, HOME, WIDGET, look(0.5))).toBe(0.5);
    expect(zoomOn(HOME, HOME, WIDGET, look(0.5))).toBe(0.5);
  });
  it("ignores a moved or hidden taskbar, unless the window would not fit any more", () => {
    for (const area of [{ width: 1860, height: 1080 }, { width: 1920, height: 1080 }]) {
      expect(zoomOn(area, HOME, WIDGET, look())).toBe(1);
      expect(zoomOn(HOME, area, WIDGET, look())).toBe(1);
    }
    expect(zoomOn({ width: 1860, height: 1080 }, HOME, HOME, look())).toBeCloseTo(1860 / 1920);
  });
});

describe("alike", () => {
  it("tells a taskbar from another resolution", () => {
    expect(alike(HOME, { width: 1860, height: 1080 })).toBe(true);
    expect(alike(HOME, SMALL)).toBe(false);
  });
});

describe("toScreen", () => {
  const place: Place = { x: 100, y: 50, width: 400, height: 300, home: HOME };
  it("changes nothing at 1x at home", () => {
    expect(toScreen(place, home, look())).toEqual({ x: 100, y: 50, width: 400, height: 300, zoom: 1 });
  });
  it("grows and shrinks with the size, from the same corner", () => {
    expect(toScreen(place, home, look(2))).toEqual({ x: 100, y: 50, width: 800, height: 600, zoom: 2 });
    expect(toScreen(place, home, look(0.5))).toEqual({ x: 100, y: 50, width: 200, height: 150, zoom: 0.5 });
  });
  it("is never bigger than the screen, nor off it", () => {
    expect(toScreen({ x: 48, y: 26, width: 1824, height: 980 }, home, look(2))).toEqual({ x: 0, y: 0, width: 1920, height: 1032, zoom: 2 });
    expect(toScreen({ x: 1700, y: -20, width: 400, height: 300 }, home, look())).toMatchObject({ x: 1520, y: 0 });
  });
  it("keeps its share of a smaller screen, so what fitted still fits", () => {
    const r = toScreen({ x: 48, y: 26, width: 1824, height: 980, home: HOME }, small, look());
    expect(r.zoom).toBeCloseTo(816 / 1032);
    expect(r).toMatchObject({ x: 1968, y: 26 });
    expect(r.width / small.scale / r.zoom).toBeCloseTo(1824, 0);
    expect(r.height / small.scale / r.zoom).toBeCloseTo(980, 0);
    const corner = toScreen({ x: 1500, y: 632, width: 420, height: 400, home: HOME }, small, look());
    expect(corner.x + corner.width).toBeLessThanOrEqual(small.x + small.width);
    expect(corner.y + corner.height).toBeLessThanOrEqual(small.y + small.height);
  });
  it("without a home the screen it is on is the home", () => {
    expect(toScreen({ x: 10, y: 20, width: 500, height: 400 }, small, look())).toEqual({ x: 1933, y: 25, width: 625, height: 500, zoom: 1 });
  });
  it("keeps the minimum size in CSS px", () => {
    expect(toScreen({ ...place, width: 10, height: 10 }, home, look(0.5), [300, 340])).toMatchObject({ width: 150, height: 170 });
  });
});

describe("dragged to another monitor and back", () => {
  const places: Place[] = [{ x: 48, y: 26, width: 1824, height: 980 }, { x: 333, y: 77, width: 421, height: 399 }, { x: 0, y: 0, width: 1920, height: 1032 }];
  it.each(places.flatMap((p) => [0.5, 1, 1.25, 2].map((size) => [p, size] as const)))("%j at %sx is exactly as before", (p, size) => {
    const at = start({ ...p, home: HOME }, home, look(size));
    let now: Placed & { zoom: number } = at;
    for (let i = 0; i < 25; i++) {
      now = drop(now, 1920 + 40 + i, 30, small, look(size));
      expect(now.place).toMatchObject({ width: p.width, height: p.height, home: HOME });
      now = drop(now, 1925, 31 + i, small, look(size));
      now = drop(now, at.rect.x, at.rect.y, home, look(size));
    }
    expect(now.rect).toEqual(at.rect);
    expect(now.zoom).toBe(at.zoom);
  });
  it("remembers the first home when nothing was saved yet", () => {
    const at = start({ x: 333, y: 77, width: 421, height: 399 }, home, look());
    expect(drop(at, 2000, 30, small, look()).place.home).toEqual(SMALL);
    const known = start({ x: 333, y: 77, width: 421, height: 399, home: HOME }, home, look());
    expect(drop(known, 2000, 30, small, look()).place.home).toEqual(HOME);
  });
});

describe("fromScreen", () => {
  const at = start({ x: 100, y: 50, width: 400, height: 300, home: HOME, monitor: "A" }, home, look(2));
  it("comes back to the same pixels", () => {
    for (const s of [home, small]) for (const size of [0.5, 1, 1.5]) {
      const rect = { x: s.x + 201, y: s.y + 77, width: 633, height: 511 };
      expect(toScreen(fromScreen(rect, s, look(size), { ...at, rect: { ...rect, width: 1 } }), s, look(size))).toMatchObject(rect);
    }
  });
  it("saves nothing new for a window that is where it was put, also when it was pulled in", () => {
    const pulled = start({ x: 48, y: 26, width: 1824, height: 980, home: HOME }, home, look(2));
    expect(fromScreen(pulled.rect, home, look(2), pulled)).toBe(pulled.place);
  });
  it("keeps the home size of a pulled-in window that is only moved", () => {
    const pulled = start({ x: 48, y: 26, width: 1000, height: 980, home: HOME }, home, look(1.5));
    expect(pulled.rect).toEqual({ x: 48, y: 0, width: 1500, height: 1032 });
    expect(fromScreen({ ...pulled.rect, x: 90 }, home, look(1.5), pulled)).toEqual({ x: 90, y: 0, width: 1000, height: 980, home: HOME, monitor: "A" });
  });
  it("takes over a size the user gave it, in home units", () => {
    expect(fromScreen({ ...at.rect, width: 1000 }, home, look(2), at)).toMatchObject({ width: 500, height: 300 });
    const there = drop(at, 2000, 30, small, look(1));
    const wide = fromScreen({ ...there.rect, width: 1200 }, small, look(1), there);
    expect(wide.width).toBeCloseTo(1200 / 1.25 / (816 / 1032));
    expect(toScreen(wide, small, look(1)).width).toBe(1200);
  });
  it("does not take a rescale by Windows for a resize", () => {
    expect(fromScreen({ x: 1930, y: 10, width: 1001, height: 749 }, small, look(2), at)).toMatchObject({ width: 400, height: 300 });
    // "Show window contents while dragging" off: not rescaled at all.
    expect(fromScreen({ x: 1930, y: 10, width: 800, height: 600 }, small, look(2), at)).toMatchObject({ width: 400, height: 300 });
  });
});

describe("the same monitor, changed", () => {
  const place: Place = { x: 1400, y: 600, width: 420, height: 400, home: HOME, monitor: "A" };
  it("another resolution keeps the share of the screen, and the old one brings all back", () => {
    const before = toScreen(place, home, look());
    const less = screen("A", 0, 0, 1280, 672);
    const r = toScreen(place, less, look());
    expect(r.zoom).toBeCloseTo(672 / 1032);
    expect(r.x).toBe(Math.round(1400 * 1280 / 1920));
    expect(fromScreen({ x: r.x, y: r.y, width: r.width, height: r.height }, less, look(), { rect: r, scale: 1, place })).toBe(place);
    expect(toScreen(place, home, look())).toEqual(before);
  });
  it("another DPI counts by its logical size", () => {
    expect(toScreen(place, screen("A", 0, 0, 1920, 1020, 1.25), look()).zoom).toBeCloseTo(816 / 1032);
  });
  it("a taskbar at the left keeps the size", () => {
    expect(toScreen(place, screen("A", 60, 0, 1860, 1080), look())).toMatchObject({ width: 420, height: 400, zoom: 1 });
  });
});

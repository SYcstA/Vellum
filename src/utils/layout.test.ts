import { describe, expect, it } from "vitest";
import { dashboardRoom, freePlace, tidyLayout, tidyScreen, type Rect, type WidgetName } from "./layout";

const ALL: WidgetName[] = ["todo", "calendar", "notes", "log", "settings", "focus", "sound"];
const MIN = { todo: [320, 280], calendar: [300, 340], notes: [380, 280], log: [300, 200], settings: [280, 260], focus: [280, 260], sound: [280, 260] };
const SUBSETS = Array.from({ length: 127 }, (_, i) => ALL.filter((_, bit) => (i + 1) & (1 << bit)));
const hit = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const area = (r: Rect) => r.width * r.height;
const entries = (l: ReturnType<typeof tidyLayout>) => Object.entries(l) as [WidgetName, Rect][];
const overlaps = (l: ReturnType<typeof tidyLayout>) =>
  entries(l).flatMap(([a, ra], i) => entries(l).slice(i + 1).filter(([, rb]) => hit(ra, rb)).map(([b]) => `${a}+${b}`));

describe("tidyLayout", () => {
  it.each([[1459, 775], [1824, 980], [1920, 1032], [2560, 1392]])("%ix%i: any widgets, apart, clear of dock and controls", (w, h) => {
    const controls = { x: w - 144, y: 0, width: 144, height: 50 };
    for (const names of SUBSETS) {
      const l = tidyLayout(w, h, names);
      expect(Object.keys(l).sort()).toEqual([...names].sort());
      expect([names, overlaps(l)]).toEqual([names, []]);
      for (const [n, r] of entries(l)) {
        expect(Object.values(r).every(Number.isInteger)).toBe(true);
        expect([n, r.width >= MIN[n][0], r.height >= MIN[n][1]]).toEqual([n, true, true]);
        expect([n, r.x >= 0, r.y >= 0, r.x + r.width <= w, r.y + r.height <= h - 92, hit(r, controls)]).toEqual([n, true, true, true, true, false]);
      }
    }
  });

  it("uses the room: the main three fill most of a 1824x980 window", () => {
    const l = tidyLayout(1824, 980, ["notes", "todo", "calendar"]);
    expect(entries(l).reduce((sum, [, r]) => sum + area(r), 0)).toBeGreaterThan(0.7 * 1824 * (980 - 92));
  });

  it.each([[1459, 775], [1824, 980], [2560, 1392]])("%ix%i: Notes is the widest, and Log and Settings the least", (w, h) => {
    for (const names of SUBSETS.filter((s) => s.includes("notes"))) {
      const l = tidyLayout(w, h, names);
      for (const [n, r] of entries(l)) if (n !== "notes") expect([names, n, r.width <= l.notes!.width]).toEqual([names, n, true]);
    }
    const l = tidyLayout(w, h);
    for (const n of ["log", "settings"] as const) for (const main of ["notes", "todo", "calendar"] as const) expect(area(l[n]!)).toBeLessThan(area(l[main]!));
  });

  it.each([[1459, 775], [1824, 980]])("%ix%i: next to the main three, Log stands in a bottom corner", (w, h) => {
    for (const names of SUBSETS.filter((s) => ["notes", "todo", "calendar", "log"].every((n) => s.includes(n as WidgetName)))) {
      const l = tidyLayout(w, h, names);
      const all = entries(l).map(([, r]) => r);
      const { x, y, width, height } = l.log!;
      const side = x === Math.min(...all.map((r) => r.x)) || x + width === Math.max(...all.map((r) => r.x + r.width));
      expect([names, side, y + height === Math.max(...all.map((r) => r.y + r.height))]).toEqual([names, true, true]);
    }
  });

  it("keeps a single widget reasonable, in the middle", () => {
    for (const n of ALL) {
      const { x, width, height } = tidyLayout(2560, 1392, [n])[n]!;
      expect([n, width <= 1250, height <= 1000, Math.abs(2560 - 2 * x - width) <= 1]).toEqual([n, true, true, true]);
    }
    expect(tidyLayout(1824, 980, ["focus"]).focus).toMatchObject({ width: 420, height: 360 });
  });

  it("1920x1080 at 150%: goes beside the window controls rather than overlap", () => {
    expect(overlaps(tidyLayout(1216, 638, ALL.filter((n) => n !== "settings")))).toEqual([]);
  });

  it("1100x600: too small for all; the least relevant go over the others and leave the headers free", () => {
    expect(overlaps(tidyLayout(1100, 600, ["notes", "todo", "calendar"]))).toEqual([]);
    const l = tidyLayout(1100, 600);
    expect(overlaps(l).every((pair) => /log|settings|focus|sound/.test(pair))).toBe(true);
    for (const n of ["notes", "todo", "calendar"] as const) for (const o of ["log", "settings", "focus", "sound"] as const) {
      expect([n, o, hit({ ...l[n]!, height: 40 }, l[o]!)]).toEqual([n, o, false]);
    }
  });

  it.each([[900, 500], [700, 420], [200, 150]])("%ix%i: nothing outside", (w, h) => {
    for (const [, r] of entries(tidyLayout(w, h))) {
      for (const v of Object.values(r)) expect(Number.isInteger(v) && v >= 0).toBe(true);
      expect(r.x + r.width).toBeLessThanOrEqual(w);
      expect(r.y + r.height).toBeLessThanOrEqual(h);
    }
  });
});

describe("tidyScreen", () => {
  it.each([[0, 84], [84, 0]])("leaves %i px at the top and %i at the bottom to the dock", (top, bottom) => {
    for (const names of SUBSETS) {
      const l = tidyScreen(1920, 1032.5, top, bottom, names);
      expect([names, overlaps(l)]).toEqual([names, []]);
      for (const [, r] of entries(l)) expect([r.y >= top, r.y + r.height <= 1032 - bottom]).toEqual([true, true]);
    }
  });
});

describe("freePlace", () => {
  const room = dashboardRoom(1824, 980);
  const own = { x: 100, y: 100, width: 400, height: 400 };
  it("leaves a widget alone that covers nothing, or only a part", () => {
    expect(freePlace(own, [{ ...own, x: 510 }], room)).toBeNull();
    expect(freePlace(own, [{ ...own, x: 320 }], room)).toBeNull();
  });
  it("finds free room of the same size", () => {
    const taken = [own, { x: 520, y: 100, width: 500, height: 700 }];
    const at = freePlace(own, taken, room)!;
    expect(at).toMatchObject({ width: 400, height: 400 });
    expect(taken.some((t) => hit(t, at))).toBe(false);
  });
  it("does not make it smaller to fit", () => {
    expect(freePlace(own, [{ x: 0, y: 0, width: 1424, height: 980 }], room)).toBeNull();
    const { notes } = tidyLayout(1824, 980, ["calendar", "notes", "settings"]);
    expect(freePlace(notes!, Object.values(tidyLayout(1824, 980, ["calendar", "settings"])), room)).toBeNull();
    // Nor when it is bigger than the room itself.
    expect(freePlace({ x: 0, y: 0, width: 1820, height: 300 }, [{ x: 0, y: 0, width: 1820, height: 300 }], room)).toBeNull();
  });
});

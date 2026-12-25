import { describe, expect, it } from "vitest";
import { tidyLayout } from "./layout";

const r = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const SIX = ["todo", "calendar", "notes", "log", "focus", "sound"] as const;
const MIN = { todo: [320, 280], calendar: [300, 340], notes: [380, 280], log: [300, 200], settings: [280, 260], focus: [280, 260], sound: [280, 260] };
type R = ReturnType<typeof r>;
const hit = (a: R, b: R) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe("tidyLayout", () => {
  it("1366x768 screen: three columns, Settings over the right edge", () => {
    expect(tidyLayout(1297, 684)).toEqual({
      todo: r(17, 48, 411, 280), focus: r(17, 332, 411, 260),
      calendar: r(432, 48, 373, 340), log: r(432, 392, 373, 200),
      notes: r(809, 48, 471, 280), sound: r(809, 332, 471, 260),
      settings: r(961, 48, 320, 280),
    });
  });

  it("1459x775: full widths, lower rows", () => {
    expect(tidyLayout(1459, 775)).toEqual({
      todo: r(65, 48, 420, 347), focus: r(65, 419, 420, 264),
      calendar: r(509, 48, 380, 347), log: r(509, 419, 380, 264),
      notes: r(913, 48, 480, 347), sound: r(913, 419, 480, 264),
      settings: r(1123, 48, 320, 347),
    });
  });

  it("1824x980, the first start on a 1920x1080 screen: full sizes, Settings beside Notes", () => {
    expect(tidyLayout(1824, 980)).toEqual({
      todo: r(156, 106, 420, 400), focus: r(156, 530, 420, 300),
      calendar: r(600, 106, 380, 400), log: r(600, 530, 380, 300),
      notes: r(1004, 106, 480, 400), sound: r(1004, 530, 480, 300),
      settings: r(1488, 106, 320, 400),
    });
  });

  it("1920x1032: moves a little left so Settings does not cover Notes", () => {
    const l = tidyLayout(1920, 1032);
    expect([l.todo.x, l.notes.x + l.notes.width, l.settings.x, l.settings.x + l.settings.width]).toEqual([252, 1580, 1584, 1904]);
  });

  it.each([[1297, 684], [1459, 775], [1824, 980], [2432, 1329]])("%ix%i: inside, apart, clear of dock and controls", (w, h) => {
    const l = tidyLayout(w, h);
    for (const [name, [mw, mh]] of Object.entries(MIN)) {
      const a = l[name as keyof typeof l];
      for (const v of Object.values(a)) expect(Number.isInteger(v) && v >= 0).toBe(true);
      expect(a.width).toBeGreaterThanOrEqual(mw);
      expect(a.height).toBeGreaterThanOrEqual(mh);
      expect(a.x + a.width).toBeLessThanOrEqual(w);
      expect(a.y).toBeGreaterThanOrEqual(48);
      expect(a.y + a.height).toBeLessThanOrEqual(h - 92);
    }
    SIX.forEach((a, i) => SIX.slice(i + 1).forEach((b) => expect([a, b, hit(l[a], l[b])]).toEqual([a, b, false])));
    // Centred without Settings, which is mostly closed, unless a move left keeps it clear.
    if (w === 1824) return expect(hit(l.settings, l.notes)).toBe(false);
    const left = Math.min(...SIX.map((n) => l[n].x));
    const right = w - Math.max(...SIX.map((n) => l[n].x + l[n].width));
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
  });

  it("1920x1080 at 150%: goes up beside the window controls rather than overlap", () => {
    const l = tidyLayout(1216, 638);
    SIX.forEach((a, i) => SIX.slice(i + 1).forEach((b) => expect([a, b, hit(l[a], l[b])]).toEqual([a, b, false])));
    expect([l.todo.y, l.focus.y, l.focus.y + l.focus.height]).toEqual([2, 286, 546]);
  });

  it.each([[900, 500], [700, 420], [200, 150]])("%ix%i: too small to avoid overlap, still nothing outside", (w, h) => {
    for (const a of Object.values(tidyLayout(w, h))) {
      for (const v of Object.values(a)) expect(Number.isInteger(v) && v >= 0).toBe(true);
      expect(a.x + a.width).toBeLessThanOrEqual(w);
      expect(a.y + a.height).toBeLessThanOrEqual(h);
    }
  });
});

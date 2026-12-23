import { describe, expect, it } from "vitest";
import { pillPosition } from "./miniWindow";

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

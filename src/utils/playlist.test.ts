import { describe, expect, it } from "vitest";
import { nextIndex, prevIndex, shuffleOrder } from "./playlist";

const zero = () => 0;

describe("shuffleOrder", () => {
  it("starts with the current track and shuffles the rest", () => {
    expect(shuffleOrder(4, 2, zero)).toEqual([2, 1, 3, 0]);
  });

  it("shuffles everything when nothing is current", () => {
    expect(shuffleOrder(4, -1, zero)).toEqual([1, 2, 3, 0]);
  });

  it("ignores a current track that is out of range", () => {
    expect(shuffleOrder(3, 7, zero)).toEqual([1, 2, 0]);
  });

  it("handles empty and single-track albums", () => {
    expect(shuffleOrder(0, -1)).toEqual([]);
    expect(shuffleOrder(1, 0)).toEqual([0]);
  });
});

describe("nextIndex", () => {
  it("follows the order and wraps to the start", () => {
    expect(nextIndex([2, 0, 1], 2)).toBe(0);
    expect(nextIndex([2, 0, 1], 1)).toBe(2);
  });

  it("returns the first for an unknown track and -1 for an empty order", () => {
    expect(nextIndex([2, 0, 1], 9)).toBe(2);
    expect(nextIndex([], 0)).toBe(-1);
  });
});

describe("prevIndex", () => {
  it("goes back and wraps to the end", () => {
    expect(prevIndex([2, 0, 1], 1)).toBe(0);
    expect(prevIndex([2, 0, 1], 2)).toBe(1);
  });

  it("returns the last for an unknown track and -1 for an empty order", () => {
    expect(prevIndex([2, 0, 1], 9)).toBe(1);
    expect(prevIndex([], 0)).toBe(-1);
  });
});

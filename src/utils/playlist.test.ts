import { describe, expect, it } from "vitest";
import { draw, neighbour } from "./playlist";

const zero = () => 0;
const abcd = ["a", "b", "c", "d"];

describe("neighbour", () => {
  it("follows the order both ways and wraps around", () => {
    const all = new Set(abcd);
    expect([neighbour(abcd, all, "a", 1), neighbour(abcd, all, "d", 1)]).toEqual(["b", "a"]);
    expect([neighbour(abcd, all, "b", -1), neighbour(abcd, all, "a", -1)]).toEqual(["a", "d"]);
  });

  it("skips what is not in the queue, and goes on from a song that left it", () => {
    const queue = new Set(["a", "d"]);
    expect([neighbour(abcd, queue, "a", 1), neighbour(abcd, queue, "d", -1)]).toEqual(["d", "a"]);
    expect([neighbour(abcd, queue, "b", 1), neighbour(abcd, queue, "b", -1)]).toEqual(["d", "a"]);
  });

  it("starts at the first or the last when nothing is current", () => {
    const queue = new Set(["b", "c"]);
    expect([neighbour(abcd, queue, "", 1), neighbour(abcd, queue, "", -1)]).toEqual(["b", "c"]);
  });

  it("repeats a queue of one", () => {
    expect(neighbour(abcd, new Set(["c"]), "c", 1)).toBe("c");
    expect(neighbour(abcd, new Set(["c"]), "c", -1)).toBe("c");
  });
});

describe("draw", () => {
  it("adds a song that was not heard yet, at the end or at the start", () => {
    expect(draw(["a", "b"], new Set(abcd), "b", 1, zero)).toEqual(["a", "b", "c"]);
    expect(draw(["a", "b"], new Set(abcd), "a", -1, zero)).toEqual(["c", "a", "b"]);
  });

  it("draws nothing while going back over heard songs", () => {
    expect(draw(["a", "b"], new Set(abcd), "a", 1, zero)).toEqual(["a", "b"]);
    expect(draw(["a", "b"], new Set(abcd), "b", -1, zero)).toEqual(["a", "b"]);
  });

  it("stays as it is once all are heard", () => {
    expect(draw(["b", "a"], new Set(["a", "b"]), "a", 1, zero)).toEqual(["b", "a"]);
    expect(draw(["b", "a"], new Set(["a", "b"]), "b", -1, zero)).toEqual(["b", "a"]);
  });

  it("begins with the current song when that is unknown", () => {
    expect(draw([], new Set(abcd), "c", 1, zero)).toEqual(["c", "a"]);
  });

  it("draws again when everything ahead has left the queue", () => {
    expect(draw(["a", "b"], new Set(["a", "c"]), "a", 1, zero)).toEqual(["a", "b", "c"]);
  });
});

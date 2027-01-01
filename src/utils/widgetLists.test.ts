import { expect, it } from "vitest";
// @ts-expect-error no Node types in this project
import { readFileSync } from "node:fs";
import { WIDGETS } from "../store/shared";
import { MIN, ORDER, RANK } from "./layout";

// The compiler checks the maps by widget name; these lists it cannot.
it("knows the same widgets in Rust as here: a missing one would not open in Floating mode", () => {
  const rust: string = readFileSync("src-tauri/src/lib.rs", "utf8");
  const list = /const WIDGETS: \[&str; \d+\] = \[([^\]]*)\]/.exec(rust)![1];
  expect([...list.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([...WIDGETS]);
});

it("gives every widget a place in the tidy layout, in both of its orders", () => {
  const all = Object.keys(MIN).sort();
  expect(all).toEqual([...WIDGETS.filter((n) => n !== "dock"), "soundBar"].sort());
  expect([...ORDER].sort()).toEqual(all);
  expect([...RANK].sort()).toEqual(all);
});

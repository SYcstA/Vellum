import { expect, it } from "vitest";
import credits from "./credits.json";

const files = Object.keys(import.meta.glob("./*.{ogg,m4a}")).map((f) => f.slice(2)).sort();

it("every sound that ships has a full credit, and no credit is left over", () => {
  expect(credits.map((c) => c.file).sort()).toEqual(files);
  for (const c of credits) {
    expect(Object.entries(c).filter(([, v]) => !v.trim())).toEqual([]);
    expect(c.source).toMatch(/^https:\/\/freesound\.org\/people\/[^/]+\/sounds\/\d+\/$/);
    expect(c.licence).toBe("CC0 1.0");
  }
});

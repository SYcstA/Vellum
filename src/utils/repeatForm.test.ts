import { describe, it, expect } from "vitest";
import { repeatOnSave } from "./repeatForm";

const today = "2026-12-24";

describe("repeatOnSave", () => {
  it("None drops the repeat and keeps the deadline", () => {
    const saved = { repeat: "weekly", deadline: "2026-12-28" };
    expect(repeatOnSave({ kind: "", deadline: "2026-12-28", saved, today })).toEqual({ deadline: "2026-12-28", repeat: undefined });
    expect(repeatOnSave({ kind: "", deadline: "", today })).toEqual({ deadline: "", repeat: undefined });
  });

  it("fills an empty deadline with today and anchors on it", () => {
    expect(repeatOnSave({ kind: "weekly", deadline: "", today })).toEqual({ deadline: "2026-12-24", repeat: "weekly" });
    expect(repeatOnSave({ kind: "monthly", deadline: "", today })).toEqual({ deadline: "2026-12-24", repeat: "monthly:24" });
  });

  it("anchors a new repeat on the deadline", () => {
    expect(repeatOnSave({ kind: "yearly", deadline: "2028-02-29", today })).toEqual({ deadline: "2028-02-29", repeat: "yearly:02-29" });
  });

  it("keeps the saved anchor when neither kind nor deadline changed", () => {
    const saved = { repeat: "monthly:31", deadline: "2027-02-28" };
    expect(repeatOnSave({ kind: "monthly", deadline: "2027-02-28", saved, today })).toEqual({ deadline: "2027-02-28", repeat: "monthly:31" });
  });

  it("re-anchors when the deadline changed", () => {
    const saved = { repeat: "monthly:31", deadline: "2027-02-28" };
    expect(repeatOnSave({ kind: "monthly", deadline: "2027-03-15", saved, today })).toEqual({ deadline: "2027-03-15", repeat: "monthly:15" });
  });

  it("re-anchors when the kind changed", () => {
    const saved = { repeat: "monthly:31", deadline: "2027-02-28" };
    expect(repeatOnSave({ kind: "yearly", deadline: "2027-02-28", saved, today })).toEqual({ deadline: "2027-02-28", repeat: "yearly:02-28" });
  });
});

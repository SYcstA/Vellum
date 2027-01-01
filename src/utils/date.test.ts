import { describe, expect, it } from "vitest";
import { addDays, dayName, fullDay } from "./date";

describe("addDays", () => {
  it("adds days within a month", () => {
    expect(addDays("2026-11-01", 1)).toBe("2026-11-02");
  });

  it("rolls over month and year ends", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("handles leap days", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });

  it("returns the same day for 0", () => {
    expect(addDays("2026-11-01", 0)).toBe("2026-11-01");
  });

  it("is not thrown off by a daylight-saving change", () => {
    expect(addDays("2026-03-28", 3)).toBe("2026-03-31");
    expect(addDays("2026-10-24", 3)).toBe("2026-10-27");
  });
});

describe("dayName", () => {
  const today = "2026-12-17"; // a Thursday
  it("says how near a day is", () => {
    expect(dayName("2026-12-16", today)).toBe("Yesterday");
    expect(dayName("2026-12-17", today)).toBe("Today");
    expect(dayName("2026-12-18", today)).toBe("Tomorrow");
  });
  it("names the weekday of every other day, without the year of today", () => {
    expect(dayName("2026-12-15", today)).toBe("Tue 15 Dec");
    expect(dayName("2026-12-19", today)).toBe("Sat 19 Dec");
    expect(dayName("2026-01-05", today)).toBe("Mon 5 Jan");
  });
  it("adds the year when it is another one", () => {
    expect(dayName("2027-01-04", today)).toBe("Mon 4 Jan 2027");
    expect(dayName("2027-01-01", "2026-12-31")).toBe("Tomorrow");
  });
});

it("writes a day in full, for tooltips and fields", () => {
  expect(fullDay("2026-12-05")).toBe("Sat 5 Dec 2026");
});

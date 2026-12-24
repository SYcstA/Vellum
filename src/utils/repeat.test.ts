import { describe, expect, it } from "vitest";
import { isRepeat, makeRepeat, nextDue, repeatKind, repeatLabel, shiftReminder } from "./repeat";

describe("nextDue", () => {
  it.each([
    // repeat, due, finished on, next
    ["weekly", "2026-12-21", "2026-12-24", "2026-12-28"],
    ["weekly", "2026-12-07", "2026-12-24", "2026-12-28"], // three weeks late: one task, in the future
    ["weekly", "2026-12-14", "2026-12-21", "2026-12-28"], // finished on a repeat day: not today again
    ["weekly", "2026-12-28", "2026-12-24", "2027-01-04"], // early
    ["weekdays", "2026-12-25", "2026-12-25", "2026-12-28"], // Friday to Monday
    ["weekdays", "2026-12-22", "2026-12-26", "2026-12-28"], // finished on a Saturday
    ["weekdays", "2026-12-23", "2026-12-23", "2026-12-24"],
    ["daily", "2026-12-20", "2026-12-24", "2026-12-25"],
    ["daily", "2026-12-31", "2026-12-31", "2027-01-01"],
    ["monthly:31", "2027-01-31", "2027-01-31", "2027-02-28"],
    ["monthly:31", "2027-02-28", "2027-02-28", "2027-03-31"],
    ["monthly:31", "2027-01-31", "2027-01-10", "2027-02-28"], // early
    ["monthly:15", "2026-10-15", "2026-12-24", "2027-01-15"],
    ["monthly:24", "2026-11-24", "2026-12-24", "2027-01-24"],
    ["yearly:05-17", "2026-05-17", "2026-12-24", "2027-05-17"],
    ["yearly:05-17", "2027-05-17", "2027-05-10", "2028-05-17"], // early
    ["yearly:02-29", "2027-02-28", "2027-02-28", "2028-02-29"],
    ["yearly:02-29", "2028-02-29", "2028-02-29", "2029-02-28"],
  ])("%s due %s, finished %s → %s", (repeat, due, today, next) => {
    expect(nextDue(repeat, due, today)).toBe(next);
  });
});

describe("makeRepeat", () => {
  it("keeps the day it started on", () => {
    expect(makeRepeat("daily", "2027-01-31")).toBe("daily");
    expect(makeRepeat("weekdays", "2027-01-31")).toBe("weekdays");
    expect(makeRepeat("weekly", "2027-01-31")).toBe("weekly");
    expect(makeRepeat("monthly", "2027-01-31")).toBe("monthly:31");
    expect(makeRepeat("monthly", "2027-01-05")).toBe("monthly:05");
    expect(makeRepeat("yearly", "2028-02-29")).toBe("yearly:02-29");
  });
});

describe("isRepeat", () => {
  it.each(["daily", "weekdays", "weekly", "monthly:01", "monthly:31", "yearly:02-29", "yearly:12-31"])("accepts %s", (s) => {
    expect(isRepeat(s)).toBe(true);
  });
  it.each(["", "Daily", "hourly", "monthly", "monthly:00", "monthly:32", "monthly:5", "yearly:02-30", "yearly:13-01", "yearly:5-17", "weekly:1", "daily "])("rejects %j", (s) => {
    expect(isRepeat(s)).toBe(false);
  });
});

describe("labels", () => {
  it("names the kind", () => {
    expect(repeatKind("monthly:31")).toBe("monthly");
    expect(repeatKind("weekdays")).toBe("weekdays");
    expect(repeatLabel("yearly:05-17")).toBe("Yearly");
    expect(repeatLabel("weekdays")).toBe("Weekdays");
  });
});

describe("shiftReminder", () => {
  it("keeps the distance to the deadline", () => {
    expect(shiftReminder("2026-05-14", "2026-05-17", "2027-05-17")).toBe("2027-05-14");
    expect(shiftReminder("2026-12-21", "2026-12-21", "2026-12-28")).toBe("2026-12-28");
    expect(shiftReminder("2026-12-30", "2026-12-28", "2027-01-04")).toBe("2027-01-06"); // after the deadline
    expect(shiftReminder("2027-02-27", "2027-03-01", "2028-03-01")).toBe("2028-02-28"); // across a leap day
  });
  it("stays empty without a reminder", () => {
    expect(shiftReminder(undefined, "2026-12-21", "2026-12-28")).toBeUndefined();
  });
});

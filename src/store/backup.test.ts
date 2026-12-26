import { describe, expect, it } from "vitest";
import { backupFileName, backupsToDelete, copyFileName, lastCopy, parseBackup, preImportFileName, serializeBackup } from "./backup";

const sample = () => ({
  categories: [
    { ID: 1, Name: "Work" },
    { ID: 4, Name: "Home" },
  ],
  tasks: [
    {
      ID: 7, Category_ID: 1, Title: "Write report", Deadline_Date: "2026-11-05",
      Completion_Date: null, Reminder_Date: "2026-11-04", Status: "pending", Position: 7, Repeat: "monthly:31", Repeat_From: null, Reminded_Date: "2026-11-04",
    },
    {
      ID: 9, Category_ID: 4, Title: "Laundry", Deadline_Date: null,
      Completion_Date: "2026-11-01", Reminder_Date: null, Status: "completed", Position: null, Repeat: null, Repeat_From: 7, Reminded_Date: null,
    },
  ],
  taskTags: [
    { Task_ID: 7, Tag_ID: 1 },
    { Task_ID: 9, Tag_ID: 4 },
    { Task_ID: 9, Tag_ID: 1 },
  ],
  notes: [{ ID: 2, Title: "Ideas", Content: "<p>hi</p>", Position: 2, Archived: 1 }],
  noteTaskTags: [{ Note_ID: 2, Task_ID: 7 }],
  logs: [
    { Timestamp: "2026-11-01 09:00:00", Action_Type: "TASK_ADDED", Detail: "x", Entity_Type: "task", Entity_ID: 7 },
    { Timestamp: "2026-11-01 09:01:00", Action_Type: "OTHER", Detail: "y", Entity_Type: null, Entity_ID: null },
  ],
});

/** Serialize the sample, apply `mutate` to the parsed JSON, return JSON text. */
const tampered = (mutate: (o: any) => void) => {
  const o = JSON.parse(serializeBackup(sample()));
  mutate(o);
  return JSON.stringify(o);
};

describe("serializeBackup / parseBackup", () => {
  it("round-trips all tables with IDs preserved", () => {
    const parsed = parseBackup(serializeBackup(sample()));
    const { app, version, exportedAt, ...tables } = parsed;
    expect(app).toBe("vellum");
    expect(version).toBe(1);
    expect(tables).toEqual(sample());
    expect(exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("stamps exportedAt from the supplied clock", () => {
    const json = serializeBackup(sample(), new Date("2026-11-01T02:00:00.000Z"));
    expect(parseBackup(json).exportedAt).toBe("2026-11-01T02:00:00.000Z");
  });

  it("accepts an empty database", () => {
    const empty = { categories: [], tasks: [], taskTags: [], notes: [], noteTaskTags: [], logs: [] };
    expect(parseBackup(serializeBackup(empty)).tasks).toEqual([]);
  });
});

describe("parseBackup rejects bad input", () => {
  it("rejects text that is not JSON", () => {
    expect(() => parseBackup("not json {")).toThrow(/valid JSON/i);
  });

  it("rejects JSON that is not an object", () => {
    expect(() => parseBackup("[1,2]")).toThrow(/object/i);
  });

  it("rejects a file from another app", () => {
    expect(() => parseBackup(tampered((o) => { o.app = "other"; }))).toThrow(/app/i);
  });

  it("rejects a newer backup version", () => {
    expect(() => parseBackup(tampered((o) => { o.version = 2; }))).toThrow(/version/i);
  });

  it("rejects a missing tasks array", () => {
    expect(() => parseBackup(tampered((o) => { delete o.tasks; }))).toThrow(/tasks/);
  });

  it("rejects a task with a non-numeric ID", () => {
    expect(() => parseBackup(tampered((o) => { o.tasks[0].ID = "7"; }))).toThrow(/tasks/);
  });

  it("rejects a task with a non-string title", () => {
    expect(() => parseBackup(tampered((o) => { o.tasks[0].Title = 5; }))).toThrow(/tasks/);
  });

  it("rejects duplicate IDs", () => {
    expect(() => parseBackup(tampered((o) => { o.categories[1].ID = 1; }))).toThrow(/categories/);
  });

  it("rejects an unknown task Status", () => {
    expect(() => parseBackup(tampered((o) => { o.tasks[0].Status = "done"; }))).toThrow(/Status/);
  });

  it("reads an older backup that has no Reminder_Date as null", () => {
    const parsed = parseBackup(tampered((o) => { for (const t of o.tasks) delete t.Reminder_Date; }));
    expect(parsed.tasks.every((t) => t.Reminder_Date === null)).toBe(true);
  });

  it("keeps a valid Reminder_Date", () => {
    const parsed = parseBackup(tampered((o) => { o.tasks[0].Reminder_Date = "2026-11-05"; }));
    expect(parsed.tasks[0].Reminder_Date).toBe("2026-11-05");
  });

  it("reads an older backup as reminded of the days before it was made, and not of later ones", () => {
    const day = (exportedAt: string) => parseBackup(tampered((o) => { o.exportedAt = exportedAt; for (const t of o.tasks) delete t.Reminded_Date; })).tasks.map((t) => t.Reminded_Date);
    expect(day("2026-11-05T12:00:00.000Z")).toEqual(["2026-11-04", null]);
    expect(day("2026-11-04T12:00:00.000Z")).toEqual([null, null]);
  });

  it("rejects a Reminder_Date that is not YYYY-MM-DD", () => {
    expect(() => parseBackup(tampered((o) => { o.tasks[0].Reminder_Date = "next week"; }))).toThrow(/Reminder_Date/);
  });

  it("reads a v0.3 backup, which has no repeat fields, as not repeating", () => {
    const parsed = parseBackup(tampered((o) => { for (const t of o.tasks) { delete t.Repeat; delete t.Repeat_From; } }));
    expect(parsed.tasks.map((t) => [t.Repeat, t.Repeat_From])).toEqual([[null, null], [null, null]]);
  });

  it("reads a backup from before the archive as notes that are not archived", () => {
    expect(parseBackup(tampered((o) => { delete o.notes[0].Archived; })).notes[0].Archived).toBe(0);
  });

  it("rejects an Archived that is neither 0 nor 1", () => {
    expect(() => parseBackup(tampered((o) => { o.notes[0].Archived = 7; }))).toThrow(/notes\[0\]\.Archived/);
    expect(() => parseBackup(tampered((o) => { o.notes[0].Archived = "yes"; }))).toThrow(/Archived/);
  });

  it("rejects an unknown Repeat", () => {
    expect(() => parseBackup(tampered((o) => { o.tasks[0].Repeat = "hourly"; }))).toThrow(/tasks\[0\].Repeat/);
    expect(() => parseBackup(tampered((o) => { o.tasks[0].Repeat_From = "7"; }))).toThrow(/tasks\[0\].Repeat_From/);
  });

  it.each([[8], [9], [12]])("drops a Repeat_From that is no earlier task (%i)", (from) => {
    const parsed = parseBackup(tampered((o) => { o.tasks[1].Repeat_From = from; }));
    expect(parsed.tasks[1].Repeat_From).toBeNull();
  });

  it("rejects a deadline that is not YYYY-MM-DD", () => {
    expect(() => parseBackup(tampered((o) => { o.tasks[0].Deadline_Date = "2026-1-5"; }))).toThrow(/Deadline_Date/);
  });

  it("rejects a completion date that is not YYYY-MM-DD", () => {
    expect(() => parseBackup(tampered((o) => { o.tasks[1].Completion_Date = "yesterday"; }))).toThrow(/Completion_Date/);
  });

  it("rejects duplicate category names (DB column is UNIQUE)", () => {
    expect(() => parseBackup(tampered((o) => { o.categories[1].Name = "Work"; }))).toThrow(/categories.*Name/);
  });

  it("rejects a duplicated taskTags pair (DB primary key)", () => {
    expect(() => parseBackup(tampered((o) => { o.taskTags.push({ ...o.taskTags[0] }); }))).toThrow(/taskTags.*duplicate/);
  });

  it("rejects a duplicated noteTaskTags pair (DB primary key)", () => {
    expect(() => parseBackup(tampered((o) => { o.noteTaskTags.push({ ...o.noteTaskTags[0] }); }))).toThrow(/noteTaskTags.*duplicate/);
  });

  it("rejects a task whose Category_ID does not exist", () => {
    expect(() => parseBackup(tampered((o) => { o.tasks[0].Category_ID = 99; }))).toThrow(/Category_ID/);
  });

  it("rejects a taskTags row pointing to a missing task", () => {
    expect(() => parseBackup(tampered((o) => { o.taskTags[0].Task_ID = 99; }))).toThrow(/taskTags/);
  });

  it("rejects a taskTags row pointing to a missing tag", () => {
    expect(() => parseBackup(tampered((o) => { o.taskTags[0].Tag_ID = 99; }))).toThrow(/taskTags/);
  });

  it("rejects a noteTaskTags row pointing to a missing note", () => {
    expect(() => parseBackup(tampered((o) => { o.noteTaskTags[0].Note_ID = 99; }))).toThrow(/noteTaskTags/);
  });

  it("rejects a noteTaskTags row pointing to a missing task", () => {
    expect(() => parseBackup(tampered((o) => { o.noteTaskTags[0].Task_ID = 99; }))).toThrow(/noteTaskTags/);
  });
});

describe("backup file names", () => {
  const d = new Date(2026, 10, 1, 9, 5, 7); // local 2026-11-01 09:05:07
  it("names a manual export by local date", () => {
    expect(backupFileName(d)).toBe("vellum-backup-2026-11-01.json");
  });
  it("names the automatic pre-import export by local date and time", () => {
    expect(preImportFileName(d)).toBe("vellum-pre-import-20261101-090507.json");
  });
});

describe("backupsToDelete (keep only the newest safety copies)", () => {
  const names = (n: number) =>
    Array.from({ length: n }, (_, i) => `vellum-pre-import-20261101-0900${String(i).padStart(2, "0")}.json`);

  it("deletes nothing while within the limit", () => {
    expect(backupsToDelete(names(5), 5)).toEqual([]);
    expect(backupsToDelete(names(2), 5)).toEqual([]);
  });

  it("deletes the oldest beyond the limit", () => {
    const all = names(8);
    expect(backupsToDelete(all, 5).sort()).toEqual(all.slice(0, 3));
  });

  it("is order-independent", () => {
    const all = names(7);
    expect(backupsToDelete([...all].reverse(), 5).sort()).toEqual(all.slice(0, 2));
  });

  it("never touches files that are not safety copies", () => {
    const mine = ["notes.txt", "vellum-backup-2026-11-01.json", "vellum-pre-import-oops.json"];
    expect(backupsToDelete([...mine, ...names(7)], 5).sort()).toEqual(names(7).slice(0, 2));
  });

  it("counts every kind of copy by itself", () => {
    const daily = ["vellum-daily-20261224-080000.json", "vellum-daily-20261225-080000.json", "vellum-daily-20261226-080000.json"];
    const mine = ["vellum-daily-notes.json", "vellum-daily-20261201-080000.json.bak", "vellum-before-reset-20261201-080000.json"];
    expect(backupsToDelete([...names(7), ...mine, ...daily], 2, "daily")).toEqual([daily[0]]);
  });

  it("keeps at least one even if asked for zero or less", () => {
    expect(backupsToDelete(names(3), 0)).toEqual(names(3).slice(0, 2));
  });
});

it("tells when the last copy of a kind was made, by its name", () => {
  const names = ["vellum-daily-20261226-090507.json", "vellum-daily-20261224-235959.json", "vellum-before-reset-20270101-000000.json", "vellum-daily-notes.json"];
  expect(copyFileName("daily", new Date(2026, 11, 26, 9, 5, 7))).toBe(names[0]);
  expect(lastCopy(names, "daily")).toEqual({ name: names[0], day: "2026-12-26", time: "09:05" });
  expect(lastCopy(names.slice(2), "daily")).toBeUndefined();
});

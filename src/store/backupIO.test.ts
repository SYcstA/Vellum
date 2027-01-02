import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { afterNextRead, all, breakFile, exec, failWhen, freshSqlite } from "./testSqlite";

/** The app data folder. */
const files = vi.hoisted(() => new Map<string, string>());
const disk = vi.hoisted(() => ({ full: false, shown: [] as string[] }));
vi.mock("@tauri-apps/plugin-sql", async () => (await import("./testSqlite")).pluginSql);
/** A USB drive, and the commands of src-tauri/src/second_copy.rs. */
const usb = vi.hoisted(() => ({ there: true, files: new Map<string, string>(), saved: 0 }));
vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCore } = await import("./testSqlite");
  return { ...tauriCore, invoke: async (cmd: string, args: any) => {
    if (!/second_cop/.test(cmd)) return tauriCore.invoke(cmd, args);
    if (!usb.there) throw "missing";
    if (args.folder === "E:/full") { if (cmd === "save_second_copy") throw "disk full"; return []; }
    if (cmd === "save_second_copy") { usb.files.set(args.name, args.text); usb.saved++; }
    return [...usb.files.keys()];
  } };
});
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: async () => null, save: async () => null }));
vi.mock("@tauri-apps/api/path", () => ({ appDataDir: async () => "C:/data", join: async (...parts: string[]) => parts.join("/") }));
vi.mock("@tauri-apps/plugin-fs", () => ({
  BaseDirectory: { AppData: 14 },
  mkdir: async () => {},
  readDir: async (dir: string) => [...files.keys()].filter((f) => f.startsWith(`${dir}/`)).map((f) => ({ name: f.slice(dir.length + 1) })),
  remove: async (path: string) => { files.delete(path); },
  readTextFile: async (path: string) => { if (!files.has(path)) throw "not found"; return files.get(path)!; },
  writeTextFile: async (path: string, text: string) => { files.set(path, disk.full ? text.slice(0, 9) : text); if (disk.full) throw "disk full"; },
  rename: async (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from); },
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: async (path: string) => { disk.shown.push(path); } }));

import { parseBackup, serializeBackup } from "./backup";
import { chooseCopyFolder, copyToPutBack, dailyCopy, importBackup, lastDailyCopy, lastSecondCopy, putBackCopy, resetEverything, showBackups } from "./backupIO";
import { dumpTables, initSchema } from "./db";
import { useAppStore } from "./useAppStore";
import { saveDraft, saveTyped, unsaved } from "../utils/draft";

const s = () => useAppStore.getState();
const empty = { categories: [], tasks: [], taskTags: [], notes: [], noteTaskTags: [], logs: [] };
const read = (path: string) => parseBackup(files.get(path.replace("C:/data/", ""))!);
const named = (kind: string) => [...files.keys()].filter((f) => f.includes(`/vellum-${kind}`)).sort();

beforeEach(async () => {
  files.clear();
  disk.full = false;
  freshSqlite();
  await initSchema();
  await s().loadData();
  await s().addTask("Report", ["Work"]);
  await s().addNote("Ideas", "old text");
});

describe("an import", () => {
  const other = () => parseBackup(serializeBackup({ ...empty, notes: [{ ID: 1, Title: "Other", Content: "x", Position: 1, Archived: 0 }] }));

  it("that fails leaves the data and the lists as they were", async () => {
    const before = await dumpTables();
    failWhen(/INSERT INTO Notes/);
    await expect(importBackup(other())).rejects.toThrow("disk full");
    expect(await dumpTables()).toEqual(before);
    expect([s().tasks.map((t) => t.text), s().notes.map((n) => n.title)]).toEqual([["Report"], ["Ideas"]]);
  });

  it("whose data cannot be read afterwards does not leave the old lists, whose IDs are other rows now", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    failWhen(/SELECT Tasks\.ID/);
    expect(await importBackup(other())).toMatch(/^C:\/data\/backups/);
    expect(s()).toMatchObject({ loaded: false, loadFailed: true });
    failWhen(null);
    err.mockRestore();
  });

  it("puts a text that could not be saved into the safety copy only: its note is another one now", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    failWhen(/SET .*Content/);
    await s().saveNoteContent(1, "typed");
    const path = await importBackup(other());
    expect(read(path).notes[0]).toMatchObject({ Title: "Ideas", Content: "typed" });
    failWhen(null);
    await saveTyped();
    expect((await dumpTables()).notes[0].Content).toBe("x");
    expect(s().notes[0].text).toBe("x");
    err.mockRestore();
  });

  it("leaves nothing of the old data to undo", async () => {
    await s().deleteTaskById("t1");
    expect(s().deleted.todo).toHaveLength(1);
    await importBackup(other());
    expect(s().deleted).toEqual({});
  });

  it("puts what was still being typed into the safety copy", async () => {
    const save = () => s().saveNoteContent(1, "new text");
    unsaved.add(save);
    const path = await importBackup(other());
    unsaved.delete(save);
    expect(read(path).notes[0].Content).toBe("new text");
    expect(s().notes.map((n) => n.title)).toEqual(["Other"]);
  });
});

describe("the copy of every day", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-26T09:05:07")); });
  afterEach(() => { vi.useRealTimers(); });

  it("is made once a day, with everything in it", async () => {
    expect(await lastDailyCopy()).toBeNull();
    await dailyCopy();
    vi.setSystemTime(new Date("2026-12-26T23:59:59"));
    await dailyCopy();
    expect(named("daily")).toEqual([expect.stringMatching(/\/vellum-daily-20261226-090507\.json$/)]);
    expect(read(named("daily")[0]).tasks[0].Title).toBe("Report");
    expect(await lastDailyCopy()).toBe("2026-12-26 09:05");
    vi.setSystemTime(new Date("2026-12-27T00:00:00"));
    await dailyCopy();
    expect(named("daily")).toHaveLength(2);
  });

  it("is told to who shows when the last one was made, once it is there", async () => {
    const before = s().copiesMade, seen: (string | null)[] = [];
    const off = useAppStore.subscribe((now, was) => { if (now.copiesMade !== was.copiesMade) void lastDailyCopy().then((last) => seen.push(last)); });
    await dailyCopy();
    await dailyCopy();
    expect(s().copiesMade).toBe(before + 1);
    vi.setSystemTime(new Date("2026-12-27T00:30:00"));
    await dailyCopy();
    await vi.waitFor(() => expect(seen).toEqual(["2026-12-26 09:05", "2026-12-27 00:30"]));
    off();
  });

  it("keeps the newest 7, and leaves every other file alone", async () => {
    await dailyCopy();
    const dir = named("daily")[0].replace(/vellum-daily.*/, "");
    for (const other of ["vellum-daily-mine.json", "vellum-pre-import-20200101-000000.json", "photo.png"]) files.set(dir + other, "");
    for (let day = 1; day <= 9; day++) { vi.setSystemTime(new Date(2027, 0, day, 8)); await dailyCopy(); }
    expect(named("daily-2").map((f) => f.slice(-20, -12))).toEqual(["20270103", "20270104", "20270105", "20270106", "20270107", "20270108", "20270109"]);
    expect(files.size).toBe(10);
  });

  it("is not made of nothing, so that the full ones stay", async () => {
    await s().resetAllData();
    await dailyCopy();
    expect(files.size).toBe(0);
  });

  it("does not count when it stopped halfway", async () => {
    disk.full = true;
    await expect(dailyCopy()).rejects.toBe("disk full");
    expect(await lastDailyCopy()).toBeNull();
    disk.full = false;
    await dailyCopy();
    expect(read(named("daily")[0]).tasks).toHaveLength(1);
    expect(files.size).toBe(1);
  });

  it("is shown in its folder, or the folder alone while there is none", async () => {
    disk.shown = [];
    await showBackups();
    await dailyCopy();
    await showBackups();
    expect(disk.shown).toEqual([expect.stringMatching(/^C:\/data\/backups[^.]*$/), `C:/data/${named("daily")[0]}`]);
  });
});

describe("the second folder for the daily copy", () => {
  const USB = "E:/Vellum";
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T09:05:07") });
    usb.there = true; usb.files.clear(); usb.saved = 0;
    useAppStore.setState({ copyFolder: null, secondCopyFailed: undefined });
  });
  afterEach(() => { vi.useRealTimers(); useAppStore.setState({ copyFolder: null }); });

  it("gets nothing until it is chosen, then today's copy at once, and one a day", async () => {
    await dailyCopy();
    expect([usb.saved, await lastSecondCopy()]).toEqual([0, null]);
    await chooseCopyFolder(USB);
    expect(s().copyFolder).toBe(USB);
    expect([...usb.files]).toEqual([["vellum-daily-20261226-090507.json", files.get(named("daily")[0])]]);
    expect(await lastSecondCopy()).toEqual({ day: "2026-12-26", time: "09:05" });
    await dailyCopy();
    expect(usb.saved).toBe(1);
    vi.setSystemTime(new Date("2026-12-27T08:00:00"));
    await dailyCopy();
    expect(usb.files.size).toBe(2);
    await chooseCopyFolder(null);
    vi.setSystemTime(new Date("2026-12-28T08:00:00"));
    await dailyCopy();
    expect([usb.saved, s().copyFolder]).toEqual([2, null]);
  });

  it("that is not there does not stop the normal copy, and gets it when it is back", async () => {
    usb.there = false;
    useAppStore.setState({ copyFolder: USB });
    await dailyCopy();
    expect(named("daily")).toHaveLength(1);
    expect(s().copyFailed).toBeUndefined();
    expect(s().secondCopyFailed).toEqual({ missing: true, text: "missing" });
    expect(await lastSecondCopy()).toBeNull();
    usb.there = true;
    await dailyCopy(); // an hour later
    expect(usb.saved).toBe(1);
    expect(s().secondCopyFailed).toBeUndefined();
  });

  it("that is full is told, and does not stop the normal copy either", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await chooseCopyFolder("E:/full");
    expect(named("daily")).toHaveLength(1);
    expect(s().secondCopyFailed).toEqual({ missing: false, text: "disk full" });
    error.mockRestore();
  });

  it("is not the one where the copies are already", async () => {
    await expect(chooseCopyFolder("c:\\DATA\\backups\\dev\\")).rejects.toThrow("already");
    expect(s().copyFolder).toBeNull();
  });
});

describe("a damaged file", () => {
  const DAMAGED = "(code: 26) file is not a database";
  let logged: { mockRestore(): void };
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T09:05:07") });
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await dailyCopy();
    await s().addTask("After the copy", ["Work"]);
    vi.setSystemTime(new Date("2026-12-27T08:00:00"));
  });
  afterEach(() => { logged.mockRestore(); failWhen(null); vi.useRealTimers(); });
  const broken = async (error = DAMAGED) => { breakFile(error); useAppStore.setState({ loaded: false, tasks: [], notes: [] }); await s().openData(); };

  it.each([["(code: 11) database disk image is malformed", "damaged"], [DAMAGED, "damaged"], ["(code: 779) database disk image is malformed", "damaged"],
    ["(code: 5) database is locked", "other"], ["(code: 13) database or disk is full", "other"], ["(code: 14) unable to open database file", "other"]])("is told apart: %s is %s", async (error, why) => {
    await broken(error);
    expect(s().loadError).toEqual({ why, text: error });
  });

  it("is replaced by the newest daily copy, and the lists are back", async () => {
    await broken();
    expect(await copyToPutBack()).toMatchObject({ day: "2026-12-26", time: "09:05" });
    const { dataEpoch } = s();
    await putBackCopy();
    expect(s()).toMatchObject({ loaded: true, loadFailed: false, loadError: null, dataEpoch: dataEpoch + 1 });
    expect([s().tasks.map((t) => t.text), s().notes.map((n) => n.title)]).toEqual([["Report"], ["Ideas"]]);
    expect(all("SELECT Title FROM Tasks")).toEqual([{ Title: "Report" }]);
    expect(await s().addTask("New", ["Work"])).toBe(true);
  });

  it("keeps the text of a note that could not be saved any more", async () => {
    breakFile(DAMAGED);
    await s().saveNoteContent(1, "typed");
    await broken();
    await putBackCopy();
    await saveTyped();
    expect(all("SELECT Content FROM Notes")).toEqual([{ Content: "typed" }]);
  });

  it("is replaced by an older copy if the newest cannot be read", async () => {
    files.set("backups/dev/vellum-daily-20261227-070000.json", "{ half");
    await broken();
    expect(await copyToPutBack()).toMatchObject({ day: "2026-12-26" });
    await putBackCopy();
    expect(s().tasks.map((t) => t.text)).toEqual(["Report"]);
  });

  it("stays where it is when the copy cannot be stored, and trying again works", async () => {
    await broken();
    failWhen(/INSERT INTO Notes/);
    await expect(putBackCopy()).rejects.toThrow("disk full");
    expect(s()).toMatchObject({ loaded: false, loadFailed: true, loadError: { why: "damaged" } });
    failWhen(null);
    await putBackCopy();
    expect(s().notes.map((n) => n.title)).toEqual(["Ideas"]);
  });

  it("has nothing to put back without a copy", async () => {
    files.clear();
    await broken();
    expect(await copyToPutBack()).toBeNull();
    await expect(putBackCopy()).rejects.toThrow("no copy that");
  });

  it("is not what a whole or a locked database is taken for", async () => {
    await expect(putBackCopy()).rejects.toThrow("not damaged");
    await broken("(code: 5) database is locked");
    await expect(putBackCopy()).rejects.toThrow("not damaged");
    await expect(importBackup(parseBackup(serializeBackup(empty)))).rejects.toBeDefined();
  });

  it("does not stop Import…, which says where the damaged file is", async () => {
    await broken();
    expect(await importBackup(parseBackup(serializeBackup({ ...empty, notes: [{ ID: 1, Title: "Other", Content: "x", Position: 1, Archived: 0 }] })))).toBe("C:/data/productivity-damaged-2026-12-27.db");
    expect(s().notes.map((n) => n.title)).toEqual(["Other"]);
  });

  it("does not stop a factory reset without a copy", async () => {
    await broken();
    expect(await resetEverything()).toBe(false);
    expect(s().loadFailed).toBe(true);
    expect(await resetEverything(true)).toBe(true);
    expect(s()).toMatchObject({ loaded: true, loadFailed: false, tasks: [] });
    expect(await s().addTask("New", ["Work"])).toBe(true);
  });
});

describe("a factory reset", () => {
  it("saves a copy first", async () => {
    expect(await resetEverything()).toBe(true);
    expect(read(named("before-reset")[0]).tasks[0].Title).toBe("Report");
    expect([(await dumpTables()).tasks, s().tasks]).toEqual([[], []]);
  });

  it("deletes nothing if there can be no copy, unless the user wants that", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    disk.full = true;
    expect(await resetEverything()).toBe(false);
    expect([(await dumpTables()).tasks.length, s().tasks.length]).toEqual([1, 1]);
    expect(await resetEverything(true)).toBe(true);
    expect([(await dumpTables()).tasks, s().tasks]).toEqual([[], []]);
    vi.restoreAllMocks();
  });
});

describe("the copies, when the clock moves", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
  afterEach(() => { vi.useRealTimers(); });
  const days = () => named("daily-2").map((f) => f.slice(-20, -12));

  it("are one a day after it went back a day", async () => {
    for (let day = 20; day <= 26; day++) { vi.setSystemTime(new Date(2026, 11, day, 8)); await dailyCopy(); }
    for (let hour = 9; hour < 17; hour++) { vi.setSystemTime(new Date(2026, 11, 25, hour)); await dailyCopy(); }
    expect(days()).toEqual(["20261220", "20261221", "20261222", "20261223", "20261224", "20261225", "20261226"]);
  });

  it("of days that have yet to come go first, and are not called the last one", async () => {
    for (let day = 1; day <= 7; day++) { vi.setSystemTime(new Date(2027, 11, day, 8)); await dailyCopy(); }
    vi.setSystemTime(new Date(2026, 11, 26, 9, 5));
    await dailyCopy();
    vi.setSystemTime(new Date(2026, 11, 26, 10, 5));
    await dailyCopy();
    expect(days()).toEqual(["20261226", "20271202", "20271203", "20271204", "20271205", "20271206", "20271207"]);
    expect(await lastDailyCopy()).toBe("2026-12-26 09:05");
  });
});

it("a copy is one moment of the database, also when a task is added while it is made", async () => {
  afterNextRead(() => exec("INSERT INTO Tasks (ID, Category_ID, Title, Status) VALUES (2, 1, 'Later', 'pending'); INSERT INTO Task_Tags VALUES (2, 1)"));
  const copy = parseBackup(serializeBackup(await dumpTables()));
  expect(copy.tasks.map((t) => t.Title)).toEqual(["Report"]);
  expect((await dumpTables()).tasks).toHaveLength(2);
});

it("a factory reset saves the new note that was still being typed, with the rest", async () => {
  saveDraft({ title: "Draft", content: "<p>not added yet</p>" });
  await resetEverything();
  expect(read(named("before-reset")[0]).notes.map((n) => [n.ID, n.Title, n.Content])).toEqual([[1, "Ideas", "old text"], [2, "Draft", "<p>not added yet</p>"]]);
});

it("an import takes away what To-Do could not save before it", async () => {
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  failWhen(/INSERT INTO Tasks/);
  await s().addTask("Lost", ["Work"]);
  failWhen(null);
  expect(s().saveFailed.todo).toBeTruthy();
  await importBackup(parseBackup(serializeBackup(empty)));
  expect(s().saveFailed).toEqual({});
});

it("a daily copy that fails is told until one succeeds", async () => {
  disk.full = true;
  await expect(dailyCopy()).rejects.toBe("disk full");
  expect(s().copyFailed).toBe("disk full");
  disk.full = false;
  await dailyCopy();
  expect(s().copyFailed).toBeUndefined();
});

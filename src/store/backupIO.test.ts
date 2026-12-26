import { beforeEach, describe, expect, it, vi } from "vitest";
import { failWhen, freshSqlite } from "./testSqlite";

/** The app data folder. */
const files = vi.hoisted(() => new Map<string, string>());
vi.mock("@tauri-apps/plugin-sql", async () => (await import("./testSqlite")).pluginSql);
vi.mock("@tauri-apps/api/core", async () => (await import("./testSqlite")).tauriCore);
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: async () => null, save: async () => null }));
vi.mock("@tauri-apps/api/path", () => ({ appDataDir: async () => "C:/data", join: async (...parts: string[]) => parts.join("/") }));
vi.mock("@tauri-apps/plugin-fs", () => ({
  BaseDirectory: { AppData: 14 },
  mkdir: async () => {},
  readDir: async (dir: string) => [...files.keys()].filter((f) => f.startsWith(`${dir}/`)).map((f) => ({ name: f.slice(dir.length + 1) })),
  remove: async (path: string) => { files.delete(path); },
  writeTextFile: async (path: string, text: string) => { files.set(path, text); },
}));

import { parseBackup, serializeBackup } from "./backup";
import { importBackup } from "./backupIO";
import { dumpTables, initSchema } from "./db";
import { useAppStore } from "./useAppStore";
import { saveTyped, unsaved } from "../utils/draft";

const s = () => useAppStore.getState();
const empty = { categories: [], tasks: [], taskTags: [], notes: [], noteTaskTags: [], logs: [] };
const read = (path: string) => parseBackup(files.get(path.replace("C:/data/", ""))!);

beforeEach(async () => {
  files.clear();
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

  it("leaves out a text that could not be saved before: its note is another one now", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    failWhen(/SET .*Content/);
    await s().saveNoteContent(1, "typed");
    await importBackup(other());
    failWhen(null);
    await saveTyped();
    expect((await dumpTables()).notes[0].Content).toBe("x");
    expect(s().notes[0].text).toBe("x");
    err.mockRestore();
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

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { all, failWhen, freshSqlite, holdWhen } from "./testSqlite";
import { dumpTables, fetchAllTags, fetchNotes, fetchNoteTaskLinks, fetchTasks, initSchema } from "./db";
import { useAppStore } from "./useAppStore";
import { saveTyped } from "../utils/draft";

vi.mock("@tauri-apps/plugin-sql", async () => (await import("./testSqlite")).pluginSql);
vi.mock("@tauri-apps/api/core", async () => (await import("./testSqlite")).tauriCore);

const s = () => useAppStore.getState();
const note = () => all("SELECT Title, Content FROM Notes WHERE ID = 1")[0];
/** The disk is full: nothing can be written. */
const FULL = /INSERT|UPDATE|DELETE/;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  localStorage.clear();
  freshSqlite();
  await initSchema();
  await s().resetAllData();
  await s().addTask("Report", ["Work"], "2026-12-30");
  await s().addTask("Second", ["Work"]);
  await s().addNote("Ideas", "old");
  await s().addNote("Other", "x");
  await s().linkNote("n1", "t1");
});
afterEach(() => { failWhen(null); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("a save that fails", () => {
  it.each<["todo" | "notes", string, () => Promise<unknown>]>([
    ["todo", "a new task", () => s().addTask("New", ["Home"])],
    ["todo", "a task's name", () => s().editTaskTitle(1, "Renamed")],
    ["todo", "a task's details", () => s().editTaskFully(1, "Renamed", ["Home"])],
    ["todo", "a tick", () => s().toggleTask(1, false)],
    ["todo", "a deleted task", () => s().deleteTaskById("t1")],
    ["todo", "a new order of the tasks", () => s().reorderTasks(["t2", "t1"])],
    ["todo", "a deleted tag", () => s().deleteCategoryAction("Work").catch(() => {})],
    ["todo", "a link made in To-Do", () => s().linkNote("n2", "t1", "todo")],
    ["todo", "a link removed in To-Do", () => s().unlinkNote("n1", "t1", "todo")],
    ["notes", "a link made in Notes", () => s().linkNote("n2", "t1")],
    ["notes", "a link removed in Notes", () => s().unlinkNote("n1", "t1")],
    ["notes", "a link to a tag", () => s().linkNoteToTagName("n2", "Work")],
    ["notes", "a removed link to a tag", () => s().unlinkNoteFromTagName("n1", "Work")],
    ["notes", "a new note", () => s().addNote("New", "y")],
    ["notes", "a deleted note", () => s().deleteNoteById("n1")],
    ["notes", "an archived note", () => s().setNoteArchived("n1", true)],
    ["notes", "a new order of the notes", () => s().reorderNotes(["n2", "n1"])],
  ])("is told in %s: %s; the lists show what is stored, and the next success clears it", async (where, _what, act) => {
    const lists = () => ({ tasks: s().tasks.map((t) => [t.id, t.text, t.tags, t.completed]).sort(), notes: s().notes.map((n) => [n.id, n.title, n.archived ?? false]).sort(), links: s().noteTaskLinks });
    const before = lists();
    expect(s().saveFailed).toEqual({});
    failWhen(FULL);
    await act();
    expect(s().saveFailed).toEqual({ [where]: "Could not save." });
    expect(lists()).toEqual(before);
    failWhen(null);
    await act();
    expect(s().saveFailed).toEqual({ [where]: undefined });
  });

  it("leaves a tick off also when the list cannot be read again", async () => {
    failWhen(/INSERT|UPDATE|SELECT/);
    await s().toggleTask(1, false);
    expect(s().tasks.find((t) => t.id === "t1")).toMatchObject({ completed: false, completionDate: undefined });
  });

  it("never leaves half a task: no task without its tags, no edit that lost them", async () => {
    const before = await dumpTables();
    failWhen(/INTO Task_Tags/);
    expect(await s().addTask("New", ["Home"])).toBe(false);
    expect(await s().editTaskFully(1, "Renamed", ["Home"])).toBe(false);
    failWhen(null);
    expect(await dumpTables()).toEqual(before);
  });

  it("is not one of the log only", async () => {
    failWhen(/INTO Logs/);
    expect(await s().addTask("New", ["Home"])).toBe(true);
    expect(await s().editTaskTitle(1, "Renamed")).toBe(true);
    await s().deleteTaskById("t2");
    expect(all("SELECT Title FROM Tasks").map((t) => t.Title)).toEqual(["Renamed", "New"]);
    expect(s().tasks.map((t) => t.text)).toEqual(["Renamed", "New"]);
    expect(s().saveFailed.todo).toBeUndefined();
  });
});

describe("a save that fails while something else is saved", () => {
  const screen = (now: Pick<ReturnType<typeof s>, "tasks" | "notes" | "noteTaskLinks" | "tags">) => ({
    tasks: now.tasks.map((t) => [t.id, t.text, [...t.tags].sort(), t.deadlineDate]), notes: now.notes.map((n) => [n.id, n.title]),
    links: now.noteTaskLinks.map((l) => l.noteId + l.taskId).sort(), tags: now.tags,
  });
  const stored = async () => screen({ tasks: await fetchTasks(), notes: await fetchNotes(), noteTaskLinks: await fetchNoteTaskLinks(), tags: await fetchAllTags() });
  const everything = async () => { await s().addTask("Meanwhile", ["Urgent"]); await s().addNote("Meanwhile", ""); await s().linkNote("n2", "t3"); };

  it.each<[string, RegExp, () => Promise<unknown>, (() => Promise<unknown>)?]>([
    ["a new task", /INSERT INTO Tasks/, () => s().addTask("New", ["Home"]), () => s().addCategoryAction("Urgent")],
    ["a task's name", /SET Title/, () => s().editTaskTitle(1, "Renamed")],
    ["a task's details", /SET Title/, () => s().editTaskFully(1, "Renamed", ["Home"], "2027-01-01")],
    ["a deleted tag", /DELETE FROM Categories/, () => s().deleteCategoryAction("Office").catch(() => {})],
    ["a new order of the tasks", /SET Position/, () => s().reorderTasks(["t2", "t1"])],
    ["a new order of the notes", /SET Position/, () => s().reorderNotes(["n2", "n1"])],
    ["a removed link", /DELETE FROM Note_Task_Tags/, () => s().unlinkNote("n1", "t1")],
    ["a removed link to a tag", /DELETE FROM Note_Task_Tags/, () => s().unlinkNoteFromTagName("n1", "Work")],
  ])("takes back only its own change: %s", async (_what, sql, act, meanwhile = everything) => {
    await s().editTaskFully(1, "Report", ["Work", "Office"], "2026-12-30");
    await s().editTaskFully(2, "Second", ["Office"]);
    let free = () => {};
    holdWhen(sql, new Promise((done) => { free = done; }));
    const done = act();
    await vi.advanceTimersByTimeAsync(1);
    await meanwhile();
    failWhen(sql);
    free();
    await done;
    failWhen(null);
    expect(Object.values(s().saveFailed)).toContain("Could not save.");
    expect(screen(s())).toEqual(await stored());
    expect(s().tags).toContain("Urgent");
  });

  it("leaves a task that was changed once more as it is by then", async () => {
    let free = () => {};
    holdWhen(/SET Title/, new Promise((done) => { free = done; }));
    const done = s().editTaskTitle(1, "Renamed");
    await vi.advanceTimersByTimeAsync(1);
    holdWhen(/nothing/, Promise.resolve());
    await s().editTaskTitle(1, "Renamed again");
    failWhen(/SET Title/);
    free();
    await done;
    expect(s().tasks[0].text).toBe("Renamed again");
  });

  it("of several drags shows the order that was stored last", async () => {
    await s().addTask("Third", ["Work"]);
    const ids = () => s().tasks.map((t) => t.id);
    const drags = async (...fail: boolean[]) => {
      const free: (() => void)[] = [];
      const orders = [["t2", "t1", "t3"], ["t3", "t2", "t1"], ["t1", "t3", "t2"]];
      holdWhen(/SET Position/, new Promise((done) => { free.push(done); }));
      const all = orders.map((o) => s().reorderTasks(o));
      await vi.advanceTimersByTimeAsync(1);
      for (const [i, broken] of fail.entries()) {
        const release = free[i];
        if (i < 2) holdWhen(/SET Position/, new Promise((done) => { free.push(done); }));
        failWhen(broken ? /SET Position/ : null);
        release();
        await all[i];
        await vi.advanceTimersByTimeAsync(1);
      }
      failWhen(null);
      expect(ids()).toEqual((await fetchTasks()).map((t) => t.id));
    };
    await drags(true, false, false);
    expect(ids()).toEqual(["t1", "t3", "t2"]);
    await s().reorderTasks(["t1", "t2", "t3"]);
    await drags(false, true, true);
    expect(ids()).toEqual(["t2", "t1", "t3"]);
    await s().reorderTasks(["t1", "t2", "t3"]);
    await drags(true, true, true);
    expect(ids()).toEqual(["t1", "t2", "t3"]);
  });
});

describe("the text and title of a note that cannot be saved", () => {
  const KEEPS = "Could not save. Vellum keeps your text and tries again.";
  beforeEach(async () => {
    failWhen(FULL);
    await s().saveNoteContent(1, "typed");
    await s().editNoteTitle(1, "Better");
  });

  it("stay in the window and are saved as soon as it works again", async () => {
    expect(s().notes[0]).toMatchObject({ title: "Better", text: "typed" });
    expect(s().saveFailed.notes).toBe(KEEPS);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s().saveFailed.notes).toBe(KEEPS);
    failWhen(null);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(note()).toEqual({ Title: "Better", Content: "typed" });
    expect(s().saveFailed.notes).toBeUndefined();
  });

  it("are saved together with the next text that is", async () => {
    failWhen(null);
    await s().saveNoteContent(1, "typed more");
    expect(note()).toEqual({ Title: "Better", Content: "typed more" });
    expect(s().saveFailed.notes).toBeUndefined();
  });

  it("keep the message while another change in Notes does work", async () => {
    failWhen(/SET Title|SET Content/);
    await s().linkNote("n2", "t1");
    expect(s().saveFailed.notes).toBe(KEEPS);
  });

  it("are not lost when the lists are read again", async () => {
    await s().loadData();
    expect(s().notes[0]).toMatchObject({ title: "Better", text: "typed" });
  });

  it("survive a restart", async () => {
    await saveTyped(); // on Quit
    vi.clearAllTimers();
    vi.resetModules();
    const { useAppStore: next } = await import("./useAppStore");
    failWhen(null);
    await next.getState().openData();
    expect(next.getState().notes[0]).toMatchObject({ title: "Better", text: "typed" });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(note()).toEqual({ Title: "Better", Content: "typed" });
    expect(localStorage.getItem("vellum_unsaved_notes")).toBeNull();
  });

  it("become a note of their own if an older database is put back, without that note", async () => {
    vi.clearAllTimers();
    vi.resetModules();
    const { useAppStore: next } = await import("./useAppStore");
    failWhen(null);
    all("DELETE FROM Notes WHERE ID = 1");
    await next.getState().openData();
    expect(all("SELECT Title, Content FROM Notes")).toEqual([{ Title: "Other", Content: "x" }, { Title: "Better", Content: "typed" }]);
    expect(localStorage.getItem("vellum_unsaved_notes")).toBeNull();
  });

  it("are saved by Quit if that works by then", async () => {
    failWhen(null);
    await saveTyped();
    expect(note()).toEqual({ Title: "Better", Content: "typed" });
  });

  it("go with the note, and with all data", async () => {
    failWhen(null);
    await s().deleteNoteById("n1");
    expect(localStorage.getItem("vellum_unsaved_notes")).toBeNull();
    failWhen(FULL);
    await s().saveNoteContent(2, "typed");
    failWhen(null);
    await s().resetAllData();
    await s().addNote("First", "new");
    await s().addNote("Second", "new");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(all("SELECT Content FROM Notes").map((n) => n.Content)).toEqual(["new", "new"]);
  });
});

it("a task that is stored is not called unsaved when only reading its number fails", async () => {
  failWhen(/^SELECT MAX/);
  expect(await s().addTask("Third", ["Home"])).toBe(true);
  failWhen(null);
  expect(s().saveFailed.todo).toBeUndefined();
  expect(s().tasks.map((t) => [t.id, t.text])).toEqual([["t1", "Report"], ["t2", "Second"], ["t3", "Third"]]);
});

it("typed text is kept while the database is still waiting, and no longer once it is stored", async () => {
  let go = () => {};
  holdWhen(/UPDATE Notes/, new Promise((r) => { go = r; }));
  const saving = s().saveNoteContent(1, "typed");
  await vi.advanceTimersByTimeAsync(0);
  expect(JSON.parse(localStorage.getItem("vellum_unsaved_notes") ?? "[]")).toEqual([[1, { title: "Ideas", text: "typed" }]]);
  go();
  await saving;
  expect(localStorage.getItem("vellum_unsaved_notes")).toBeNull();
  expect(note()).toEqual({ Title: "Ideas", Content: "typed" });
});

it("a note that is still being saved is not called unsaved by another change", async () => {
  let go = () => {};
  holdWhen(/SET Content/, new Promise((r) => { go = r; }));
  const saving = s().saveNoteContent(1, "typed");
  await vi.advanceTimersByTimeAsync(0);
  await s().setNoteArchived("n2", true);
  expect(s().saveFailed.notes).toBeUndefined();
  go();
  await saving;
  expect([s().saveFailed.notes, note(), localStorage.getItem("vellum_unsaved_notes")]).toEqual([undefined, { Title: "Ideas", Content: "typed" }, null]);
});

it("text that failed is still tried again after another change of the same note is saved", async () => {
  failWhen(/SET Content/);
  await s().saveNoteContent(1, "typed");
  await s().editNoteTitle(1, "Plans");
  failWhen(null);
  await vi.advanceTimersByTimeAsync(6000);
  expect([s().saveFailed.notes, note(), localStorage.getItem("vellum_unsaved_notes")]).toEqual([undefined, { Title: "Plans", Content: "typed" }, null]);
});

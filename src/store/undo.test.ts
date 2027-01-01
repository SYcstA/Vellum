import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { all, failWhen, freshSqlite } from "./testSqlite";
import { dumpTables, initSchema } from "./db";
import { useAppStore } from "./useAppStore";

vi.mock("@tauri-apps/plugin-sql", async () => (await import("./testSqlite")).pluginSql);
vi.mock("@tauri-apps/api/core", async () => (await import("./testSqlite")).tauriCore);

const s = () => useAppStore.getState();
/** Everything but the log: the lists on the screen, and the tables. */
const now = async () => {
  const { logs: _, ...tables } = await dumpTables();
  const sorted = [...s().noteTaskLinks].sort((a, b) => (a.noteId + a.taskId).localeCompare(b.noteId + b.taskId));
  return { tasks: s().tasks, notes: s().notes, links: sorted, tags: s().tags, tables };
};
const start = async () => { useAppStore.setState({ tasks: [], notes: [] }); await s().openData(); };

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-24T10:00:00"));
  freshSqlite();
  await initSchema();
  await s().resetAllData();
  await s().addTask("First", ["Work"]);
  await s().addTask("Report", ["Office", "Work"], "2026-12-21", "2026-12-20", "weekly");
  await s().addTask("Last", ["Work"]);
  await s().addNote("Ideas", "<p>a</p>");
  await s().addNote("Template", "<p>b</p>");
  await s().addNote("Other", "<p>c</p>");
  await s().linkNote("n2", "t2");
  await s().linkNote("n1", "t2");
  await s().linkNote("n2", "t3");
  useAppStore.setState({ isLogOpen: true });
  await s().markReminded(["t2"]);
  await s().reorderTasks(["t3", "t2", "t1"]);
  await s().reorderNotes(["n3", "n2", "n1"]);
  await s().setNoteArchived("n2", true);
  await start();
});
afterEach(() => { failWhen(null); vi.useRealTimers(); vi.restoreAllMocks(); });

it.each([
  ["task", "todo", () => s().deleteTaskById("t2"), "TASK_RESTORED"],
  ["note", "notes", () => s().deleteNoteById("n2"), "NOTE_RESTORED"],
] as const)("a deleted %s comes back whole: ID, text, place, tags, links, archive, repeat", async (_what, where, remove, logged) => {
  const before = await now();
  await remove();
  expect(s().deleted[where]).toHaveLength(1);
  expect(await now()).not.toEqual(before);
  await s().undoDelete(where);
  expect(await now()).toEqual(before);
  expect(s().deleted[where]).toBeUndefined();
  expect(s().logs[0].actionType).toBe(logged);
  await start();
  expect(await now()).toEqual(before);
});

it("can be undone for 8 seconds; more deleted meanwhile come back together", async () => {
  const before = await now();
  await s().deleteTaskById("t1");
  await vi.advanceTimersByTimeAsync(7_000);
  await s().deleteTaskById("t3");
  await vi.advanceTimersByTimeAsync(7_900);
  expect(s().deleted.todo).toHaveLength(2);
  await s().undoDelete("todo");
  expect(await now()).toEqual(before);
  await s().deleteTaskById("t1");
  await vi.advanceTimersByTimeAsync(8_000);
  expect(s().deleted.todo).toBeUndefined();
  await s().undoDelete("todo");
  expect(s().tasks).toHaveLength(2);
});

it("waits while it is held, and then gives the 8 seconds again", async () => {
  await s().deleteTaskById("t1");
  await s().deleteNoteById("n1");
  await vi.advanceTimersByTimeAsync(7_000);
  s().holdUndo("todo", true);
  await vi.advanceTimersByTimeAsync(60_000);
  expect([s().deleted.todo?.length, s().deleted.notes]).toEqual([1, undefined]);
  s().holdUndo("todo", false);
  await vi.advanceTimersByTimeAsync(7_999);
  expect(s().deleted.todo).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(s().deleted.todo).toBeUndefined();
});

it("a repeating task and the one it follows find each other again, in either order", async () => {
  await s().toggleTask(2, false);
  const before = await now();
  expect(before.tasks.find((t) => t.id === "t4")!.repeatFrom).toBe("t2");
  for (const ids of [["t2"], ["t4"], ["t2", "t4"], ["t4", "t2"]]) {
    for (const id of ids) await s().deleteTaskById(id);
    await s().undoDelete("todo");
    expect(await now()).toEqual(before);
  }
});

it.each([["todo", "notes"], ["notes", "todo"]] as const)("a task and its note, both deleted, are linked again whichever comes back first", async (first, second) => {
  const before = await now();
  for (const remove of [[() => s().deleteTaskById("t2"), () => s().deleteNoteById("n2")], [() => s().deleteNoteById("n2"), () => s().deleteTaskById("t2")]]) {
    for (const go of remove) await go();
    await s().undoDelete(first);
    await s().undoDelete(second);
    expect(await now()).toEqual(before);
  }
});

it.each([false, true])("brings back a tag that was deleted or renamed meanwhile as it is now (made anew: %s)", async (anew) => {
  await s().deleteTaskById("t2");
  await s().renameCategoryAction("Work", "Job");
  await s().deleteCategoryAction("Office");
  if (anew) await s().addCategoryAction("Office");
  await s().undoDelete("todo");
  expect(s().tasks.find((t) => t.id === "t2")!.tags).toEqual(["Office", "Job"]);
  expect(s().tags).toEqual(["Job", "Office"]);
});

it("brings back the text of a note that was still being saved", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  failWhen(/SET Content/);
  await s().saveNoteContent(1, "typed");
  failWhen(null);
  await s().deleteNoteById("n1");
  await s().undoDelete("notes");
  expect(s().notes.find((n) => n.id === "n1")!.text).toBe("typed");
  expect(all("SELECT Content FROM Notes WHERE ID = 1")).toEqual([{ Content: "typed" }]);
});

it("quitting within those seconds leaves it deleted", async () => {
  await s().deleteTaskById("t2");
  vi.resetModules();
  const { useAppStore: next } = await import("./useAppStore");
  await next.getState().openData();
  expect(next.getState().tasks.map((t) => t.id)).toEqual(["t3", "t1"]);
  expect(next.getState().deleted).toEqual({});
});

it("nothing of the old data can be undone after a factory reset", async () => {
  await s().deleteTaskById("t2");
  await s().deleteNoteById("n2");
  await s().resetAllData();
  expect(s().deleted).toEqual({});
});

it("an undo that cannot be saved is told, and can be tried again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const before = await now();
  await s().deleteTaskById("t2");
  const without = await now();
  failWhen(/INTO Note_Task_Tags/);
  await s().undoDelete("todo");
  expect(s().saveFailed.todo).toBe("Could not save.");
  expect(await now()).toEqual(without);
  failWhen(null);
  await s().undoDelete("todo");
  expect(await now()).toEqual(before);
  expect(s().saveFailed.todo).toBeUndefined();
});

it("a delete that fails leaves the row in its place, and nothing to undo", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const before = await now();
  failWhen(/DELETE/);
  await s().deleteTaskById("t2");
  await s().deleteNoteById("n2");
  expect(await now()).toEqual(before);
  expect(s().deleted).toEqual({});
});

it("a next one that comes back beside a newer next one does not repeat too", async () => {
  await s().toggleTask(2, false); // makes t4
  await s().deleteTaskById("t4");
  await s().toggleTask(2, true);
  await s().toggleTask(2, false); // makes t5
  await s().undoDelete("todo");
  const open = s().tasks.filter((t) => t.text === "Report" && !t.completed).map((t) => [t.id, t.repeat ?? null, t.repeatFrom ?? null]).sort();
  expect(open).toEqual([["t4", null, null], ["t5", "weekly", "t2"]]);
});

it("a deleted tag comes back on every task that had it, with the tasks that went with it", async () => {
  await s().addTask("Both", ["Work", "Office"]); // Work is its main tag
  await s().toggleTask(2, false); // a next one that follows t2, both with Office and Work
  await start();
  const before = await now();
  await s().deleteCategoryAction("Work");
  expect(s().tasks.map((t) => t.text).sort()).toEqual(["Both", "Report", "Report"]); // First and Last had no other tag
  expect(all("SELECT ID FROM Tasks")).toHaveLength(3);
  await s().undoDelete("todo");
  expect(await now()).toEqual(before);
  await start();
  expect(await now()).toEqual(before);
  expect(all("SELECT Detail FROM Logs ORDER BY ID").map((l) => l.Detail)).toContain('Restored tag: "Work"');
});

it("a deleted tag comes back beside a task that was deleted before or after it", async () => {
  const before = await now();
  for (const go of [[() => s().deleteTaskById("t2"), () => s().deleteCategoryAction("Work")], [() => s().deleteCategoryAction("Work"), () => s().deleteTaskById("t2")]]) {
    for (const remove of go) await remove();
    await s().undoDelete("todo");
    expect(await now()).toEqual(before);
  }
});

it("a tag that cannot be deleted leaves everything as it was, and no Undo", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const before = await now();
  failWhen(/DELETE FROM Categories/);
  await expect(s().deleteCategoryAction("Work")).rejects.toThrow();
  failWhen(null);
  expect(await now()).toEqual(before);
  expect(s().deleted).toEqual({});
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { all, exec, failWhen, freshSqlite } from "./testSqlite";
import { initSchema } from "./db";
import { useAppStore } from "./useAppStore";

vi.mock("@tauri-apps/plugin-sql", async () => (await import("./testSqlite")).pluginSql);
vi.mock("@tauri-apps/api/core", async () => (await import("./testSqlite")).tauriCore);

const s = () => useAppStore.getState();
const rows = () => s().tasks.map((t) => [t.id, t.completed, t.deadlineDate]);
const saved = () => all("SELECT ID, Status, Deadline_Date FROM Tasks ORDER BY ID").map((r) => [`t${r.ID}`, r.Status === "completed", r.Deadline_Date ?? undefined]);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T10:00:00"));
  freshSqlite();
  await initSchema();
  useAppStore.setState({ tasks: [], notes: [], logs: [], noteTaskLinks: [], tags: [], isLogOpen: true });
  await s().addTask("First", ["Work"]);
  await s().addTask("Weekly report", ["Work"], "2026-12-21", undefined, "weekly");
  await s().addTask("Last", ["Work"]);
});

describe("finishing a repeating task", () => {
  it("shows the next one in the same place", async () => {
    await s().toggleTask(2, false);
    expect(rows()).toEqual([["t1", false, undefined], ["t4", false, "2026-12-28"], ["t2", true, "2026-12-21"], ["t3", false, undefined]]);
    expect(s().tasks[1]).toMatchObject({ text: "Weekly report", repeat: "weekly", repeatFrom: "t2" });
  });

  it("a double click does not finish the next one too", async () => {
    await s().toggleTask(2, false);
    vi.advanceTimersByTime(300);
    await s().toggleTask(4, false);
    expect(rows()[1]).toEqual(["t4", false, "2026-12-28"]);
    expect(saved()).toHaveLength(4);
    vi.advanceTimersByTime(700);
    await s().toggleTask(4, false);
    expect(rows().slice(1, 3)).toEqual([["t5", false, "2027-01-04"], ["t4", true, "2026-12-28"]]);
  });

  it("finish and undo right after each other leave what was there", async () => {
    const before = rows();
    await Promise.all([s().toggleTask(2, false), s().toggleTask(2, true)]);
    expect(rows()).toEqual(before);
    expect(saved()).toEqual(before);
  });

  it("uses one day for both dates, even across midnight", async () => {
    vi.setSystemTime(new Date("2026-12-27T23:59:59.900"));
    const done = s().toggleTask(2, false);
    vi.setSystemTime(new Date("2026-12-28T00:00:00.100"));
    await done;
    expect(all("SELECT Completion_Date FROM Tasks WHERE ID = 2")).toEqual([{ Completion_Date: "2026-12-27" }]);
    expect(rows()[1]).toEqual(["t4", false, "2026-12-28"]);
  });

  it("carries the note links over, and drops them on undo", async () => {
    await s().addNote("Template", "<p>x</p>");
    await s().linkNote("n1", "t2");
    await s().toggleTask(2, false);
    expect(s().noteTaskLinks).toEqual([{ noteId: "n1", taskId: "t2" }, { noteId: "n1", taskId: "t4" }]);
    await s().toggleTask(2, true);
    expect(s().noteTaskLinks).toEqual([{ noteId: "n1", taskId: "t2" }]);
  });

  it("a failed save shows what is really stored", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    failWhen(/SET Status = 'completed'/);
    await s().toggleTask(2, false);
    failWhen(null);
    expect(new Set(rows().map(String))).toEqual(new Set(saved().map(String)));
    expect(rows().find((r) => r[0] === "t2")).toEqual(["t2", false, "2026-12-21"]);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe("editing the repeat", () => {
  it("saves it and says so in the log", async () => {
    await s().editTaskFully(3, "Last", ["Work"], "2027-01-31", undefined, "monthly:31");
    expect(s().tasks[2]).toMatchObject({ deadlineDate: "2027-01-31", repeat: "monthly:31" });
    expect(s().logs[0].detail).toBe('Updated task: "Last" · deadline none → 2027-01-31 · repeat none → monthly');
  });
});

it("remembers every setting over a restart, except what is listed here", () => {
  const forgotten = [
    // Read from the database, or about what is going on right now.
    "activeDateFilter", "askArchive", "autoArchived", "dataEpoch", "deleted", "focusLog", "focusShrunk", "ghost", "loadError", "loadFailed", "loaded", "loading", "logs",
    "noteSelectionEpoch", "noteTaskLinks", "notes", "olderLogs", "pendingNoteAction", "raised", "saveFailed", "shownTask", "tags", "taskDraft", "tasks", "widgetsHidden",
  ];
  const first = useAppStore.getInitialState();
  s().setUiSize(1.25); // writes the saved list
  const saved = JSON.parse(localStorage.getItem("productivity-app-storage")!).state;
  expect(saved.uiSize).toBe(1.25);
  s().setUiSize(1);
  const all = Object.entries(first).filter(([, value]) => typeof value !== "function").map(([key]) => key);
  expect(all.filter((key) => !(key in saved)).sort()).toEqual(forgotten);
});

it("remembers the Sound widget and the reminder sound choice", () => {
  expect([s().isSoundOpen, s().reminderSoundInDnd]).toEqual([false, false]);
  s().toggleSound();
  s().setReminderSoundInDnd(true);
  expect(JSON.parse(localStorage.getItem("productivity-app-storage")!).state).toMatchObject({ isSoundOpen: true, reminderSoundInDnd: true });
});

it.each([["be opened", /CREATE TABLE/], ["be read", /SELECT Tasks\.ID/]])("data that cannot %s is not taken for empty, and can be tried again", async (_what, broken) => {
  const err = vi.spyOn(console, "error").mockImplementation(() => {});
  useAppStore.setState({ loaded: false, tasks: [] });
  failWhen(broken);
  await s().openData();
  expect(s()).toMatchObject({ loaded: false, loadFailed: true, loading: false });
  failWhen(null);
  await s().openData();
  expect(s()).toMatchObject({ loaded: true, loadFailed: false, loading: false });
  expect(s().tasks).toHaveLength(3);
  err.mockRestore();
});

it("a factory reset tells the widgets that every ID is void", async () => {
  const { dataEpoch } = s();
  await s().resetAllData();
  expect(s()).toMatchObject({ tasks: [], dataEpoch: dataEpoch + 1 });
});

it.each([
  ["finishing a task", () => s().toggleTask(1, false), "TASK_COMPLETED"],
  ["renaming a task", () => s().editTaskTitle(1, "Renamed"), "TASK_EDITED"],
  ["deleting a task", () => s().deleteTaskById("t1"), "TASK_DELETED"],
  ["deleting a note", () => s().deleteNoteById("n1"), "NOTE_DELETED"],
  ["linking a note", () => s().linkNote("n1", "t1"), "NOTE_LINKED"],
  ["linking a note to a tag", () => s().linkNoteToTagName("n1", "Work"), "NOTE_LINKED"],
])("%s is in the log at once", async (_what, act, type) => {
  await s().addNote("Note", "x");
  await act();
  expect(s().logs[0]?.actionType).toBe(type);
});

describe("reading the log", () => {
  const more = (n: number) => exec(`WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < ${n}) INSERT INTO Logs (Action_Type, Detail) SELECT 'TASK_EDITED', i FROM c`);

  it("takes the newest 300 lines, and older ones when they are asked for", async () => {
    more(700);
    await s().refreshLogs(300);
    expect([s().logs.length, s().logs[0].detail, s().logs[299].detail, s().olderLogs]).toEqual([300, "700", "401", true]);
    await s().refreshLogs(600);
    expect([s().logs.length, s().olderLogs]).toEqual([600, true]);
    await s().addTask("New", ["Work"]);
    expect([s().logs.length, s().logs[0].actionType]).toEqual([600, "TASK_CREATED"]);
    exec("DELETE FROM Logs WHERE ID <= 104");
    await s().refreshLogs(600);
    expect([s().logs.length, s().olderLogs]).toEqual([600, false]);
  });

  it("is left alone while its window is closed", async () => {
    useAppStore.setState({ isLogOpen: false, logs: [] });
    await s().toggleTask(1, false);
    await s().addTask("New", ["Work"]);
    expect(s().logs).toEqual([]);
    await s().refreshFocusLog();
    expect(s().focusLog).toEqual([]);
  });

  it("gives Focus the finished sessions of today only", async () => {
    exec(`INSERT INTO Logs (Timestamp, Action_Type, Detail) VALUES ('2026-12-23 23:59:59', 'FOCUS_COMPLETED', 'Focused 5 min'), ('2026-12-24 08:00:00', 'FOCUS_COMPLETED', 'Focused 25 min'),
      ('2026-12-24 09:00:00', 'FOCUS_STOPPED', 'Stopped focus after 2 of 25 min'), ('2026-12-24 09:30:00', 'FOCUS_COMPLETED', 'Focused 30 min')`);
    await s().refreshFocusLog();
    expect(s().focusLog.map((l) => l.detail)).toEqual(["Focused 30 min", "Focused 25 min"]);
  });
});

describe("a note linked to tasks", () => {
  const linked = (note = "n1") => s().noteTaskLinks.filter((l) => l.noteId === note).map((l) => l.taskId).sort();
  const stored = () => all("SELECT Task_ID FROM Note_Task_Tags WHERE Note_ID = 1 ORDER BY Task_ID").map((r) => `t${r.Task_ID}`);
  beforeEach(async () => { await s().addNote("Note", "x"); });

  it("to one task: new tasks with its tag stay out", async () => {
    await s().linkNote("n1", "t1");
    await s().addTask("New", ["Work"]);
    expect([linked(), stored()]).toEqual([["t1"], ["t1"]]);
  });

  it("to the only task with a tag: that is a link to this task, and new ones stay out", async () => {
    await s().addTask("Call the bank", ["General"]);
    await s().linkNote("n1", "t4");
    await s().addTask("Buy milk", ["General"]);
    expect([linked(), stored()]).toEqual([["t4"], ["t4"]]);
  });

  it("goes with a deleted task, and is back when that fails", async () => {
    await s().linkNoteToTagName("n1", "Work");
    failWhen(/DELETE FROM Tasks/);
    await s().deleteTaskById("t1");
    failWhen(null);
    expect(linked()).toEqual(["t1", "t2", "t3"]);
    await s().deleteTaskById("t1");
    expect([linked(), stored()]).toEqual([["t2", "t3"], ["t2", "t3"]]);
  });

  it("to all tasks with a tag: a new one joins, and so does one that gets the tag later", async () => {
    await s().linkNoteToTagName("n1", "Work");
    await s().addTask("New", ["Home", "Work"]);
    await s().addTask("Elsewhere", ["Garden"]);
    expect(linked()).toEqual(["t1", "t2", "t3", "t4"]);
    await s().editTaskFully(5, "Elsewhere", ["Garden", "Work"]);
    expect([linked(), stored()]).toEqual([["t1", "t2", "t3", "t4", "t5"], ["t1", "t2", "t3", "t4", "t5"]]);
  });

  it("an edit that adds no tag links nothing", async () => {
    await s().linkNoteToTagName("n1", "Work");
    await s().unlinkNote("n1", "t3");
    await s().editTaskFully(3, "Renamed", ["Work"]);
    expect(linked()).toEqual(["t1", "t2"]);
  });

  it("unlinks a tag in one go, and only in this note", async () => {
    await s().addNote("Other", "x");
    await s().addTask("Elsewhere", ["Home"]);
    await s().linkNote("n1", "t4");
    await s().linkNote("n2", "t1");
    await s().linkNoteToTagName("n1", "Work");
    await s().unlinkNoteFromTagName("n1", "Work");
    expect([linked(), linked("n2"), stored()]).toEqual([["t4"], ["t1"], ["t4"]]);
  });

  it("a failed unlink of a tag shows what is really stored", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await s().linkNoteToTagName("n1", "Work");
    failWhen(/DELETE FROM Note_Task_Tags/);
    await s().unlinkNoteFromTagName("n1", "Work");
    failWhen(null);
    expect(linked()).toEqual(["t1", "t2", "t3"]);
    err.mockRestore();
  });

  it("opens a task in To-Do and brings that to the front", () => {
    s().openTask("t2");
    expect(s()).toMatchObject({ isToDoOpen: true, raised: { name: "todo" }, shownTask: { id: "t2", focus: false } });
  });
});

describe("a note whose linked tasks are all done", () => {
  const archived = () => s().notes.filter((n) => n.archived).map((n) => n.id);
  const stored = () => all("SELECT ID FROM Notes WHERE Archived = 1").map((r) => `n${r.ID}`);
  beforeEach(async () => {
    useAppStore.setState({ notesDone: "ask", askArchive: [], autoArchived: [] });
    await s().addNote("Trip", "x");
    await s().addNote("Other", "y");
    await s().linkNote("n1", "t1");
    await s().linkNote("n1", "t3");
  });

  it("is asked about after the last one, not before", async () => {
    await s().toggleTask(1, false);
    expect(s().askArchive).toEqual([]);
    await s().toggleTask(3, false);
    expect(s().askArchive).toEqual(["n1"]);
    expect(archived()).toEqual([]);
  });

  it("is not asked about while a repeating task goes on", async () => {
    await s().linkNote("n2", "t2");
    await s().toggleTask(2, false);
    expect(s().askArchive).toEqual([]);
  });

  it("is not asked about when it is in the archive already, nor when the task is reopened", async () => {
    await s().setNoteArchived("n1", true);
    await s().toggleTask(1, false);
    await s().toggleTask(3, false);
    await s().setNoteArchived("n1", false);
    await s().toggleTask(3, true);
    expect(s().askArchive).toEqual([]);
  });

  it("goes to the archive by itself if the user wants that, and comes back with a task ticked by mistake", async () => {
    s().setNotesDone("archive");
    await s().toggleTask(1, false);
    await s().toggleTask(3, false);
    expect([s().askArchive, archived(), stored()]).toEqual([[], ["n1"], ["n1"]]);
    expect(s().logs.some((l) => l.actionType === "NOTE_ARCHIVED")).toBe(true);
    await s().toggleTask(3, true);
    expect([archived(), stored()]).toEqual([[], []]);
  });

  it("a note the user archived does not come back with a reopened task", async () => {
    s().setNotesDone("archive");
    await s().toggleTask(1, false);
    await s().setNoteArchived("n1", true);
    await s().toggleTask(1, true);
    expect(archived()).toEqual(["n1"]);
  });

  it("ticks in quick succession: a repeating task is still open then", async () => {
    s().setNotesDone("archive");
    await s().linkNote("n1", "t2");
    await s().toggleTask(1, false);
    await Promise.all([s().toggleTask(3, false), s().toggleTask(2, false)]);
    expect([archived(), stored()]).toEqual([[], []]);
  });

  it("comes back with any of its tasks, not only the last one, and with a new one", async () => {
    s().setNotesDone("archive");
    await Promise.all([s().toggleTask(1, false), s().toggleTask(3, false)]);
    expect(archived()).toEqual(["n1"]);
    await s().toggleTask(1, true);
    expect(archived()).toEqual([]);
    await s().toggleTask(1, false);
    expect(archived()).toEqual(["n1"]);
    await s().addTask("Hotel", ["Trips"]);
    await s().linkNote("n1", "t4");
    expect([archived(), stored()]).toEqual([[], []]);
  });

  it("does not come back once the user has archived it by hand", async () => {
    s().setNotesDone("archive");
    await s().toggleTask(1, false);
    await s().toggleTask(3, false);
    await s().setNoteArchived("n1", false);
    await s().setNoteArchived("n1", true);
    await s().toggleTask(3, true);
    expect(archived()).toEqual(["n1"]);
  });

  it("is not asked about any more after it was archived by hand, or a task was reopened", async () => {
    await s().toggleTask(1, false);
    await s().toggleTask(3, false);
    await s().setNoteArchived("n1", true);
    expect(s().askArchive).toEqual([]);
    await s().setNoteArchived("n1", false);
    await s().toggleTask(3, true);
    await s().toggleTask(3, false);
    expect(s().askArchive).toEqual(["n1"]);
    await s().toggleTask(3, true);
    expect(s().askArchive).toEqual([]);
  });

  it("is archived even if its line in the log fails", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    failWhen(/INSERT INTO Logs/);
    await s().setNoteArchived("n1", true);
    expect([archived(), stored()]).toEqual([["n1"], ["n1"]]);
  });

  it("stays where it is if the user never wants to be asked", async () => {
    s().setNotesDone("keep");
    await s().toggleTask(1, false);
    await s().toggleTask(3, false);
    expect([s().askArchive, archived()]).toEqual([[], []]);
  });

  it("is back in the list when archiving fails", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    failWhen(/SET Archived/);
    await s().setNoteArchived("n1", true);
    expect([archived(), stored()]).toEqual([[], []]);
  });

  it("remembers the choice", () => {
    s().setNotesDone("archive");
    expect(JSON.parse(localStorage.getItem("productivity-app-storage")!).state.notesDone).toBe("archive");
  });
});

describe("sorting To-Do by deadline", () => {
  it("is off until it is chosen, and then remembered", () => {
    expect(s().todoByDue).toBe(false);
    s().setTodoByDue(true);
    expect(s().todoByDue).toBe(true);
    expect(JSON.parse(localStorage.getItem("productivity-app-storage")!).state.todoByDue).toBe(true);
    s().setTodoByDue(false);
  });
});

describe("a new note", () => {
  it("is told by its id, so it can be opened", async () => {
    const id = await s().addNote("Just made", "x");
    expect(s().notes.find((n) => n.title === "Just made")?.id).toBe(id);
    expect(id).toMatch(/^n\d+$/);
  });
});

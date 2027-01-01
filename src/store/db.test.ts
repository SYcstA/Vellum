import { beforeEach, describe, expect, it, vi } from "vitest";

import { all, exec, failWhen, freshSqlite, holdWhen } from "./testSqlite";

vi.mock("@tauri-apps/plugin-sql", async () => (await import("./testSqlite")).pluginSql);
vi.mock("@tauri-apps/api/core", async () => (await import("./testSqlite")).tauriCore);

/** v0.3 tables, before the repeat columns. */
const V03_TASKS = `CREATE TABLE Tasks (ID INTEGER PRIMARY KEY AUTOINCREMENT, Category_ID INTEGER NOT NULL, Title TEXT NOT NULL,
  Deadline_Date TEXT, Completion_Date TEXT, Status TEXT NOT NULL DEFAULT 'pending', Position INTEGER, Reminder_Date TEXT,
  FOREIGN KEY (Category_ID) REFERENCES Categories(ID) ON DELETE CASCADE)`;

let db: typeof import("./db");
beforeEach(async () => {
  freshSqlite();
  db = await import("./db");
});

const tasks = async () => (await db.fetchTasks()).map(({ id, text, tags, completed, deadlineDate, reminderDate, repeat, repeatFrom }) =>
  ({ id, text, tags, completed, deadlineDate, reminderDate, repeat, repeatFrom }));

describe("upgrade from v0.3", () => {
  it("keeps every task and adds empty repeat columns, twice in a row", async () => {
    exec("CREATE TABLE Categories (ID INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT NOT NULL UNIQUE)");
    exec(V03_TASKS);
    exec("INSERT INTO Categories VALUES (3,'Work'); INSERT INTO Tasks VALUES (8,3,'Report','2026-12-21',NULL,'pending',4,'2026-12-20')");
    await db.initSchema();
    await db.initSchema();
    expect(all("SELECT * FROM Tasks")).toEqual([{
      ID: 8, Category_ID: 3, Title: "Report", Deadline_Date: "2026-12-21", Completion_Date: null, Status: "pending",
      Position: 4, Reminder_Date: "2026-12-20", Repeat: null, Repeat_From: null, Reminded_Date: null,
    }]);
  });

  it("does not remind again of days the daily summary has had", async () => {
    exec("CREATE TABLE Categories (ID INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT NOT NULL UNIQUE)");
    exec(V03_TASKS);
    exec("INSERT INTO Categories VALUES (3,'Work')");
    for (const [id, day] of [[1, "2026-12-20"], [2, "2026-12-21"], [3, "2026-12-22"]]) exec(`INSERT INTO Tasks VALUES (${id},3,'x',NULL,NULL,'pending',1,'${day}')`);
    localStorage.setItem("vellum_last_reminder", "2026-12-21");
    // Failed the first time: then the next start does it.
    failWhen(/UPDATE Tasks SET Reminded_Date/);
    await db.initSchema().catch(() => {});
    failWhen(null);
    await db.initSchema();
    localStorage.removeItem("vellum_last_reminder");
    expect(all("SELECT Reminded_Date AS d FROM Tasks").map((t) => t.d)).toEqual(["2026-12-20", "2026-12-21", null]);
  });
});

describe("archived notes", () => {
  it("an older database gets the column, with every note still in the list", async () => {
    exec("CREATE TABLE Notes (ID INTEGER PRIMARY KEY AUTOINCREMENT, Title TEXT NOT NULL DEFAULT 'Untitled', Content TEXT NOT NULL, Position INTEGER)");
    exec("INSERT INTO Notes VALUES (4,'Ideas','<p>x</p>',2)");
    await db.initSchema();
    await db.initSchema();
    expect(all("SELECT * FROM Notes")).toEqual([{ ID: 4, Title: "Ideas", Content: "<p>x</p>", Position: 2, Archived: 0 }]);
    expect(await db.fetchNotes()).toEqual([{ id: "n4", title: "Ideas", text: "<p>x</p>", archived: false }]);
  });

  it("stay archived through a backup and its import", async () => {
    await db.initSchema();
    await db.createNote("Kept", "a");
    const { noteId } = await db.createNote("Put away", "b");
    await db.setNoteArchivedDb(noteId, true);
    const dump = await db.dumpTables();
    await db.replaceAllTables(dump);
    expect((await db.fetchNotes()).map((n) => [n.title, n.archived])).toEqual([["Kept", false], ["Put away", true]]);
  });
});

describe("replacing or deleting everything", () => {
  beforeEach(async () => {
    await db.initSchema();
    const { taskId } = await db.createTask("Report", ["Work", "Office"], "2026-12-21");
    const { noteId } = await db.createNote("Ideas", "<p>x</p>");
    await db.linkNoteToTask(noteId, taskId!);
  });

  it.each([
    ["an import", /INSERT INTO Notes/, () => ({ categories: [], tasks: [], taskTags: [], notes: [{ ID: 1, Title: "New", Content: "", Position: 1, Archived: 0 }], noteTaskTags: [], logs: [] })],
    ["an import, at its very last row", /INSERT INTO Logs/, () => ({ categories: [], tasks: [], taskTags: [], notes: [], noteTaskTags: [], logs: [{ Timestamp: "", Action_Type: "", Detail: "", Entity_Type: null, Entity_ID: null }] })],
    ["a factory reset", /DELETE FROM Tasks/, null],
  ])("%s that fails halfway changes nothing", async (_what, broken, backup) => {
    const before = await db.dumpTables();
    failWhen(broken);
    await expect(backup ? db.replaceAllTables(backup()) : db.factoryReset()).rejects.toThrow("disk full");
    failWhen(null);
    expect(await db.dumpTables()).toEqual(before);
    expect(before.tasks).toHaveLength(1);
  });

  it("a factory reset leaves no row, and starts to count from 1 again", async () => {
    await db.factoryReset();
    expect(Object.values(await db.dumpTables())).toEqual([[], [], [], [], [], []]);
    expect((await db.createTask("First", ["Work"])).taskId).toBe(1);
  });
});

describe("repeating tasks", () => {
  let id: number;
  beforeEach(async () => {
    await db.initSchema();
    await db.createTask("Other", ["Work"], "2026-12-30");
    id = (await db.createTask("Weekly report", ["Work", "Office"], "2026-12-21", "2026-12-19", "weekly")).taskId!;
    const { noteId } = await db.createNote("Template", "<p>x</p>");
    await db.linkNoteToTask(noteId, id);
  });
  const next = { id: "t3", text: "Weekly report", tags: ["Work", "Office"], completed: false, deadlineDate: "2026-12-28", reminderDate: "2026-12-26", repeat: "weekly", repeatFrom: "t2" };

  it("finishing one adds the next, with its tags, note links and place", async () => {
    exec("UPDATE Tasks SET Position = 7 WHERE ID = 2");
    expect(await db.toggleTaskCompletion(id, false, "2026-12-24")).toEqual({ added: next, removedId: undefined });
    const list = await tasks();
    expect(list).toHaveLength(3);
    expect(list.find((t) => t.id === "t3")).toEqual(next);
    expect(list.find((t) => t.id === "t2")).toMatchObject({ completed: true, deadlineDate: "2026-12-21" });
    expect(all("SELECT Completion_Date, Position FROM Tasks WHERE ID IN (2,3)")).toEqual([{ Completion_Date: "2026-12-24", Position: 7 }, { Completion_Date: null, Position: 7 }]);
    expect(all("SELECT Task_ID FROM Note_Task_Tags ORDER BY Task_ID")).toEqual([{ Task_ID: 2 }, { Task_ID: 3 }]);
  });

  it("a task never dragged gives its place too", async () => {
    await db.toggleTaskCompletion(id, false, "2026-12-24");
    expect(all("SELECT Position FROM Tasks WHERE ID = 3")).toEqual([{ Position: 2 }]);
  });

  it("finishing it again never adds a second one", async () => {
    await db.toggleTaskCompletion(id, false, "2026-12-24");
    expect(await db.toggleTaskCompletion(id, false, "2026-12-24")).toEqual({ added: undefined, removedId: undefined });
    expect(await tasks()).toHaveLength(3);
  });

  it("a plain task adds nothing", async () => {
    expect(await db.toggleTaskCompletion(1, false, "2026-12-24")).toEqual({ added: undefined, removedId: undefined });
    expect(await tasks()).toHaveLength(2);
  });

  it("undo removes the untouched next task, also days later", async () => {
    await db.toggleTaskCompletion(id, false, "2026-12-24");
    exec("UPDATE Tasks SET Position = 0 WHERE ID = 3"); // dragging is not an edit
    expect(await db.toggleTaskCompletion(id, true, "2027-01-02")).toEqual({ added: undefined, removedId: "t3" });
    expect((await tasks()).map((t) => [t.id, t.completed])).toEqual([["t1", false], ["t2", false]]);
    await db.toggleTaskCompletion(id, false, "2026-12-24");
    expect(await tasks()).toHaveLength(3);
  });

  it("undo works from the day it was finished, not from today", async () => {
    await db.toggleTaskCompletion(id, false, "2031-03-04");
    expect((await tasks()).find((t) => t.id === "t3")!.deadlineDate).toBe("2031-03-10");
    expect((await db.toggleTaskCompletion(id, true, "2031-03-20")).removedId).toBe("t3");
  });

  it.each([
    ["renamed", "UPDATE Tasks SET Title = 'Monthly report' WHERE ID = 3"],
    ["moved", "UPDATE Tasks SET Deadline_Date = '2026-12-29' WHERE ID = 3"],
    ["given another reminder", "UPDATE Tasks SET Reminder_Date = NULL WHERE ID = 3"],
    ["no longer repeating", "UPDATE Tasks SET Repeat = NULL WHERE ID = 3"],
    ["finished", "UPDATE Tasks SET Status = 'completed' WHERE ID = 3"],
    ["retagged", "DELETE FROM Task_Tags WHERE Task_ID = 3 AND Tag_ID = 2"],
    ["unlinked from its note", "DELETE FROM Note_Task_Tags WHERE Task_ID = 3"],
  ])("undo keeps a next task that was %s", async (_what, sql) => {
    await db.toggleTaskCompletion(id, false, "2026-12-24");
    exec(sql);
    expect((await db.toggleTaskCompletion(id, true, "2026-12-24")).removedId).toBeUndefined();
    expect(await tasks()).toHaveLength(3);
  });

  it("a failure before the task is marked done leaves no gap: trying again works", async () => {
    failWhen(/SET Status = 'completed'/);
    await expect(db.toggleTaskCompletion(id, false, "2026-12-24")).rejects.toThrow("disk full");
    failWhen(null);
    await db.toggleTaskCompletion(id, false, "2026-12-24");
    expect((await tasks()).map((t) => [t.id, t.completed])).toEqual([["t1", false], ["t2", true], ["t3", false]]);
  });

  it.each([["its tags", /INTO Task_Tags/], ["its note links", /INTO Note_Task_Tags/]])("a next task that could not get %s is not there, and has all of it once trying again works", async (_what, broken) => {
    failWhen(broken);
    await expect(db.toggleTaskCompletion(id, false, "2026-12-24")).rejects.toThrow("disk full");
    failWhen(null);
    expect((await tasks()).map((t) => [t.id, t.completed])).toEqual([["t1", false], ["t2", false]]);
    await db.initSchema();
    expect((await db.toggleTaskCompletion(id, false, "2026-12-24")).added).toMatchObject({ text: "Weekly report", tags: ["Work", "Office"] });
    expect(all("SELECT Note_ID, Repeat_From FROM Note_Task_Tags JOIN Tasks ON ID = Task_ID ORDER BY ID")).toEqual([{ Note_ID: 1, Repeat_From: null }, { Note_ID: 1, Repeat_From: 2 }]);
  });

  it("finishing it again leaves the tags and notes that the next one has by now", async () => {
    await db.toggleTaskCompletion(id, false, "2026-12-24");
    await db.updateTaskFull(3, "Weekly report", ["Work"], "2026-12-28", "2026-12-26", "weekly");
    await db.unlinkNoteFromTask(1, 3);
    await db.toggleTaskCompletion(id, true, "2026-12-24");
    await db.toggleTaskCompletion(id, false, "2026-12-24");
    expect((await tasks()).find((t) => t.id === "t3")!.tags).toEqual(["Work"]);
    expect(all("SELECT Task_ID FROM Note_Task_Tags")).toEqual([{ Task_ID: 2 }]);
  });

  it.each([["the finished one", /SET Status = 'pending'/], ["the next one", /DELETE FROM Tasks/]])("an undo that fails at %s leaves both as they were", async (_what, broken) => {
    await db.toggleTaskCompletion(id, false, "2026-12-24");
    failWhen(broken);
    await expect(db.toggleTaskCompletion(id, true, "2026-12-24")).rejects.toThrow("disk full");
    failWhen(null);
    expect((await tasks()).map((t) => [t.id, t.completed])).toEqual([["t1", false], ["t2", true], ["t3", false]]);
  });

  it("deleting the finished task keeps the next one", async () => {
    await db.toggleTaskCompletion(id, false, "2026-12-24");
    await db.deleteTask(id);
    expect((await tasks()).find((t) => t.id === "t3")).toEqual({ ...next, repeatFrom: undefined });
  });

  it("edit saves and clears the repeat", async () => {
    await db.updateTaskFull(id, "Pay rent", ["Home"], "2027-01-31", undefined, "monthly:31");
    expect((await tasks()).find((t) => t.id === "t2")).toMatchObject({ text: "Pay rent", repeat: "monthly:31" });
    await db.updateTaskFull(id, "Pay rent", ["Home"], "2027-01-31");
    expect((await tasks()).find((t) => t.id === "t2")!.repeat).toBeUndefined();
  });

  it("backup and restore keep the repeat and the link between the two", async () => {
    const { serializeBackup, parseBackup } = await import("./backup");
    await db.toggleTaskCompletion(id, false, "2026-12-24");
    const before = await tasks();
    await db.replaceAllTables(parseBackup(serializeBackup(await db.dumpTables())));
    expect(await tasks()).toEqual(before);
    expect(before[2].repeatFrom).toBe("t2");
  });
});

it("a note linked to a tag stays linked to every task with that tag, also where it is not the first one", async () => {
  await db.initSchema();
  await db.createTask("First tag", ["PKL"]);
  await db.createTask("Second tag", ["Urgent", "PKL"]);
  await db.createTask("Another tag", ["Urgent"]);
  const { noteId } = await db.createNote("Report", "<p>x</p>");
  await db.linkNoteToTag(noteId, "PKL");
  expect(all("SELECT Task_ID FROM Note_Task_Tags ORDER BY Task_ID")).toEqual([{ Task_ID: 1 }, { Task_ID: 2 }]);
});

describe("a backup holds every column of every table", () => {
  const TABLES = { categories: "Categories", tasks: "Tasks", taskTags: "Task_Tags", notes: "Notes", noteTaskTags: "Note_Task_Tags", logs: "Logs" };
  /** Columns that do not take just any value. The rest, also a new one, gets 1 or "x". */
  const VALUES: Record<string, string | number> = {
    Status: "completed", Repeat: "weekly", Deadline_Date: "2026-12-21", Completion_Date: "2026-12-22", Reminder_Date: "2026-12-20", Reminded_Date: "2026-12-19", "Tasks.ID": 2, Task_ID: 2,
  };
  /** Not in a backup: nothing points at a line of the log. */
  const LEFT_OUT = ["Logs.ID"];
  const columns = (table: string) => all(`PRAGMA table_info(${table})`).filter((c) => !LEFT_OUT.includes(`${table}.${c.name}`));
  const stored = () => Object.values(TABLES).map((table) => all(`SELECT ${columns(table).map((c) => c.name).join(", ")} FROM ${table}`));
  beforeEach(async () => {
    await db.initSchema();
    exec("INSERT INTO Categories VALUES (1, 'x'); INSERT INTO Tasks (ID, Category_ID, Title) VALUES (1, 1, 'Before')");
    for (const table of Object.values(TABLES).slice(1)) {
      const cells = columns(table).map((c) => [c.name, VALUES[`${table}.${c.name}`] ?? VALUES[c.name] ?? (c.type === "INTEGER" ? 1 : "x")]);
      exec(`INSERT INTO ${table} (${cells.map(([name]) => name).join(", ")}) VALUES (${cells.map(([, v]) => (typeof v === "string" ? `'${v}'` : v)).join(", ")})`);
    }
  });

  it("knows every table", () => {
    expect(all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%'").map((t) => t.name).sort()).toEqual(Object.values(TABLES).sort());
  });

  it("and an import puts all of them back", async () => {
    const { serializeBackup, parseBackup } = await import("./backup");
    const before = stored();
    expect(before.flatMap((rows) => Object.values(rows[rows.length - 1]))).not.toContain(null);
    await db.replaceAllTables(parseBackup(serializeBackup(await db.dumpTables())));
    expect(stored()).toEqual(before);
  });

  it("and a file with something else in one of them is refused", async () => {
    const { serializeBackup, parseBackup } = await import("./backup");
    const text = serializeBackup(await db.dumpTables());
    for (const [key, table] of Object.entries(TABLES)) for (const { name } of columns(table)) {
      const file = JSON.parse(text);
      file[key][0][name] = {};
      expect(() => parseBackup(JSON.stringify(file)), `${table}.${name}`).toThrow(new RegExp(`${key}.*${name}`));
    }
  });
});

describe("opening the database of an older Vellum", () => {
  const v01 = `
    CREATE TABLE Categories (ID INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT NOT NULL UNIQUE);
    CREATE TABLE Tasks (ID INTEGER PRIMARY KEY AUTOINCREMENT, Category_ID INTEGER NOT NULL, Title TEXT NOT NULL, Deadline_Date TEXT, Completion_Date TEXT,
      Status TEXT NOT NULL DEFAULT 'pending', FOREIGN KEY (Category_ID) REFERENCES Categories(ID) ON DELETE CASCADE);
    CREATE TABLE Notes (ID INTEGER PRIMARY KEY AUTOINCREMENT, Title TEXT NOT NULL DEFAULT 'Untitled', Content TEXT NOT NULL);
    CREATE TABLE Note_Task_Tags (Note_ID INTEGER NOT NULL, Task_ID INTEGER NOT NULL, PRIMARY KEY (Note_ID, Task_ID),
      FOREIGN KEY (Note_ID) REFERENCES Notes(ID) ON DELETE CASCADE, FOREIGN KEY (Task_ID) REFERENCES Tasks(ID) ON DELETE CASCADE);
    CREATE TABLE Logs (ID INTEGER PRIMARY KEY AUTOINCREMENT, Timestamp TEXT NOT NULL DEFAULT (datetime('now','localtime')), Action_Type TEXT NOT NULL, Detail TEXT NOT NULL);
    ALTER TABLE Logs ADD COLUMN Entity_Type TEXT; ALTER TABLE Logs ADD COLUMN Entity_ID INTEGER;
    INSERT INTO Categories VALUES (3, 'Work');
    INSERT INTO Tasks (ID, Category_ID, Title, Deadline_Date, Status) VALUES (8, 3, 'Report', '2026-12-21', 'pending'), (9, 3, 'Done', NULL, 'completed');
    INSERT INTO Notes (ID, Title, Content) VALUES (4, 'Ideas', '<p>x</p>');
    INSERT INTO Note_Task_Tags VALUES (4, 8);
    INSERT INTO Logs VALUES (1, '2026-10-01 09:00:00', 'TASK_CREATED', 'x', NULL, NULL);`;
  const v03 = `${v01}
    CREATE TABLE Task_Tags (Task_ID INTEGER NOT NULL, Tag_ID INTEGER NOT NULL, PRIMARY KEY (Task_ID, Tag_ID),
      FOREIGN KEY (Task_ID) REFERENCES Tasks(ID) ON DELETE CASCADE, FOREIGN KEY (Tag_ID) REFERENCES Categories(ID) ON DELETE CASCADE);
    INSERT INTO Task_Tags VALUES (8, 3), (9, 3);
    ALTER TABLE Tasks ADD COLUMN Position INTEGER; ALTER TABLE Notes ADD COLUMN Position INTEGER; ALTER TABLE Tasks ADD COLUMN Reminder_Date TEXT;
    UPDATE Tasks SET Position = 17 - ID; UPDATE Notes SET Position = 0;`;
  const v053 = `${v03}
    ALTER TABLE Tasks ADD COLUMN Repeat TEXT; ALTER TABLE Tasks ADD COLUMN Repeat_From INTEGER REFERENCES Tasks(ID) ON DELETE SET NULL;
    ALTER TABLE Notes ADD COLUMN Archived INTEGER NOT NULL DEFAULT 0; ALTER TABLE Tasks ADD COLUMN Reminded_Date TEXT;
    UPDATE Tasks SET Repeat = 'weekly' WHERE ID = 8; UPDATE Notes SET Archived = 1;`;
  const report = { ID: 8, Category_ID: 3, Title: "Report", Deadline_Date: "2026-12-21", Completion_Date: null, Status: "pending", Reminder_Date: null, Repeat: null, Repeat_From: null, Reminded_Date: null };

  it.each([
    ["v0.1", v01, { ...report, Position: 8 }, 0],
    ["v0.3", v03, { ...report, Position: 9 }, 0],
    ["v0.5.3", v053, { ...report, Position: 9, Repeat: "weekly" }, 1],
  ])("%s keeps every row, has all columns then, and is given a version number", async (_v, shape, task, archived) => {
    exec(shape);
    for (let start = 0; start < 2; start++) {
      await db.initSchema();
      expect(all("SELECT * FROM Tasks WHERE ID = 8")).toEqual([task]);
      expect(all("SELECT * FROM Notes")).toEqual([{ ID: 4, Title: "Ideas", Content: "<p>x</p>", Position: shape === v01 ? 4 : 0, Archived: archived }]);
      expect(all("SELECT * FROM Task_Tags")).toEqual([{ Task_ID: 8, Tag_ID: 3 }, { Task_ID: 9, Tag_ID: 3 }]);
      expect(all("SELECT * FROM Note_Task_Tags")).toEqual([{ Note_ID: 4, Task_ID: 8 }]);
      expect(all("SELECT * FROM Logs")).toHaveLength(1);
      expect(all("PRAGMA user_version")).toEqual([{ user_version: 1 }]);
    }
  });

  it("does not hide why a step failed, and goes on from there the next time", async () => {
    exec(v03);
    failWhen(/ALTER TABLE Notes ADD COLUMN Archived/);
    await expect(db.initSchema()).rejects.toThrow("disk full");
    expect(all("PRAGMA user_version")).toEqual([{ user_version: 0 }]);
    failWhen(null);
    await db.initSchema();
    expect((await db.fetchNotes())[0]).toMatchObject({ id: "n4", archived: false });
  });

  it("tries no step again on one that is up to date", async () => {
    exec(v053);
    failWhen(/ALTER/);
    await expect(db.initSchema()).resolves.toBeUndefined();
    failWhen(null);
  });
});

describe("the database of a newer Vellum", () => {
  const everything = () => JSON.stringify([all("SELECT * FROM sqlite_master"), all("SELECT * FROM Tasks"), all("SELECT * FROM Logs"), all("PRAGMA user_version")]);
  it("is refused and never changed, also by an import, a reset or the log", async () => {
    await db.initSchema();
    await db.createTask("Kept", ["Work"]);
    exec("PRAGMA user_version = 2");
    const before = everything();
    await expect(db.initSchema()).rejects.toThrow(/newer Vellum/);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(db.replaceAllTables({ categories: [], tasks: [], taskTags: [], notes: [], noteTaskTags: [], logs: [] })).rejects.toThrow(/newer Vellum/);
    await expect(db.factoryReset()).rejects.toThrow(/newer Vellum/);
    await db.logAction("FOCUS_COMPLETED", "Focused 25 min");
    error.mockRestore();
    expect(everything()).toBe(before);
    expect(before).toContain("Kept");
  });
});

describe.each([
  ["tasks", "Tasks", (ids: number[]) => db.reorderTasksDb(ids)],
  ["notes", "Notes", (ids: number[]) => db.reorderNotesDb(ids)],
])("a dragged order of %s", (_what, table, reorder) => {
  const order = () => all(`SELECT ID FROM ${table} ORDER BY Position, ID`).map((r) => r.ID);
  beforeEach(async () => {
    await db.initSchema();
    for (const name of ["a", "b", "c", "d"]) { await db.createTask(name, ["Work"]); await db.createNote(name, ""); }
    await reorder([1, 2, 3, 4]);
  });

  it("is the last one, also when that came while the first was being stored", async () => {
    let free = () => {};
    holdWhen(/SET Position/, new Promise((done) => { free = done; }));
    const first = reorder([4, 3, 2, 1]);
    await Promise.resolve();
    holdWhen(/nothing/, Promise.resolve());
    const second = reorder([2, 1, 4, 3]);
    setTimeout(free, 5);
    await Promise.all([first, second]);
    expect(order()).toEqual([2, 1, 4, 3]);
  });

  it("is stored whole or not at all, and a failed one does not stop the next", async () => {
    exec(`CREATE TRIGGER broken BEFORE UPDATE ON ${table} WHEN NEW.ID = 2 BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    await expect(reorder([4, 3, 2, 1])).rejects.toThrow("disk full");
    expect(order()).toEqual([1, 2, 3, 4]);
    exec("DROP TRIGGER broken");
    await reorder([4, 3, 2, 1]);
    expect(order()).toEqual([4, 3, 2, 1]);
  });
});

it("what was added on the day of a backup stays last after its import, as it does at the next start", async () => {
  await db.initSchema();
  for (const name of ["old A", "old B"]) { await db.createTask(name, ["Work"]); await db.createNote(name, ""); }
  await db.initSchema();
  await db.createTask("today", ["Work"]);
  await db.createNote("today", "");
  await db.replaceAllTables(await db.dumpTables());
  const order = async () => [(await tasks()).map((t) => t.text), (await db.fetchNotes()).map((n) => n.title)];
  const last = [["old A", "old B", "today"], ["old A", "old B", "today"]];
  expect(await order()).toEqual(last);
  await db.initSchema();
  expect(await order()).toEqual(last);
});

it("the log names what was linked, and not by numbers that are shown nowhere", async () => {
  await db.initSchema();
  await db.createTask("Water the plants", ["Home"]);
  await db.createTask("Sweep", ["Home"]);
  const { noteId } = await db.createNote("Trip to the mountains", "");
  const last = () => all("SELECT Detail FROM Logs ORDER BY ID DESC LIMIT 1")[0].Detail;
  await db.linkNoteToTask(noteId, 1);
  expect(last()).toBe('Linked note: "Trip to the mountains" to "Water the plants"');
  await db.linkNoteToTag(noteId, "Home");
  expect(last()).toBe('Linked note: "Trip to the mountains" to 1 task with the tag "Home"');
  await db.unlinkNoteFromTag(noteId, "Home");
  await db.linkNoteToTag(noteId, "Home");
  expect(last()).toBe('Linked note: "Trip to the mountains" to 2 tasks with the tag "Home"');
});

describe("the log of a note that is being written", () => {
  const lines = () => all("SELECT Detail FROM Logs WHERE Action_Type = 'NOTE_EDITED' ORDER BY ID").map((l) => l.Detail);
  /** So many minutes pass: every line gets that much older. */
  const pass = (minutes: number) => exec(`UPDATE Logs SET Timestamp = datetime(Timestamp, '-${minutes} minutes')`);
  beforeEach(async () => {
    await db.initSchema();
    for (const name of ["Ideas", "Other"]) await db.createNote(name, "");
  });

  it("is one line for ten minutes, from the first length to the last", async () => {
    await db.logNoteEdit(1, "Ideas", 0, 10);
    pass(4);
    await db.logAction("TASK_CREATED", "x");
    await db.logNoteEdit(1, "Ideas", 10, 250);
    pass(5);
    await db.logNoteEdit(1, "Better ideas", 250, 240);
    expect(lines()).toEqual(['Edited note: "Better ideas" · +240 chars (0 → 240)']);
    pass(2);
    await db.logNoteEdit(1, "Better ideas", 240, 200);
    expect(lines()).toEqual(['Edited note: "Better ideas" · +240 chars (0 → 240)', 'Edited note: "Better ideas" · −40 chars (240 → 200)']);
  });

  it("is a line of its own for every note", async () => {
    await db.logNoteEdit(1, "Ideas", 0, 10);
    await db.logNoteEdit(2, "Other", 0, 7);
    await db.logNoteEdit(1, "Ideas", 10, 20);
    expect(lines()).toEqual(['Edited note: "Ideas" · +20 chars (0 → 20)', 'Edited note: "Other" · +7 chars (0 → 7)']);
  });
});

import { invoke } from "@tauri-apps/api/core";
import Database from "@tauri-apps/plugin-sql";
import type { Task, Note, LogEntry } from "./useAppStore";
import type { BackupTables } from "./backup";
import { dbUrl } from "./dbName";
import { fromMain } from "./shared";
import { LAST_SUMMARY } from "../utils/reminders";
import { nextDue, shiftReminder } from "../utils/repeat";
import { lateItemLabel } from "../utils/taskTiming";

/** PRAGMA user_version of the file. Goes up only with a change that an older Vellum would misread: it refuses a higher
 *  one. Not with a column that may stay empty, which going back to an older version leaves alone. */
const SCHEMA = 1;
const NEWER = "This data is from a newer Vellum. Install the newest version to open it. Nothing was changed.";

let db: Database | null = null;
/** The file is not one of a newer Vellum. */
let checked = false;

/** One connection for all windows: loading again would replace the pool in use. */
export const getDb = fromMain("getDb", () => async (): Promise<Database> => {
  if (db && checked) return db;
  db ??= await load();
  const [version] = await db.select<{ user_version: number }[]>("SELECT user_version FROM pragma_user_version");
  if (version?.user_version > SCHEMA) throw new Error(NEWER);
  checked = true;
  return db;
});

async function load(): Promise<Database> {
  const d = await Database.load(dbUrl(import.meta.env.DEV));
  // NOTE: sqlx (plugin-sql's backend) already issues `PRAGMA foreign_keys = ON`
  // on every pooled connection by default, so ON DELETE CASCADE is reliably
  // active. This call reaffirms intent but only affects whichever pooled
  // connection serves it — it is NOT the actual guarantee, just documentation.
  try {
    await d.execute("PRAGMA foreign_keys = ON");
  } catch {
    // Non-fatal: the sqlx per-connection default already enforces this.
  }
  return d;
}

/** Why the data could not be opened, for DataFailed. */
export type LoadError = { why: "newer" | "other"; text: string };
export function loadErrorOf(err: unknown): LoadError {
  const text = err instanceof Error ? err.message : String(err);
  return { why: text === NEWER ? "newer" : "other", text: text.replace(/^error returned from database: /, "") };
}

export type Statement = [sql: string, values: (string | number | null)[]];
/** Every statement or none, also when Vellum ends before the last one (src-tauri/src/database.rs). Main window only. */
async function allOrNothing(statements: Statement[]): Promise<void> {
  await getDb();
  await invoke("run_transaction", { db: dbUrl(import.meta.env.DEV), statements });
}

/** The last one resets the AUTOINCREMENT counters: new rows start from ID 1 again, or after the highest one put in with its ID. */
const EMPTY_ALL = ["Note_Task_Tags", "Task_Tags", "Logs", "Notes", "Tasks", "Categories", "sqlite_sequence"].map((table): Statement => [`DELETE FROM ${table}`, []]);

export async function initSchema(): Promise<void> {
  checked = false; // "Try again" looks again
  const d = await getDb();
  // Only a missing column is added, so a step that fails says why: SQLite has no ADD COLUMN IF NOT EXISTS.
  const lacks = async (table: string, column: string) =>
    !(await d.select<{ name: string }[]>("SELECT name FROM pragma_table_info(?1)", [table])).some((c) => c.name === column);
  const addColumn = async (table: string, column: string, type: string) => {
    if (await lacks(table, column)) await d.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  };

  await d.execute(`
    CREATE TABLE IF NOT EXISTS Categories (
      ID INTEGER PRIMARY KEY AUTOINCREMENT,
      Name TEXT NOT NULL UNIQUE
    )
  `);

  await d.execute(`
    CREATE TABLE IF NOT EXISTS Tasks (
      ID INTEGER PRIMARY KEY AUTOINCREMENT,
      Category_ID INTEGER NOT NULL,
      Title TEXT NOT NULL,
      Deadline_Date TEXT,
      Completion_Date TEXT,
      Status TEXT NOT NULL DEFAULT 'pending',
      FOREIGN KEY (Category_ID) REFERENCES Categories(ID) ON DELETE CASCADE
    )
  `);

  // Phase 2: many-to-many Task↔Tag. Tasks.Category_ID stays as the "primary"
  // tag (preserves NOT NULL + existing log joins); Task_Tags holds the FULL set
  // (including the primary). Every task has >=1 tag.
  await d.execute(`
    CREATE TABLE IF NOT EXISTS Task_Tags (
      Task_ID INTEGER NOT NULL,
      Tag_ID INTEGER NOT NULL,
      PRIMARY KEY (Task_ID, Tag_ID),
      FOREIGN KEY (Task_ID) REFERENCES Tasks(ID) ON DELETE CASCADE,
      FOREIGN KEY (Tag_ID) REFERENCES Categories(ID) ON DELETE CASCADE
    )
  `);
  await d.execute("CREATE INDEX IF NOT EXISTS idx_tasktags_task ON Task_Tags(Task_ID)");
  await d.execute("CREATE INDEX IF NOT EXISTS idx_tasktags_tag ON Task_Tags(Tag_ID)");
  // Backfill primary category into Task_Tags. Idempotent (OR IGNORE), cheap.
  await d.execute("INSERT OR IGNORE INTO Task_Tags (Task_ID, Tag_ID) SELECT ID, Category_ID FROM Tasks WHERE Category_ID IS NOT NULL");

  await d.execute(`
    CREATE TABLE IF NOT EXISTS Notes (
      ID INTEGER PRIMARY KEY AUTOINCREMENT,
      Title TEXT NOT NULL DEFAULT 'Untitled',
      Content TEXT NOT NULL
    )
  `);

  // Pre-v5 databases.
  await addColumn("Notes", "Title", "TEXT NOT NULL DEFAULT 'Untitled'");

  await d.execute(`
    CREATE TABLE IF NOT EXISTS Note_Task_Tags (
      Note_ID INTEGER NOT NULL,
      Task_ID INTEGER NOT NULL,
      PRIMARY KEY (Note_ID, Task_ID),
      FOREIGN KEY (Note_ID) REFERENCES Notes(ID) ON DELETE CASCADE,
      FOREIGN KEY (Task_ID) REFERENCES Tasks(ID) ON DELETE CASCADE
    )
  `);

  await d.execute(`
    CREATE TABLE IF NOT EXISTS Logs (
      ID INTEGER PRIMARY KEY AUTOINCREMENT,
      Timestamp TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      Action_Type TEXT NOT NULL,
      Detail TEXT NOT NULL
    )
  `);

  // Phase 2: richer Logs columns so the Activity Log can deep-link back to the
  // entity it describes.
  await addColumn("Logs", "Entity_Type", "TEXT");
  await addColumn("Logs", "Entity_ID", "INTEGER");

  // Phase 4: manual drag-reorder needs a persisted sort key on Tasks + Notes.
  // Backfill Position=ID so existing rows keep their current (ID) order until the user drags.
  for (const tbl of ["Tasks", "Notes"]) {
    await addColumn(tbl, "Position", "INTEGER");
    await d.execute(`UPDATE ${tbl} SET Position = ID WHERE Position IS NULL`);
  }

  // v0.3: optional per-task reminder day.
  await addColumn("Tasks", "Reminder_Date", "TEXT");

  // v0.4: repeating tasks. Repeat_From points at the occurrence this one follows.
  await addColumn("Tasks", "Repeat", "TEXT");
  await addColumn("Tasks", "Repeat_From", "INTEGER REFERENCES Tasks(ID) ON DELETE SET NULL");

  // v0.5.2: notes that are put away.
  await addColumn("Notes", "Archived", "INTEGER NOT NULL DEFAULT 0");

  // v0.5.3: the reminder day that was shown, so it is never shown twice. The daily summary has had those until its last day.
  // Together: with the column there, the next start would leave out the second.
  if (await lacks("Tasks", "Reminded_Date")) await allOrNothing([
    ["ALTER TABLE Tasks ADD COLUMN Reminded_Date TEXT", []],
    ["UPDATE Tasks SET Reminded_Date = Reminder_Date WHERE Reminder_Date <= ?1", [localStorage.getItem(LAST_SUMMARY)]],
  ]);

  // Phase 2: indexes for the new read paths (calendar sync, bidirectional links,
  // category cascade, and reverse-chronological log reads).
  await d.execute("CREATE INDEX IF NOT EXISTS idx_ntt_task ON Note_Task_Tags(Task_ID)");
  await d.execute("CREATE INDEX IF NOT EXISTS idx_ntt_note ON Note_Task_Tags(Note_ID)");
  await d.execute("CREATE INDEX IF NOT EXISTS idx_tasks_cat ON Tasks(Category_ID)");
  await d.execute("CREATE INDEX IF NOT EXISTS idx_tasks_comp ON Tasks(Completion_Date)");
  await d.execute("CREATE INDEX IF NOT EXISTS idx_tasks_dead ON Tasks(Deadline_Date)");
  await d.execute("CREATE INDEX IF NOT EXISTS idx_logs_ts ON Logs(Timestamp DESC)");

  await d.execute(`PRAGMA user_version = ${SCHEMA}`);
}

/** Mark the database as "seeded" so older builds that DID insert placeholder
 *  rows can't re-seed on upgrade. Vellum ships a truly blank slate. */
export async function markSeeded(): Promise<void> {
  localStorage.setItem("vellum_seeded", "true");
}

/** Fetch all tasks with category name. A new one has no Position until the next start: then it gets its ID, so it counts as that here too. */
export async function fetchTasks(): Promise<Task[]> {
  const d = await getDb();
  // Aggregate ALL tags per task from Task_Tags. \x1f (unit separator) avoids
  // clashing with commas in tag names. group_concat order is unspecified in
  // SQLite, so we surface the primary (Category_ID → Primary_Name) separately
  // and float it to the front in JS. (A correlated ORDER BY referencing the
  // outer Tasks.Category_ID inside the aggregate subquery is rejected by SQLite.)
  const rows = await d.select<
    {
      ID: number;
      Title: string;
      Primary_Name: string;
      Tags: string | null;
      Status: string;
      Completion_Date: string | null;
      Deadline_Date: string | null;
      Reminder_Date: string | null;
      Repeat: string | null;
      Repeat_From: number | null;
      Reminded_Date: string | null;
    }[]
  >(
    `SELECT Tasks.ID, Tasks.Title, Tasks.Status, Tasks.Completion_Date, Tasks.Deadline_Date, Tasks.Reminder_Date, Tasks.Repeat, Tasks.Repeat_From, Tasks.Reminded_Date,
            PC.Name AS Primary_Name,
            (SELECT group_concat(C.Name, char(31))
               FROM Task_Tags TT JOIN Categories C ON TT.Tag_ID = C.ID
              WHERE TT.Task_ID = Tasks.ID) AS Tags
     FROM Tasks
     JOIN Categories PC ON Tasks.Category_ID = PC.ID
     ORDER BY COALESCE(Tasks.Position, Tasks.ID), Tasks.ID`
  );
  return rows.map((r) => {
    const raw = r.Tags ? r.Tags.split("\x1f") : [];
    // Primary first; fall back to the primary name if Task_Tags is somehow empty.
    const tags = raw.includes(r.Primary_Name)
      ? [r.Primary_Name, ...raw.filter((t) => t !== r.Primary_Name)]
      : raw.length > 0 ? raw : [r.Primary_Name];
    return {
      id: `t${r.ID}`,
      text: r.Title,
      tags,
      completed: r.Status === "completed",
      completionDate: r.Completion_Date || undefined,
      deadlineDate: r.Deadline_Date || undefined,
      reminderDate: r.Reminder_Date || undefined,
      repeat: r.Repeat || undefined,
      repeatFrom: r.Repeat_From === null ? undefined : `t${r.Repeat_From}`,
      reminded: r.Reminded_Date || undefined,
    };
  });
}

/** Get a category's ID, creating it if missing. */
async function getOrCreateCategoryId(d: Database, name: string): Promise<number> {
  const rows = await d.select<{ ID: number }[]>(
    "SELECT ID FROM Categories WHERE Name = ?1",
    [name]
  );
  if (rows.length > 0) return rows[0].ID;
  const result = await d.execute("INSERT INTO Categories (Name) VALUES (?1)", [name]);
  return result.lastInsertId as number;
}

/** Creates the category if missing. */
const addTag = (name: string): Statement => ["INSERT INTO Categories (Name) SELECT ?1 WHERE NOT EXISTS (SELECT 1 FROM Categories WHERE Name = ?1)", [name]];

/** Fetch all notes */
export async function fetchNotes(): Promise<Note[]> {
  const d = await getDb();
  const rows = await d.select<{ ID: number; Title: string; Content: string; Archived: number }[]>(
    "SELECT ID, Title, Content, Archived FROM Notes ORDER BY COALESCE(Position, ID), ID"
  );
  return rows.map((r) => ({
    id: `n${r.ID}`,
    title: r.Title,
    text: r.Content,
    archived: r.Archived === 1,
  }));
}

/** Put a note into the archive, or take it out again */
export async function setNoteArchivedDb(noteId: number, archived: boolean): Promise<void> {
  const d = await getDb();
  await d.execute("UPDATE Notes SET Archived = ?1 WHERE ID = ?2", [archived ? 1 : 0, noteId]);
}

/** Fetch all note-task link pairs */
export async function fetchNoteTaskLinks(): Promise<
  { noteId: string; taskId: string }[]
> {
  const d = await getDb();
  const rows = await d.select<{ Note_ID: number; Task_ID: number }[]>(
    "SELECT Note_ID, Task_ID FROM Note_Task_Tags"
  );
  return rows.map((r) => ({
    noteId: `n${r.Note_ID}`,
    taskId: `t${r.Task_ID}`,
  }));
}

/**
 * Fetch tasks that have a date match (for calendar popover).
 * "completion" = finished on time (or no deadline); "late" = finished after
 * the deadline, so the two never list the same task.
 */
export async function fetchTaskTitlesByDate(
  date: string,
  type: "completion" | "late" | "deadline"
): Promise<string[]> {
  const d = await getDb();
  const column = type === "deadline" ? "Deadline_Date" : "Completion_Date";
  // A completed task's deadline is resolved: it shows under "Completed" only,
  // matching the calendar dots (a done task never also counts as a deadline).
  const extra =
    type === "deadline"
      ? "AND Status <> 'completed'"
      : type === "late"
      ? "AND Deadline_Date IS NOT NULL AND Completion_Date > Deadline_Date"
      : "AND (Deadline_Date IS NULL OR Completion_Date <= Deadline_Date)";
  const rows = await d.select<{ Title: string; Deadline_Date: string | null }[]>(
    `SELECT Title, Deadline_Date FROM Tasks WHERE ${column} = ?1 ${extra}`,
    [date]
  );
  // A late task also tells when it should have been finished.
  return rows.map((r) => (type === "late" && r.Deadline_Date ? lateItemLabel(r.Title, r.Deadline_Date) : r.Title));
}

/** Get all unique category names (tags) */
export async function fetchAllTags(): Promise<string[]> {
  const d = await getDb();
  const rows = await d.select<{ Name: string }[]>(
    "SELECT Name FROM Categories ORDER BY Name"
  );
  return rows.map((r) => r.Name);
}

/**
 * Create a new task with >=1 tag and optional deadline. tags[0] becomes the
 * primary (Category_ID); ALL tags are mirrored into Task_Tags.
 * Returns the generated task ID, or undefined if the task is stored but its ID could not be read.
 */
export async function createTask(
  title: string,
  tags: string[],
  deadlineDate?: string,
  reminderDate?: string,
  repeat?: string
): Promise<{ taskId: number | undefined }> {
  const d = await getDb();
  const cleanTags = Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)));
  if (cleanTags.length === 0) cleanTags.push("General");

  await allOrNothing([
    ...cleanTags.map(addTag),
    [
      "INSERT INTO Tasks (Category_ID, Title, Status, Deadline_Date, Reminder_Date, Repeat) SELECT ID, ?2, 'pending', ?3, ?4, ?5 FROM Categories WHERE Name = ?1",
      [cleanTags[0], title, deadlineDate || null, reminderDate || null, repeat || null],
    ],
    // Mirror every tag (incl. primary) into Task_Tags. The new task has the highest ID.
    ...cleanTags.map((name): Statement => ["INSERT INTO Task_Tags (Task_ID, Tag_ID) SELECT (SELECT MAX(ID) FROM Tasks), ID FROM Categories WHERE Name = ?1", [name]]),
  ]);

  const lastRows = await d.select<{ ID: number }[]>("SELECT MAX(ID) as ID FROM Tasks WHERE Title = ?1", [title]).catch(() => []);
  await logAction("TASK_CREATED", `Created task: "${title}" in [${cleanTags.join(", ")}]`);
  return { taskId: lastRows[0]?.ID };
}

/** Add a single tag to a task (creates the category if missing). */
export async function addTaskTag(taskId: number, tagName: string): Promise<void> {
  const d = await getDb();
  const catId = await getOrCreateCategoryId(d, tagName.trim());
  await d.execute("INSERT OR IGNORE INTO Task_Tags (Task_ID, Tag_ID) VALUES (?1, ?2)", [taskId, catId]);
  await logAction("TASK_EDITED", `Tagged task #${taskId} with [${tagName}]`);
}

/** Remove a tag from a task. Refuses to drop the last tag; repoints the primary
 *  (Category_ID) to a surviving tag if the removed one was primary. */
export async function removeTaskTag(taskId: number, tagName: string): Promise<void> {
  const d = await getDb();
  const rows = await d.select<{ ID: number }[]>("SELECT ID FROM Categories WHERE Name = ?1", [tagName]);
  if (rows.length === 0) return;
  const tagId = rows[0].ID;

  const remaining = await d.select<{ Tag_ID: number }[]>(
    "SELECT Tag_ID FROM Task_Tags WHERE Task_ID = ?1 AND Tag_ID != ?2",
    [taskId, tagId]
  );
  if (remaining.length === 0) return; // never leave a task tag-less

  await d.execute("DELETE FROM Task_Tags WHERE Task_ID = ?1 AND Tag_ID = ?2", [taskId, tagId]);
  // If we removed the primary, repoint Category_ID to a survivor.
  await d.execute(
    "UPDATE Tasks SET Category_ID = ?1 WHERE ID = ?2 AND Category_ID = ?3",
    [remaining[0].Tag_ID, taskId, tagId]
  );
  await logAction("TASK_EDITED", `Removed tag [${tagName}] from task #${taskId}`);
}

/** Update task title (inline edit) */
export async function updateTaskTitle(
  taskId: number,
  newTitle: string
): Promise<void> {
  const d = await getDb();
  await d.execute("UPDATE Tasks SET Title = ?1 WHERE ID = ?2", [
    newTitle,
    taskId,
  ]);
  await logAction("TASK_EDITED", `Renamed task to: "${newTitle}"`);
}

/** This reminder day of the task was shown. */
export async function setReminded(taskId: number, day: string): Promise<void> {
  const d = await getDb();
  await d.execute("UPDATE Tasks SET Reminded_Date = ?2 WHERE ID = ?1 AND Reminder_Date = ?2", [taskId, day]);
}

/** Full update of a task's title, tag set, and/or deadline. tags[0] = primary;
 *  Task_Tags is replaced with the new set. */
export async function updateTaskFull(
  taskId: number,
  title: string,
  tags: string[],
  deadlineDate?: string,
  reminderDate?: string,
  repeat?: string
): Promise<void> {
  const cleanTags = Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)));
  if (cleanTags.length === 0) cleanTags.push("General");

  await allOrNothing([
    ...cleanTags.map(addTag),
    [
      "UPDATE Tasks SET Title = ?1, Category_ID = (SELECT ID FROM Categories WHERE Name = ?2), Deadline_Date = ?3, Reminder_Date = ?4, Repeat = ?6, Reminded_Date = CASE WHEN Reminder_Date = ?4 THEN Reminded_Date END WHERE ID = ?5",
      [title, cleanTags[0], deadlineDate || null, reminderDate || null, taskId, repeat || null],
    ],
    // Replace the tag set.
    ["DELETE FROM Task_Tags WHERE Task_ID = ?1", [taskId]],
    ...cleanTags.map((name): Statement => ["INSERT INTO Task_Tags (Task_ID, Tag_ID) SELECT ?1, ID FROM Categories WHERE Name = ?2", [taskId, name]]),
  ]);
  // Logging is owned by the mutate() wrapper in the store.
}

/** Update note title */
export async function updateNoteTitle(
  noteId: number,
  newTitle: string
): Promise<void> {
  const d = await getDb();
  await d.execute("UPDATE Notes SET Title = ?1 WHERE ID = ?2", [
    newTitle,
    noteId,
  ]);
}

/** Update note content */
export async function updateNoteContent(
  noteId: number,
  content: string
): Promise<void> {
  const d = await getDb();
  await d.execute("UPDATE Notes SET Content = ?1 WHERE ID = ?2", [
    content,
    noteId,
  ]);
}

/** Update both at once */
export async function updateNote(noteId: number, title: string, content: string): Promise<void> {
  const d = await getDb();
  await d.execute("UPDATE Notes SET Title = ?1, Content = ?2 WHERE ID = ?3", [title, content, noteId]);
}

/** The repeating task's row as undo and "add the next one" need it. */
type RepeatRow = { Title: string; Deadline_Date: string | null; Reminder_Date: string | null; Completion_Date: string | null; Repeat: string | null };

/**
 * What adds the next occurrence of a repeating task, with its tags and note links.
 * A reminder of its own up to the day `over` is not made up for: it was over before the task was there.
 */
function nextOccurrence(taskId: number, row: RepeatRow, today: string, over: string): Statement[] {
  if (!row.Repeat || !row.Deadline_Date) return [];
  const due = nextDue(row.Repeat, row.Deadline_Date, today);
  const reminder = shiftReminder(row.Reminder_Date ?? undefined, row.Deadline_Date, due);
  const added = "(SELECT MAX(ID) FROM Tasks WHERE Repeat_From = ?1)";
  return [
    [
      `INSERT INTO Tasks (Category_ID, Title, Status, Deadline_Date, Reminder_Date, Position, Repeat, Repeat_From, Reminded_Date)
       SELECT Category_ID, Title, 'pending', ?2, ?3, COALESCE(Position, ID), Repeat, ID, ?4 FROM Tasks WHERE ID = ?1`,
      [taskId, due, reminder ?? null, reminder && reminder <= over ? reminder : null],
    ],
    [`INSERT INTO Task_Tags (Task_ID, Tag_ID) SELECT ${added}, Tag_ID FROM Task_Tags WHERE Task_ID = ?1`, [taskId]],
    [`INSERT INTO Note_Task_Tags (Note_ID, Task_ID) SELECT Note_ID, ${added} FROM Note_Task_Tags WHERE Task_ID = ?1`, [taskId]],
  ];
}

/**
 * The next occurrence that reopening takes back: its ID, unless the user has changed it.
 * Position doesn't count as a change, every drag rewrites it.
 */
async function untouchedNext(d: Database, taskId: number, row: RepeatRow): Promise<number | undefined> {
  if (!row.Repeat || !row.Deadline_Date || !row.Completion_Date) return undefined;
  const due = nextDue(row.Repeat, row.Deadline_Date, row.Completion_Date);
  const reminder = shiftReminder(row.Reminder_Date ?? undefined, row.Deadline_Date, due);
  const found = await d.select<{ ID: number }[]>(
    `SELECT ID FROM Tasks WHERE Repeat_From = ?1 AND Status = 'pending'
        AND Title = ?2 AND Repeat = ?3 AND Deadline_Date = ?4 AND Reminder_Date IS ?5`,
    [taskId, row.Title, row.Repeat, due, reminder ?? null]
  );
  if (found.length === 0) return undefined;
  const nextId = found[0].ID;
  for (const [table, column] of [["Task_Tags", "Tag_ID"], ["Note_Task_Tags", "Note_ID"]]) {
    const ids = async (id: number) =>
      (await d.select<{ v: number }[]>(`SELECT ${column} AS v FROM ${table} WHERE Task_ID = ?1 ORDER BY v`, [id])).map((r) => r.v).join();
    if ((await ids(taskId)) !== (await ids(nextId))) return undefined;
  }
  return nextId;
}

/**
 * Finish or reopen a task on local day `today`. Finishing a repeating task adds
 * the next one (`added`); reopening takes an untouched one back (`removedId`).
 * `over`: the last day whose reminder time is over.
 */
export async function toggleTaskCompletion(
  taskId: number,
  currentlyCompleted: boolean,
  today: string,
  over = ""
): Promise<{ added?: Task; removedId?: string }> {
  const d = await getDb();
  const rows = await d.select<(RepeatRow & { Category_Name: string; Followed: number })[]>(
    `SELECT EXISTS (SELECT 1 FROM Tasks AS Next WHERE Next.Repeat_From = Tasks.ID) AS Followed, Tasks.Title, Tasks.Deadline_Date, Tasks.Reminder_Date, Tasks.Completion_Date, Tasks.Repeat, Categories.Name AS Category_Name
       FROM Tasks JOIN Categories ON Tasks.Category_ID = Categories.ID WHERE Tasks.ID = ?1`,
    [taskId]
  );
  if (rows.length === 0) return {};
  const row = rows[0];
  const name = `task: "${row.Title}" in [${row.Category_Name}]`;

  if (currentlyCompleted) {
    const removed = await untouchedNext(d, taskId, row);
    await allOrNothing([
      ["UPDATE Tasks SET Status = 'pending', Completion_Date = NULL WHERE ID = ?1", [taskId]],
      ...(removed === undefined ? [] : [["DELETE FROM Tasks WHERE ID = ?1", [removed]] as Statement]),
    ]);
    await logAction("TASK_REOPENED", `Reopened ${name}`);
    return { added: undefined, removedId: removed === undefined ? undefined : `t${removed}` };
  }

  // A task never gets two next ones.
  const next = row.Followed ? [] : nextOccurrence(taskId, row, today, over);
  await allOrNothing([...next, ["UPDATE Tasks SET Status = 'completed', Completion_Date = ?2 WHERE ID = ?1", [taskId, today]]]);
  const added = next.length > 0 ? (await fetchTasks()).find((t) => t.repeatFrom === `t${taskId}`) : undefined;
  await logAction("TASK_COMPLETED", `Completed ${name}${added ? ` · next ${added.deadlineDate}` : ""}`);
  return { added, removedId: undefined };
}

/** Link a note to a task */
export async function linkNoteToTask(
  noteId: number,
  taskId: number
): Promise<void> {
  const d = await getDb();
  await d.execute(
    "INSERT OR IGNORE INTO Note_Task_Tags (Note_ID, Task_ID) VALUES (?1, ?2)",
    [noteId, taskId]
  );
  await logAction("NOTE_LINKED", d.select<{ Note: string; Task: string }[]>("SELECT Notes.Title AS Note, Tasks.Title AS Task FROM Notes, Tasks WHERE Notes.ID = ?1 AND Tasks.ID = ?2", [noteId, taskId])
    .then(([row]) => `Linked note: "${row.Note}" to "${row.Task}"`));
}

/** Unlink a note from a task */
export async function unlinkNoteFromTask(
  noteId: number,
  taskId: number
): Promise<void> {
  const d = await getDb();
  await d.execute(
    "DELETE FROM Note_Task_Tags WHERE Note_ID = ?1 AND Task_ID = ?2",
    [noteId, taskId]
  );
}

/**
 * Link a note to ALL tasks within a tag (category).
 * Does NOT clear existing links — supports one-to-many.
 */
export async function linkNoteToTag(
  noteId: number,
  tagName: string
): Promise<void> {
  const d = await getDb();
  // Through Task_Tags: Tasks.Category_ID is only the first tag of a task.
  const { rowsAffected: linkedCount } = await d.execute(
    `INSERT OR IGNORE INTO Note_Task_Tags (Note_ID, Task_ID)
     SELECT ?1, Task_Tags.Task_ID FROM Task_Tags JOIN Categories ON Task_Tags.Tag_ID = Categories.ID WHERE Categories.Name = ?2`,
    [noteId, tagName]
  );
  if (linkedCount > 0) {
    await logAction("NOTE_LINKED", d.select<{ Title: string }[]>("SELECT Title FROM Notes WHERE ID = ?1", [noteId])
      .then(([row]) => `Linked note: "${row.Title}" to ${linkedCount} ${linkedCount === 1 ? "task" : "tasks"} with the tag "${tagName}"`));
  }
}

/** Unlink a note from all tasks with a tag */
export async function unlinkNoteFromTag(noteId: number, tagName: string): Promise<void> {
  const d = await getDb();
  await d.execute(
    `DELETE FROM Note_Task_Tags WHERE Note_ID = ?1 AND Task_ID IN (
       SELECT Task_Tags.Task_ID FROM Task_Tags JOIN Categories ON Task_Tags.Tag_ID = Categories.ID WHERE Categories.Name = ?2)`,
    [noteId, tagName]
  );
}

/** Rename a category */
export async function renameCategory(
  categoryId: number,
  newName: string
): Promise<void> {
  const d = await getDb();
  await d.execute("UPDATE Categories SET Name = ?1 WHERE ID = ?2", [
    newName,
    categoryId,
  ]);
  await logAction("CATEGORY_RENAMED", `Renamed category to: "${newName}"`);
}

/**
 * Delete a tag, with the tasks that have no other (and, through ON DELETE CASCADE,
 * their links). Returns what puts the tag back on its tasks, and each of those tasks.
 * Logging is owned by the mutate() wrapper in the store (emitted exactly once).
 */
export async function deleteCategory(name: string): Promise<{ id: number | null; tag: Statement[]; tasks: Map<number, Statement[]> }> {
  const d = await getDb();
  const [row] = await d.select<{ ID: number }[]>("SELECT ID FROM Categories WHERE Name = ?1", [name]);
  if (!row) return { id: null, tag: [], tasks: new Map() };
  const has = await d.select<{ ID: number; Main: number; Others: number }[]>(
    `SELECT ID, Category_ID = ?1 AS Main, EXISTS (SELECT 1 FROM Task_Tags WHERE Task_ID = Tasks.ID AND Tag_ID != ?1) AS Others
     FROM Tasks WHERE Category_ID = ?1 OR ID IN (SELECT Task_ID FROM Task_Tags WHERE Tag_ID = ?1) ORDER BY ID`, [row.ID]);
  const tasks = new Map<number, Statement[]>();
  for (const t of has) if (!t.Others) tasks.set(t.ID, await taskBack(d, t.ID));
  await allOrNothing([
    // A task with another tag gets that as its main one first, or it would be deleted too.
    [`UPDATE Tasks SET Category_ID = (SELECT Tag_ID FROM Task_Tags WHERE Task_ID = Tasks.ID AND Tag_ID != ?1 ORDER BY Tag_ID LIMIT 1)
      WHERE Category_ID = ?1 AND EXISTS (SELECT 1 FROM Task_Tags WHERE Task_ID = Tasks.ID AND Tag_ID != ?1)`, [row.ID]],
    ["DELETE FROM Categories WHERE ID = ?1", [row.ID]],
  ]);
  return {
    id: row.ID,
    tag: [
      tagBack(row.ID, name),
      ...has.filter((t) => t.Others).flatMap((t): Statement[] => [
        [`INSERT OR IGNORE INTO Task_Tags (Task_ID, Tag_ID) SELECT ID, ${tagId("?2", "?3")} FROM Tasks WHERE ID = ?1`, [t.ID, row.ID, name]],
        ...(t.Main ? [[`UPDATE Tasks SET Category_ID = ${tagId("?2", "?3")} WHERE ID = ?1`, [t.ID, row.ID, name]] as Statement] : []),
      ]),
    ],
    tasks,
  };
}

/** Create a new category. Returns the generated ID. */
export async function createCategory(
  name: string
): Promise<{ catId: number }> {
  const d = await getDb();
  const result = await d.execute("INSERT INTO Categories (Name) VALUES (?1)", [
    name,
  ]);
  const catId = result.lastInsertId as number;
  await logAction("CATEGORY_CREATED", `Created category: "${name}"`);
  return { catId };
}

type Row = Record<string, string | number | null>;
/** Does another task already follow the one this row followed? */
const followed = (row: Row) => `EXISTS (SELECT 1 FROM Tasks WHERE Repeat_From = ${Number(row.Repeat_From ?? -1)})`;
/** Puts a deleted row back with every column it had. `sql` says how a column gets its value, if not as it was. */
function insertRow(table: string, row: Row, sql: Record<string, (value: string) => string> = {}, ...more: string[]): Statement {
  const columns = Object.keys(row);
  const values = columns.map((c, i) => sql[c]?.(`?${i + 1}`) ?? `?${i + 1}`);
  // OR IGNORE: it is there already when only reading it back failed.
  return [`INSERT OR IGNORE INTO ${table} (${columns.join(", ")}) VALUES (${values.join(", ")})`, [...Object.values(row), ...more]];
}
/** Its tag may have been renamed since, or be another row with that name. */
const tagId = (id: string, name: string) => `(SELECT ID FROM Categories WHERE ID = ${id} OR Name = ${name} ORDER BY ID = ${id} DESC LIMIT 1)`;

const tagBack = (id: number, name: string): Statement =>
  ["INSERT INTO Categories (ID, Name) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM Categories WHERE ID = ?1 OR Name = ?2)", [id, name]];

/** What puts this task back once it is deleted. */
async function taskBack(d: Database, taskId: number): Promise<Statement[]> {
  const [row] = await d.select<Row[]>("SELECT * FROM Tasks WHERE ID = ?1", [taskId]);
  const tags = await d.select<{ ID: number; Name: string }[]>("SELECT ID, Name FROM Categories WHERE ID IN (SELECT Tag_ID FROM Task_Tags WHERE Task_ID = ?1)", [taskId]);
  const followers = await d.select<{ ID: number }[]>("SELECT ID FROM Tasks WHERE Repeat_From = ?1", [taskId]);
  if (!row) return [];
  return [
    ...tags.map((t) => tagBack(t.ID, t.Name)),
    insertRow("Tasks", row, {
      Category_ID: (id) => tagId(id, `?${Object.keys(row).length + 1}`),
      Repeat_From: (id) => `(SELECT ID FROM Tasks WHERE ID = ${id} AND NOT ${followed(row)})`,
      // The task it followed may have been finished again since: only its newer next one goes on repeating.
      Repeat: (value) => `CASE WHEN ${followed(row)} THEN NULL ELSE ${value} END`,
    }, tags.find((t) => t.ID === row.Category_ID)?.Name ?? ""),
    ...tags.map((t): Statement => [`INSERT OR IGNORE INTO Task_Tags (Task_ID, Tag_ID) VALUES (?1, ${tagId("?2", "?3")})`, [taskId, t.ID, t.Name]]),
    ...followers.map((f): Statement => ["UPDATE Tasks SET Repeat_From = ?1 WHERE ID = ?2", [taskId, f.ID]]),
  ];
}

/** Delete a task by ID. Returns what puts it back, for undoDelete. The store writes the log: it has the task. */
export async function deleteTask(taskId: number): Promise<Statement[]> {
  const d = await getDb();
  const back = await taskBack(d, taskId);
  await d.execute("DELETE FROM Tasks WHERE ID = ?1", [taskId]);
  return back;
}

/** Delete a note by ID. Returns what puts it back, for undoDelete, with `latest`: the last text may not be stored yet. */
export async function deleteNote(noteId: number, latest?: { title: string; text: string }): Promise<Statement[]> {
  const d = await getDb();
  const [row] = await d.select<Row[]>("SELECT * FROM Notes WHERE ID = ?1", [noteId]);
  await d.execute("DELETE FROM Notes WHERE ID = ?1", [noteId]);
  return row ? [insertRow("Notes", { ...row, ...(latest && { Title: latest.title, Content: latest.text }) })] : [];
}

/** Put back what was deleted, and those of its links whose other end is there. */
export async function undoDelete(rows: Statement[], links: { noteId: number; taskId: number }[]): Promise<void> {
  await allOrNothing([
    ...rows,
    ...links.map((l): Statement => ["INSERT OR IGNORE INTO Note_Task_Tags (Note_ID, Task_ID) SELECT Notes.ID, Tasks.ID FROM Notes, Tasks WHERE Notes.ID = ?1 AND Tasks.ID = ?2", [l.noteId, l.taskId]]),
  ]);
}

/**
 * Create a new note.
 * Returns the generated note ID.
 */
export async function createNote(
  title: string,
  content: string
): Promise<{ noteId: number }> {
  const d = await getDb();
  const result = await d.execute(
    "INSERT INTO Notes (Title, Content) VALUES (?1, ?2)",
    [title, content]
  );
  const noteId = result.lastInsertId as number;
  await logAction("NOTE_CREATED", `Created note: "${title}"`);
  return { noteId };
}

type LogRow = { ID: number; Timestamp: string; Action_Type: string; Detail: string };
const logEntry = (r: LogRow): LogEntry => ({ id: r.ID, timestamp: r.Timestamp, actionType: r.Action_Type, detail: r.Detail });

/** The newest lines of the log, and whether there are older ones. */
export async function fetchLogs(limit: number): Promise<{ logs: LogEntry[]; older: boolean }> {
  const d = await getDb();
  const rows = await d.select<LogRow[]>("SELECT ID, Timestamp, Action_Type, Detail FROM Logs ORDER BY ID DESC LIMIT ?1", [limit + 1]);
  return { logs: rows.slice(0, limit).map(logEntry), older: rows.length > limit };
}

/** The focus sessions finished on this day. */
export async function fetchFocusLog(day: string): Promise<LogEntry[]> {
  const d = await getDb();
  const rows = await d.select<LogRow[]>(
    "SELECT ID, Timestamp, Action_Type, Detail FROM Logs WHERE Timestamp BETWEEN ?1 AND ?1 || ' 23:59:59' AND Action_Type = 'FOCUS_COMPLETED' ORDER BY ID DESC", [day]);
  return rows.map(logEntry);
}

/** Factory reset: delete all data from all tables. If it fails nothing has changed. */
export async function factoryReset(): Promise<void> {
  await allOrNothing(EMPTY_ALL);
  // Keep `vellum_seeded` set so markSeeded() does NOT repopulate placeholders
  // on the next launch — true blank slate.
  localStorage.setItem("vellum_seeded", "true");
  // Re-trigger onboarding (95% centered window + default widget layout) on the
  // NEXT launch — user explicitly asked for a full re-init after factory reset.
  localStorage.removeItem("vellum_first_open");
  // Draft text and the reminder marker belong to the data being deleted.
  localStorage.removeItem("vellum_note_draft");
  localStorage.removeItem(LAST_SUMMARY);
  localStorage.removeItem("is_fake_maximized");
}

/** One drag after the other, so the last one is what stays. */
let dragged: Promise<void> = Promise.resolve();
/** Persist a manual drag order: Position = index in the given id list. */
function storeOrder(table: "Tasks" | "Notes", orderedIds: number[]): Promise<void> {
  const stored = dragged.then(() => allOrNothing(orderedIds.map((id, i): Statement => [`UPDATE ${table} SET Position = ?1 WHERE ID = ?2`, [i, id]])));
  dragged = stored.catch(() => {});
  return stored;
}
export const reorderTasksDb = (orderedIds: number[]): Promise<void> => storeOrder("Tasks", orderedIds);
export const reorderNotesDb = (orderedIds: number[]): Promise<void> => storeOrder("Notes", orderedIds);

/** Log an action. Best effort: what it is about is stored already, and must not look as if it failed. */
export async function logAction(
  actionType: string,
  detail: string | Promise<string>
): Promise<void> {
  try {
    const text = await detail;
    const d = await getDb();
    await d.execute(
      "INSERT INTO Logs (Action_Type, Detail) VALUES (?1, ?2)",
      [actionType, text]
    );
  } catch (err) {
    console.error("Writing to the log failed:", err);
  }
}

/** The text of a note went from so many characters to so many. Every pause in typing saves it, so what
 *  comes within ten minutes of a line about that note goes into it. Best effort, like every line. */
export async function logNoteEdit(noteId: number, title: string, from: number, to: number): Promise<void> {
  const line = (start: number) => `Edited note: "${title}" · ${to >= start ? "+" : "−"}${Math.abs(to - start)} chars (${start} → ${to})`;
  try {
    const d = await getDb();
    const [last] = await d.select<{ ID: number; Detail: string }[]>(
      `SELECT ID, Detail FROM Logs WHERE Timestamp BETWEEN datetime('now', 'localtime', '-10 minutes') AND datetime('now', 'localtime')
          AND Action_Type = 'NOTE_EDITED' AND Entity_Type = 'note' AND Entity_ID = ?1 ORDER BY ID DESC LIMIT 1`, [noteId]);
    const start = /\((\d+) → \d+\)$/.exec(last?.Detail ?? "");
    if (start) await d.execute("UPDATE Logs SET Detail = ?2 WHERE ID = ?1", [last.ID, line(Number(start[1]))]);
    else await d.execute("INSERT INTO Logs (Action_Type, Detail, Entity_Type, Entity_ID) VALUES ('NOTE_EDITED', ?1, 'note', ?2)", [line(from), noteId]);
  } catch (err) {
    console.error("Writing to the log failed:", err);
  }
}

/** What a backup holds of each table: its name, columns and order. Also the order of an import: a row comes after what it points at. */
const DUMP: Record<keyof BackupTables, [table: string, columns: string, order: string]> = {
  categories: ["Categories", "ID, Name", "ID"],
  tasks: ["Tasks", "ID, Category_ID, Title, Deadline_Date, Completion_Date, Reminder_Date, Status, Position, Repeat, Repeat_From, Reminded_Date", "ID"],
  taskTags: ["Task_Tags", "Task_ID, Tag_ID", "Task_ID, Tag_ID"],
  notes: ["Notes", "ID, Title, Content, Position, Archived", "ID"],
  noteTaskTags: ["Note_Task_Tags", "Note_ID, Task_ID", "Note_ID, Task_ID"],
  logs: ["Logs", "Timestamp, Action_Type, Detail, Entity_Type, Entity_ID", "ID"],
};

/** Snapshot every table verbatim (IDs included) for a JSON backup. */
export async function dumpTables(): Promise<BackupTables> {
  const d = await getDb();
  // One statement, so all of it is from one moment: a task that is added meanwhile is in every table or in none.
  const parts = Object.entries(DUMP).map(([key, [table, columns, order]]) => {
    const pairs = columns.split(", ").map((c) => `'${c}', ${c}`).join(", ");
    return `(SELECT json_group_array(json_object(${pairs})) FROM (SELECT * FROM ${table} ORDER BY ${order})) AS ${key}`;
  });
  const [row] = await d.select<Record<keyof BackupTables, string>[]>(`SELECT ${parts.join(", ")}`);
  return Object.fromEntries(Object.entries(row).map(([key, json]) => [key, JSON.parse(json)])) as unknown as BackupTables;
}

/**
 * Replace ALL data with a backup, keeping IDs so links stay valid. If it fails
 * nothing has changed. Caller must have run `parseBackup` first (nothing is validated here).
 */
export async function replaceAllTables(b: BackupTables): Promise<void> {
  await allOrNothing([
    ...EMPTY_ALL,
    ...(Object.keys(DUMP) as (keyof BackupTables)[]).flatMap((key) => {
      const [table, list] = DUMP[key];
      const columns = list.split(", ");
      const sql = `INSERT INTO ${table} (${list}) VALUES (${columns.map((_, i) => `?${i + 1}`).join(", ")})`;
      const rows = b[key] as Row[];
      // By ID, so a task exists before the one that follows it points at it.
      return (key === "tasks" ? [...rows].sort((x, y) => Number(x.ID) - Number(y.ID)) : rows).map((row): Statement => [sql, columns.map((c) => row[c])]);
    }),
  ]);
}

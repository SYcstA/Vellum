/** JSON backup format for Vellum. Pure: no Tauri / DB access here. */
import { localDateStr } from "../utils/date";
import { isRepeat } from "../utils/repeat";

export type BackupV1 = {
  app: "vellum";
  version: 1;
  exportedAt: string; // ISO
  categories: { ID: number; Name: string }[];
  tasks: {
    ID: number;
    Category_ID: number;
    Title: string;
    Deadline_Date: string | null;
    Completion_Date: string | null;
    Reminder_Date: string | null;
    Status: string;
    Position: number | null;
    Repeat: string | null;
    Repeat_From: number | null;
    Reminded_Date: string | null;
  }[];
  taskTags: { Task_ID: number; Tag_ID: number }[];
  notes: { ID: number; Title: string; Content: string; Position: number | null; /** 1: in the archive. */ Archived: number }[];
  noteTaskTags: { Note_ID: number; Task_ID: number }[];
  logs: {
    Timestamp: string;
    Action_Type: string;
    Detail: string;
    Entity_Type: string | null;
    Entity_ID: number | null;
  }[];
};

export type BackupTables = Omit<BackupV1, "app" | "version" | "exportedAt">;

export function serializeBackup(t: BackupTables, now: Date = new Date()): string {
  const out: BackupV1 = {
    app: "vellum",
    version: 1,
    exportedAt: now.toISOString(),
    categories: t.categories,
    tasks: t.tasks,
    taskTags: t.taskTags,
    notes: t.notes,
    noteTaskTags: t.noteTaskTags,
    logs: t.logs,
  };
  return JSON.stringify(out, null, 2);
}

type Kind = "int" | "str" | "intOrNull" | "strOrNull" | "optStrOrNull" | "optIntOrNull";
type Shape = Record<string, Kind>;

const SHAPES: Record<keyof BackupTables, Shape> = {
  categories: { ID: "int", Name: "str" },
  tasks: {
    ID: "int", Category_ID: "int", Title: "str", Deadline_Date: "strOrNull",
    Completion_Date: "strOrNull", Reminder_Date: "optStrOrNull", Status: "str", Position: "intOrNull",
    Repeat: "optStrOrNull", Repeat_From: "optIntOrNull", Reminded_Date: "optStrOrNull",
  },
  taskTags: { Task_ID: "int", Tag_ID: "int" },
  notes: { ID: "int", Title: "str", Content: "str", Position: "intOrNull", Archived: "optIntOrNull" },
  noteTaskTags: { Note_ID: "int", Task_ID: "int" },
  logs: {
    Timestamp: "str", Action_Type: "str", Detail: "str",
    Entity_Type: "strOrNull", Entity_ID: "intOrNull",
  },
};

function kindOk(v: unknown, k: Kind): boolean {
  switch (k) {
    case "int": return Number.isInteger(v);
    case "str": return typeof v === "string";
    case "intOrNull": return v === null || Number.isInteger(v);
    case "strOrNull": return v === null || typeof v === "string";
    case "optStrOrNull": return v === undefined || v === null || typeof v === "string";
    case "optIntOrNull": return v === undefined || v === null || Number.isInteger(v);
  }
}

function fail(msg: string): never {
  throw new Error(`Invalid backup: ${msg}`);
}

/**
 * Parse + fully validate a backup. Throws a readable Error on the first
 * problem; callers must not touch the DB until this returns.
 */
export function parseBackup(json: string): BackupV1 {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    fail("file is not valid JSON.");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    fail("top level must be an object.");
  }
  const o = raw as Record<string, unknown>;
  if (o.app !== "vellum") fail('field "app" is not "vellum" (wrong file?).');
  if (o.version !== 1) {
    fail(`unsupported version ${JSON.stringify(o.version)} (this build reads version 1).`);
  }
  if (typeof o.exportedAt !== "string") fail('field "exportedAt" must be a string.');

  for (const table of Object.keys(SHAPES) as (keyof BackupTables)[]) {
    const rows = o[table];
    if (!Array.isArray(rows)) fail(`field "${table}" must be an array.`);
    const shape = SHAPES[table];
    rows.forEach((row, i) => {
      if (typeof row !== "object" || row === null) fail(`${table}[${i}] must be an object.`);
      for (const [col, kind] of Object.entries(shape)) {
        if (!kindOk((row as Record<string, unknown>)[col], kind)) {
          fail(`${table}[${i}].${col} has the wrong type.`);
        }
      }
    });
  }

  const b = o as unknown as BackupV1;
  // Backups written before these fields existed simply lack them.
  for (const t of b.tasks) {
    t.Reminder_Date ??= null;
    t.Repeat ??= null;
    t.Repeat_From ??= null;
    // What was over by then is not made up for.
    if (t.Reminded_Date === undefined) t.Reminded_Date = t.Reminder_Date && t.Reminder_Date < b.exportedAt.slice(0, 10) ? t.Reminder_Date : null;
  }
  b.notes.forEach((n, i) => {
    n.Archived ??= 0;
    if (n.Archived !== 0 && n.Archived !== 1) fail(`notes[${i}].Archived must be 0 or 1.`);
  });

  const idSet = (table: "categories" | "tasks" | "notes") => {
    const ids = new Set<number>();
    for (const r of b[table]) {
      if (ids.has(r.ID)) fail(`${table} has duplicate ID ${r.ID}.`);
      ids.add(r.ID);
    }
    return ids;
  };
  const cats = idSet("categories");
  const tasks = idSet("tasks");
  const notes = idSet("notes");

  const isoDay = /^\d{4}-\d{2}-\d{2}$/;
  b.tasks.forEach((t, i) => {
    if (t.Status !== "pending" && t.Status !== "completed") {
      fail(`tasks[${i}].Status "${t.Status}" must be "pending" or "completed".`);
    }
    for (const col of ["Deadline_Date", "Completion_Date", "Reminder_Date", "Reminded_Date"] as const) {
      const v = t[col];
      if (v !== null && !isoDay.test(v)) fail(`tasks[${i}].${col} "${v}" must look like YYYY-MM-DD.`);
    }
    if (t.Repeat !== null && !isRepeat(t.Repeat)) fail(`tasks[${i}].Repeat "${t.Repeat}" is not a known repeat.`);
    // Only a hint for undo, so a broken one is dropped instead of refusing the file.
    if (t.Repeat_From !== null && (t.Repeat_From >= t.ID || !tasks.has(t.Repeat_From))) t.Repeat_From = null;
  });

  const names = new Set<string>();
  for (const c of b.categories) {
    if (names.has(c.Name)) fail(`categories has duplicate Name "${c.Name}".`);
    names.add(c.Name);
  }

  b.tasks.forEach((t, i) => {
    if (!cats.has(t.Category_ID)) fail(`tasks[${i}].Category_ID ${t.Category_ID} does not exist in categories.`);
  });
  b.taskTags.forEach((r, i) => {
    if (!tasks.has(r.Task_ID)) fail(`taskTags[${i}].Task_ID ${r.Task_ID} does not exist in tasks.`);
    if (!cats.has(r.Tag_ID)) fail(`taskTags[${i}].Tag_ID ${r.Tag_ID} does not exist in categories.`);
  });
  b.noteTaskTags.forEach((r, i) => {
    if (!notes.has(r.Note_ID)) fail(`noteTaskTags[${i}].Note_ID ${r.Note_ID} does not exist in notes.`);
    if (!tasks.has(r.Task_ID)) fail(`noteTaskTags[${i}].Task_ID ${r.Task_ID} does not exist in tasks.`);
  });

  const noDupPairs = (table: "taskTags" | "noteTaskTags", a: string, c: string) => {
    const seen = new Set<string>();
    (b[table] as Record<string, number>[]).forEach((r, i) => {
      const key = `${r[a]}:${r[c]}`;
      if (seen.has(key)) fail(`${table}[${i}] is a duplicate (${a} ${r[a]}, ${c} ${r[c]}).`);
      seen.add(key);
    });
  };
  noDupPairs("taskTags", "Task_ID", "Tag_ID");
  noDupPairs("noteTaskTags", "Note_ID", "Task_ID");

  return b;
}

const p2 = (n: number) => String(n).padStart(2, "0");

/** Default name for a manual export, by local date. */
export function backupFileName(now: Date = new Date()): string {
  return `vellum-backup-${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}.json`;
}

/** The copies Vellum makes by itself: before an import, on every day it runs, before a factory reset. */
export type CopyKind = "pre-import" | "daily" | "before-reset";

export function copyFileName(kind: CopyKind, now: Date = new Date()): string {
  const date = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}`;
  const time = `${p2(now.getHours())}${p2(now.getMinutes())}${p2(now.getSeconds())}`;
  return `vellum-${kind}-${date}-${time}.json`;
}

/** Name for the automatic safety export taken just before an import. */
export const preImportFileName = (now?: Date): string => copyFileName("pre-import", now);

const dayOfCopy = (name: string): string => name.replace(/^.*-(\d{4})(\d\d)(\d\d)-\d{6}\.json$/, "$1-$2-$3");
/** Of a folder listing, only the copies of this kind, oldest first: names sort chronologically.
 *  Those of a day after `today` are from when the clock was wrong, and count as the oldest. */
function copiesOf(names: string[], kind: CopyKind, today: string): string[] {
  const copies = names.filter((n) => new RegExp(`^vellum-${kind}-\\d{8}-\\d{6}\\.json$`).test(n)).sort();
  const early = (n: string) => dayOfCopy(n) > today;
  return [...copies.filter(early), ...copies.filter((n) => !early(n))];
}

/**
 * From a folder listing, the copies of one kind that fall outside the newest
 * `keep` (always at least 1). Other files are never listed.
 */
export function backupsToDelete(names: string[], keep: number, kind: CopyKind = "pre-import", today = localDateStr()): string[] {
  const copies = copiesOf(names, kind, today);
  const extra = copies.length - Math.max(1, keep);
  return extra > 0 ? copies.slice(0, extra) : [];
}

/** The newest copy of a kind, and when it was made (local time). */
export function lastCopy(names: string[], kind: CopyKind, today = localDateStr()): { name: string; day: string; time: string } | undefined {
  const name = copiesOf(names, kind, today).pop();
  return name ? { name, day: dayOfCopy(name), time: name.replace(/^.*-(\d\d)(\d\d)\d\d\.json$/, "$1:$2") } : undefined;
}

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import type Database from "@tauri-apps/plugin-sql";
import { hasMain, shared, type WidgetName } from "./shared";
import {
  initSchema,
  markSeeded,
  fetchTasks,
  fetchNotes,
  fetchLogs,
  fetchFocusLog,
  fetchNoteTaskLinks,
  fetchAllTags,
  createTask,
  toggleTaskCompletion,
  updateTaskTitle,
  updateTaskFull,
  setReminded,
  addTaskTag,
  removeTaskTag,
  updateNote,
  updateNoteTitle,
  updateNoteContent,
  linkNoteToTask,
  unlinkNoteFromTask,
  linkNoteToTag,
  unlinkNoteFromTag,
  reorderTasksDb,
  reorderNotesDb,
  renameCategory,
  deleteCategory,
  createCategory,
  deleteTask as deleteTaskDb,
  deleteNote as deleteNoteDb,
  undoDelete as undoDeleteDb,
  createNote as createNoteDb,
  setNoteArchivedDb,
  factoryReset,
  logAction,
  logNoteEdit,
  getDb,
  loadErrorOf,
  type LoadError,
  type Statement,
} from "./db";
import { unsaved } from "../utils/draft";
import { stripHtml } from "../utils/notes";
import { lastReminderDay } from "../utils/reminders";
import { repeatKind, type RepeatKind } from "../utils/repeat";
import { DEFAULT_GHOST_SHORTCUT, DEFAULT_NOTE_NEW_KEY, DEFAULT_NOTE_SEARCH_KEY } from "../utils/shortcut";
import type { PlaceName, Rect } from "../utils/layout";
import type { Place } from "../utils/zoom";

export type Task = {
  id: string;
  text: string;
  tags: string[];
  completed: boolean;
  completionDate?: string;
  deadlineDate?: string;
  /** Own reminder day (YYYY-MM-DD), see utils/reminders.ts. */
  reminderDate?: string;
  /** The reminder day that was shown: that one does not come again. */
  reminded?: string;
  /** How it repeats, see utils/repeat.ts. Only works together with a deadline. */
  repeat?: string;
  /** The finished occurrence this one follows. */
  repeatFrom?: string;
};

export type Note = {
  id: string;
  title: string;
  text: string;
  /** Put away: below the list of Notes, out of the way. */
  archived?: boolean;
};

/** The windows that change data. */
export type SavesIn = "todo" | "notes";

/** A row that can still come back: its place in the list, what puts it back in the database, and its links. */
type Deleted = { id: string; at: number; back: Statement[]; links: { noteId: string; taskId: string }[]; /** Not a row but this tag, put back on its tasks. */ tag?: string };

export type TaskDraft = { title: string; tag: string; deadline: string; repeat: RepeatKind | ""; reminder: string };

export type LogEntry = {
  id: number;
  timestamp: string;
  actionType: string;
  detail: string;
};

export type WidgetPositions = Partial<Record<PlaceName, Rect>>;

/** No place yet if it was only pinned. */
export type FloatPosition = Partial<Place> & { pin?: boolean };
export type FloatPositions = Partial<Record<PlaceName | "dock", FloatPosition>>;
/** Places that hold at one Size only, as there is less or more room then than at 1x. */
type Zoomed<P> = { size: number; places: P };
type AllZoomed = { dashboard?: Zoomed<WidgetPositions>; floating?: Zoomed<FloatPositions> };
/** Those for the current Size; they go before widgetPositions and floatPositions. */
export const zoomedPlaces = <M extends keyof AllZoomed>(s: { zoomed: AllZoomed; uiSize: number }, mode: M): NonNullable<AllZoomed[M]>["places"] | undefined => {
  const z = s.zoomed[mode];
  return z?.size === s.uiSize ? z.places : undefined;
};

export interface AppState {
  toggleToDo: () => void;
  toggleCalendar: () => void;
  toggleNotes: () => void;
  toggleLog: () => void;
  toggleFocus: () => void;
  openFocus: () => void;
  toggleSound: () => void;
  toggleSettings: () => void;

  openNotesWithHighlight: (noteId: string) => void;
  /** One-shot request, consumed by NotesWidget: from an app hotkey while Notes is open, or "read" a note asked for elsewhere. */
  pendingNoteAction: "new" | "search" | "read" | null;
  requestNoteAction: (action: "new" | "search") => void;
  clearNoteAction: () => void;
  highlightedNoteId: string | null;
  noteSelectionEpoch: number;

  /* Persisted data */
  isToDoOpen: boolean;
  isCalendarOpen: boolean;
  isNotesOpen: boolean;
  isLogOpen: boolean;
  isFocusOpen: boolean;
  isSoundOpen: boolean;
  isSettingsOpen: boolean;
  activeCategoryFilter: string;
  activeDateFilter: string;
  widgetPositions: WidgetPositions;
  /** The Dashboard's widgets from the back to the front. */
  stack: WidgetName[];
  zoomed: AllZoomed;
  /** "floating": every widget is a window of its own (see utils/floatWindows.ts). */
  displayMode: "dashboard" | "floating";
  floatPositions: FloatPositions;
  /** Where the Dashboard window is, but not while it is maximized. */
  dashboardPlace: Place | null;
  /** "Size": 1 is 100%. */
  uiSize: number;
  /** "Fit to screen": a window keeps its share of the screen on another monitor. */
  fitToScreen: boolean;
  widgetThemeColor: "dark" | "light" | "pure-black";
  widgetOpacity: number;
  wallpaperPath: string | null;
  ghostShortcut: string;
  /** In-app Notes hotkeys, "Control+N" style (see utils/hotkeys.ts). */
  noteNewKey: string;
  noteSearchKey: string;
  remindersEnabled: boolean;
  /** Also remind (via a Windows scheduled task) when Vellum has been quit. */
  reminderWhenClosed: boolean;
  /** Local "HH:mm" at which the daily deadline summary is shown. */
  reminderTime: string;
  /** Also mention tasks due within this many days (0 = only due today / overdue). */
  reminderLeadDays: number;
  /** Play the reminder sound from Vellum itself, which Do Not Disturb does not mute. */
  reminderSoundInDnd: boolean;
  /** What happens to a note once all tasks linked to it are done. */
  notesDone: "ask" | "archive" | "keep";
  setNotesDone: (what: "ask" | "archive" | "keep") => void;
  /** To-Do sorted by deadline instead of by hand. */
  todoByDue: boolean;
  setTodoByDue: (on: boolean) => void;
  setRemindersEnabled: (on: boolean) => void;
  setReminderWhenClosed: (on: boolean) => void;
  setReminderTime: (time: string) => void;
  setReminderLeadDays: (days: number) => void;
  setReminderSoundInDnd: (on: boolean) => void;

  /* Non-persisted data */
  /** Floating mode: all windows are hidden to the tray. */
  widgetsHidden: boolean;
  /** Floating mode: the pill stands in for the Focus window. */
  focusShrunk: boolean;
  /** Floating mode: bring this window to the front, if open. A new object each time. */
  raised: { name: WidgetName } | null;
  tasks: Task[];
  notes: Note[];
  /** The newest lines, while the Activity Log is open. */
  logs: LogEntry[];
  /** There are lines older than these. */
  olderLogs: boolean;
  /** The focus sessions finished today. */
  focusLog: LogEntry[];
  noteTaskLinks: { noteId: string; taskId: string }[];
  /** Notes To-Do asks about: archive them, now that their tasks are done? */
  askArchive: string[];
  /** Notes that went to the archive by themselves: with an open task they come back. */
  autoArchived: string[];
  tags: string[];
  loading: boolean;
  loaded: boolean;
  /** The data could not be opened or read: with `loaded` false the lists are empty for that reason only. */
  loadFailed: boolean;
  /** Why, since the last time it failed. */
  loadError: LoadError | null;
  /** Goes up when all data was replaced: an ID a widget still holds may be another row now. */
  dataEpoch: number;
  /** A task To-Do has to show; `focus` puts the keyboard on it. A new object each time, and null once it is shown. */
  shownTask: { id: string; focus: boolean } | null;
  openTask: (taskId: string, focus?: boolean) => void;
  clearShownTask: () => void;
  /** Click-through mode, as Rust reports it. */
  ghost: boolean;
  /** To-Do's half-typed new task, kept while the display mode changes. */
  taskDraft: TaskDraft | null;
  setTaskDraft: (draft: TaskDraft | null) => void;

  /** What To-Do or Notes has to say about its last change, if that was not saved. WidgetFrame shows it. */
  saveFailed: Partial<Record<SavesIn, string>>;
  /** Why the last automatic copy could not be saved, until one is. */
  copyFailed?: string;
  /** What was deleted in the last seconds, for Undo. WidgetFrame shows it. */
  deleted: Partial<Record<SavesIn, Deleted[]>>;

  /* Actions */
  /** Open the database and load everything; again after it failed. */
  openData: () => Promise<void>;
  loadData: () => Promise<void>;
  /** Changes the database did not take are undone in the lists, and `saveFailed` tells it. Those of a form resolve false then. */
  addTask: (title: string, tags: string[], deadlineDate?: string, reminderDate?: string, repeat?: string) => Promise<boolean>;
  toggleTask: (taskId: number, currentlyCompleted: boolean) => Promise<void>;
  editTaskTitle: (taskId: number, newTitle: string) => Promise<boolean>;
  editTaskFully: (taskId: number, title: string, tags: string[], deadlineDate?: string, reminderDate?: string, repeat?: string) => Promise<boolean>;
  /** The reminders of these tasks were shown. */
  markReminded: (taskIds: string[]) => Promise<void>;
  addTagToTask: (taskId: string, tagName: string) => Promise<void>;
  removeTagFromTask: (taskId: string, tagName: string) => Promise<void>;
  /** These two are not undone: what was typed stays, and is tried again until it is saved. */
  editNoteTitle: (noteId: number, newTitle: string) => Promise<void>;
  saveNoteContent: (noteId: number, content: string) => Promise<void>;
  hideWindow: () => Promise<void>;
  setWidgetPosition: (widget: PlaceName, pos: Rect) => void;
  /** Dashboard: put this widget in front of the others. */
  toFront: (widget: WidgetName) => void;
  setDisplayMode: (mode: "dashboard" | "floating") => void;
  setFloatPosition: (widget: PlaceName | "dock", pos: FloatPosition) => void;
  setUiSize: (size: number) => void;
  setFitToScreen: (on: boolean) => void;
  setHighlightedNoteId: (noteId: string | null) => void;
  setWidgetThemeColor: (color: "dark" | "light" | "pure-black") => void;
  setWidgetOpacity: (opacity: number) => void;
  setWallpaperPath: (path: string | null) => void;
  setGhostShortcut: (accelerator: string) => void;
  setNoteNewKey: (accelerator: string) => void;
  setNoteSearchKey: (accelerator: string) => void;
  /** Read so many lines again, or as many as the last time. Nothing while the Activity Log is closed. */
  refreshLogs: (lines?: number) => Promise<void>;
  refreshFocusLog: () => Promise<void>;
  refreshTags: () => Promise<void>;
  setActiveCategoryFilter: (filter: string) => void;
  setActiveDateFilter: (date: string) => void;
  /** Resolves false if it was not saved, and then nothing has changed. */
  renameCategoryAction: (oldName: string, newName: string) => Promise<boolean>;
  deleteCategoryAction: (name: string) => Promise<void>;
  addCategoryAction: (name: string) => Promise<void>;

  /* Deletion & Creation */
  deleteTaskById: (taskId: string) => Promise<void>;
  deleteNoteById: (noteId: string) => Promise<void>;
  /** Bring back all of `deleted`, the way it was. */
  undoDelete: (where: SavesIn) => Promise<void>;
  setNoteArchived: (noteId: string, archived: boolean, from?: SavesIn) => Promise<void>;
  /** The question about them is answered. */
  clearAskArchive: () => void;
  /** Resolves true once the note is in the database, false if the save failed. */
  /** The new note's id, or false when it could not be saved. */
  addNote: (title: string, content: string) => Promise<string | false>;
  resetAllData: () => Promise<void>;

  /* Tagging */
  linkNote: (noteId: string, taskId: string, from?: SavesIn) => Promise<void>;
  unlinkNote: (noteId: string, taskId: string, from?: SavesIn) => Promise<void>;
  linkNoteToTagName: (noteId: string, tagName: string) => Promise<void>;
  unlinkNoteFromTagName: (noteId: string, tagName: string) => Promise<void>;
  refreshNoteTaskLinks: () => Promise<void>;

  /* Reordering (drag & drop) */
  reorderNotes: (orderedIds: string[]) => Promise<void>;
  reorderTasks: (orderedPendingIds: string[]) => Promise<void>;
}

let logLines = 300;
/** After every action that wrote to the log. */
const showNewLog = (get: () => AppState) =>
  get().refreshLogs().catch((err) => console.error("Refreshing the log failed:", err));

/** The next occurrence appears right under the cursor; a double click must not finish it too. */
const DOUBLE_CLICK_MS = 700;
const spawnedAt = new Map<number, number>();
let toggleQueue: Promise<void> = Promise.resolve();

function numericId(id: string): number {
  return parseInt(id.replace("t", ""), 10);
}

/** Local YYYY-MM-DD (matches SQLite date('now','localtime')) to avoid UTC off-by-one near midnight */
function localToday(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/* ─────────────────────────────────────────────────────────────────────────
 * mutate(): the single sanctioned write path for optimistic-UI + SQLite + log.
 *
 * Lifecycle:
 *   1. Snapshot only the slices that may need rollback.
 *   2. Apply the optimistic patch to Zustand.
 *   3. Run the domain write. If it throws, restore the snapshot and rethrow —
 *      SQLite is in autocommit mode, so a thrown statement left the DB unchanged
 *      and the UI rollback matches the DB.
 *   4. Once the write succeeds it is committed; logging is BEST-EFFORT from here
 *      and must never roll back an already-applied mutation.
 *   5. Optional reconcile (e.g. tempId → real id), then refresh the live log.
 *
 * Atomicity caveat: plugin-sql backs SQLite with a multi-connection sqlx pool
 * and executes each statement as a prepared single statement, so a true
 * BEGIN/COMMIT spanning the domain write + log insert is NOT reliably atomic
 * from JS. Genuine atomicity would require a Rust command using pool.begin().
 * For a local single-user app the log insert effectively never fails after a
 * successful write, so safe-ordered best-effort logging is the pragmatic choice.
 * ───────────────────────────────────────────────────────────────────────── */

type StoreSet = (
  partial:
    | Partial<AppState>
    | ((state: AppState) => Partial<AppState>)
) => void;
type StoreGet = () => AppState;

interface MutateConfig<TResult> {
  /** Optimistic patch applied to Zustand BEFORE the DB write. */
  optimistic: (state: AppState) => Partial<AppState>;
  /** Slices to snapshot so exactly these can be restored on failure. */
  rollbackKeys: (keyof AppState)[];
  /** Domain SQL. Receives the shared Database handle; returns a domain result. */
  write: (db: Database) => Promise<TResult>;
  /** Activity-Log entry, written best-effort after a successful write. */
  log?: (result: TResult) => {
    actionType: string;
    detail: string;
    entityType?: "task" | "note" | "category";
    entityId?: number;
  };
  /** Post-write reconciliation, e.g. swap an optimistic tempId for the real id. */
  reconcile?: (state: AppState, result: TResult) => Partial<AppState>;
}

async function mutate<TResult>(
  set: StoreSet,
  get: StoreGet,
  cfg: MutateConfig<TResult>
): Promise<TResult> {
  // 1. Snapshot only the rollback slices.
  const snapshot = Object.fromEntries(
    cfg.rollbackKeys.map((k) => [k, get()[k]])
  ) as Partial<AppState>;

  // 2. Optimistic UI.
  set(cfg.optimistic(get()));

  const db = await getDb();

  // 3. Domain write — rollback the UI only if this throws.
  let result: TResult;
  try {
    result = await cfg.write(db);
  } catch (err) {
    set(snapshot);
    throw err;
  }

  // 4. Best-effort log (never rolls back an applied mutation).
  if (cfg.log) {
    try {
      const { actionType, detail, entityType, entityId } = cfg.log(result);
      await db.execute(
        "INSERT INTO Logs (Action_Type, Detail, Entity_Type, Entity_ID) VALUES (?1, ?2, ?3, ?4)",
        [actionType, detail, entityType ?? null, entityId ?? null]
      );
    } catch (logErr) {
      console.error("mutate: log write failed (mutation already applied):", logErr);
    }
  }

  // 5. Reconcile + refresh the live log.
  if (cfg.reconcile) set(cfg.reconcile(get(), result));
  await showNewLog(get);
  return result;
}

function numericNoteId(id: string): number {
  return parseInt(id.replace("n", ""), 10);
}

/** Only links to single tasks are stored. A note linked to every other task with a tag counts as linked to
 *  "all tasks tagged ...", so a task that has just got that tag is linked to it too. Not with one other task:
 *  nothing tells then whether the note was linked to it or to the tag, and "General" is on every task without one. */
async function joinNotes(get: StoreGet, taskId: string, newTags: string[]): Promise<void> {
  const { tasks, noteTaskLinks } = get();
  const others = newTags.map((tag) => tasks.filter((t) => t.id !== taskId && t.tags.includes(tag))).filter((group) => group.length > 1);
  for (const noteId of new Set(noteTaskLinks.map((l) => l.noteId))) {
    const linked = new Set(noteTaskLinks.filter((l) => l.noteId === noteId).map((l) => l.taskId));
    if (!linked.has(taskId) && others.some((group) => group.every((t) => linked.has(t.id)))) await get().linkNote(noteId, taskId, "todo");
  }
}

/** Notes whose title or text is not in the database yet, with what they should be. Kept over a restart too. */
const KEPT_KEY = "vellum_unsaved_notes";
const RETRY_MS = 5000;
const kept = new Map<number, { title: string; text: string }>();
/** Those of them that the database did not take: they are tried again. The others are being written right now. */
const failing = new Set<number>();
let retry: ReturnType<typeof setTimeout> | undefined;

function storeKept(): void {
  try {
    if (kept.size > 0) localStorage.setItem(KEPT_KEY, JSON.stringify([...kept]));
    else localStorage.removeItem(KEPT_KEY);
  } catch { /* storage full: they are still tried again until Vellum ends */ }
}
function keepNote(set: StoreSet, get: StoreGet, id: number): void {
  const note = get().notes.find((n) => numericNoteId(n.id) === id);
  if (note) { kept.set(id, { title: note.title, text: note.text }); failing.add(id); }
  storeKept();
  tryLater(set, get);
}
function tryLater(set: StoreSet, get: StoreGet): void {
  clearTimeout(retry);
  if (failing.size > 0) retry = setTimeout(() => void saveKept(set, get), RETRY_MS);
}
async function saveKept(set: StoreSet, get: StoreGet): Promise<void> {
  if (failing.size === 0) return;
  for (const id of [...failing]) {
    const now = () => get().notes.find((n) => numericNoteId(n.id) === id);
    const note = now();
    if (!note) continue; // not read yet
    try {
      await updateNote(id, note.title, note.text);
      // Not if it was typed on meanwhile, and that failed.
      if (now()?.text === note.text && now()?.title === note.title) { kept.delete(id); failing.delete(id); }
    } catch (err) {
      console.error("Saving the note failed again:", err);
      keepNote(set, get, id);
    }
  }
  storeKept();
  tryLater(set, get);
  told(set, "notes", true);
}
/** Keeps the note while it is written: Vellum may be quit while the database is still waiting. */
async function writeNote(set: StoreSet, get: StoreGet, id: number, write: () => Promise<unknown>): Promise<void> {
  const note = get().notes.find((n) => numericNoteId(n.id) === id);
  const mine = { title: note?.title ?? "", text: note?.text ?? "" };
  if (note) kept.set(id, mine);
  storeKept();
  await write();
  // Not if it was typed on meanwhile, or if something else of it failed before.
  if (kept.get(id) === mine && !failing.has(id)) forgetKept(id);
  await saveKept(set, get); // it works again
}
/** The notes of the database, with what it did not take of them. */
function withKept(notes: Note[]): Note[] {
  if (kept.size === 0) {
    try { for (const [id, note] of JSON.parse(localStorage.getItem(KEPT_KEY) ?? "[]")) { kept.set(id, note); failing.add(id); } } catch { /* unreadable: nothing to add */ }
  }
  return notes.map((n) => ({ ...n, ...kept.get(numericNoteId(n.id)) }));
}
/** What the database did not take of this note, for a backup. */
export const keptOf = (id: number) => kept.get(id);
/** When these notes are gone, or all data is. */
export function forgetKept(id?: number): void {
  if (id === undefined) { kept.clear(); failing.clear(); } else { kept.delete(id); failing.delete(id); }
  storeKept();
}

/** After every change: did the database take it? */
function told(set: StoreSet, where: SavesIn, ok: boolean): void {
  const text = where === "notes" && failing.size > 0 ? "Could not save. Vellum keeps your text and tries again." : ok ? undefined : "Could not save.";
  set((s) => (s.saveFailed[where] === text ? s : { saveFailed: { ...s.saveFailed, [where]: text } }));
}

const UNDO_MS = 8000;
const undoTimers: Partial<Record<SavesIn, ReturnType<typeof setTimeout>>> = {};
function forgetDeleted(set: StoreSet, where: SavesIn): void {
  set((s) => { const { [where]: _, ...deleted } = s.deleted; return { deleted }; });
}
/** Several deleted within the time come back together, and the time starts again with each. */
function offerUndo(set: StoreSet, where: SavesIn, rows: Deleted[]): void {
  set((s) => ({ deleted: { ...s.deleted, [where]: [...(s.deleted[where] ?? []), ...rows] } }));
  clearTimeout(undoTimers[where]);
  undoTimers[where] = setTimeout(() => forgetDeleted(set, where), UNDO_MS);
}
/** The links of a row that is about to be deleted, also those that went with their other end a moment ago. */
const linksOf = ({ noteTaskLinks, deleted }: AppState, end: "taskId" | "noteId", id: string) =>
  [...noteTaskLinks, ...(deleted[end === "taskId" ? "notes" : "todo"] ?? []).flatMap((d) => d.links)].filter((l) => l[end] === id);
const insertAt = <T>(list: T[], at: number, item: T | undefined): T[] => (item ? [...list.slice(0, at), item, ...list.slice(at)] : list);

/** Is the note linked to tasks, and all of them are done? */
export const tasksDone = ({ tasks, noteTaskLinks }: Pick<AppState, "tasks" | "noteTaskLinks">, noteId: string): boolean => {
  const linked = new Set(noteTaskLinks.filter((l) => l.noteId === noteId).map((l) => l.taskId));
  return linked.size > 0 && tasks.every((t) => t.completed || !linked.has(t.id));
};

/** Ticks not stored yet, and the tasks they finished. The next one of a repeating task comes only with the last of them. */
let ticks = 0;
const ticked = new Set<string>();
/** After ticking or linking: notes that have an open task again are not finished any more. */
async function reviveNotes(set: StoreSet, get: StoreGet): Promise<void> {
  const open = (id: string) => !tasksDone(get(), id);
  if (get().askArchive.some(open)) set((s) => ({ askArchive: s.askArchive.filter((id) => !open(id)) }));
  for (const id of get().autoArchived.filter((id) => open(id) && get().noteTaskLinks.some((l) => l.noteId === id))) await get().setNoteArchived(id, false, "todo");
}
/** Ask about the notes these tasks were the last ones of, or put them away at once. */
async function archiveFinished(set: StoreSet, get: StoreGet, taskIds: string[]): Promise<void> {
  const { notes, noteTaskLinks, notesDone, setNoteArchived } = get();
  if (notesDone === "keep") return;
  const finished = notes.filter((n) => !n.archived && noteTaskLinks.some((l) => l.noteId === n.id && taskIds.includes(l.taskId)) && tasksDone(get(), n.id)).map((n) => n.id);
  if (finished.length === 0) return;
  if (notesDone === "ask") { set((s) => ({ askArchive: [...new Set([...s.askArchive, ...finished])] })); return; }
  for (const id of finished) await setNoteArchived(id, true, "todo");
  set((s) => ({ autoArchived: [...s.autoArchived, ...finished] }));
}

export const useAppStore = shared("useAppStore", () => create<AppState>()(
  persist(
    (set, get) => ({
      /* ─── PERSISTED STATE ─── */
      isToDoOpen: false,
      isCalendarOpen: false,
      isNotesOpen: false,
      isLogOpen: false,
      isFocusOpen: false,
      isSoundOpen: false,
      isSettingsOpen: false,
      activeCategoryFilter: "",
      activeDateFilter: "",
      widgetThemeColor: "dark" as const,
      widgetOpacity: 1.0,
      wallpaperPath: null,
      ghostShortcut: DEFAULT_GHOST_SHORTCUT,
      noteNewKey: DEFAULT_NOTE_NEW_KEY,
      noteSearchKey: DEFAULT_NOTE_SEARCH_KEY,
      remindersEnabled: false,
      reminderWhenClosed: false,
      reminderTime: "09:00",
      reminderLeadDays: 0,
      reminderSoundInDnd: false,
      widgetPositions: {}, // the first launch fills it
      stack: [],
      zoomed: {},
      setWidgetPosition: (widget, pos) =>
        set((s) => {
          const places = zoomedPlaces(s, "dashboard");
          return places ? { zoomed: { ...s.zoomed, dashboard: { size: s.uiSize, places: { ...places, [widget]: pos } } } }
            : { widgetPositions: { ...s.widgetPositions, [widget]: pos } };
        }),
      toFront: (widget) => {
        const { stack } = get();
        if (stack[stack.length - 1] !== widget) set({ stack: [...stack.filter((n) => n !== widget), widget] });
      },
      displayMode: "dashboard" as const,
      floatPositions: {},
      dashboardPlace: null,
      uiSize: 1,
      fitToScreen: true,
      setUiSize: (size) => set({ uiSize: size }),
      setFitToScreen: (on) => set({ fitToScreen: on }),
      setDisplayMode: (mode) => { if (mode !== get().displayMode) set({ displayMode: mode, widgetsHidden: false, focusShrunk: false }); },
      setFloatPosition: (widget, pos) =>
        set((s) => {
          const places = "x" in pos && zoomedPlaces(s, "floating"); // the pin is the same at every Size
          return places ? { zoomed: { ...s.zoomed, floating: { size: s.uiSize, places: { ...places, [widget]: pos } } } }
            : { floatPositions: { ...s.floatPositions, [widget]: { ...s.floatPositions[widget], ...pos } } };
        }),
      setWidgetThemeColor: (color) => set({ widgetThemeColor: color }),
      setWidgetOpacity: (opacity) => set({ widgetOpacity: opacity }),
      setWallpaperPath: (path) => set({ wallpaperPath: path }),
      setGhostShortcut: (accelerator) => set({ ghostShortcut: accelerator }),
      setNoteNewKey: (accelerator) => set({ noteNewKey: accelerator }),
      setNoteSearchKey: (accelerator) => set({ noteSearchKey: accelerator }),
      notesDone: "ask" as const,
      setNotesDone: (what) => set({ notesDone: what }),
      todoByDue: false,
      setTodoByDue: (on) => set({ todoByDue: on }),
      setRemindersEnabled: (on) => set({ remindersEnabled: on }),
      setReminderWhenClosed: (on) => set({ reminderWhenClosed: on }),
      setReminderTime: (time) => set({ reminderTime: time }),
      setReminderLeadDays: (days) => set({ reminderLeadDays: days }),
      setReminderSoundInDnd: (on) => set({ reminderSoundInDnd: on }),
      setHighlightedNoteId: (noteId) => set({ highlightedNoteId: noteId, noteSelectionEpoch: Date.now() }),

      /* ─── NON-PERSISTED STATE ─── */
      widgetsHidden: false,
      focusShrunk: false,
      raised: null,
      highlightedNoteId: null,
      noteSelectionEpoch: 0,
      pendingNoteAction: null,
      requestNoteAction: (action) => set((s) => (s.isNotesOpen ? { pendingNoteAction: action, raised: { name: "notes" } } : {})),
      clearNoteAction: () => set({ pendingNoteAction: null }),

      toggleToDo: () => set((s) => ({ isToDoOpen: !s.isToDoOpen })),
      toggleCalendar: () => set((s) => ({ isCalendarOpen: !s.isCalendarOpen })),
      toggleNotes: () => set((s) => ({ isNotesOpen: !s.isNotesOpen })),
      toggleLog: () => set((s) => ({ isLogOpen: !s.isLogOpen })),
      toggleFocus: () => set((s) => ({ isFocusOpen: !s.isFocusOpen })),
      openFocus: () => set({ isFocusOpen: true, raised: { name: "focus" } }),
      toggleSound: () => set((s) => ({ isSoundOpen: !s.isSoundOpen })),
      toggleSettings: () => set((s) => ({ isSettingsOpen: !s.isSettingsOpen })),

      openNotesWithHighlight: (noteId: string) =>
        set({ isNotesOpen: true, highlightedNoteId: noteId, noteSelectionEpoch: Date.now(), pendingNoteAction: "read", raised: { name: "notes" } }),
      shownTask: null,
      openTask: (taskId, focus = false) => set({ isToDoOpen: true, shownTask: { id: taskId, focus }, raised: { name: "todo" } }),
      clearShownTask: () => set({ shownTask: null }),
      setActiveCategoryFilter: (filter: string) => set({ activeCategoryFilter: filter }),
      // Picking a date in the calendar focuses the To-Do list on that day: open
      // the widget and clear the category filter so the date view isn't empty.
      setActiveDateFilter: (date: string) =>
        set(date ? { activeDateFilter: date, isToDoOpen: true, activeCategoryFilter: "" } : { activeDateFilter: "" }),
      hideWindow: async () => {
        if (get().displayMode === "floating") { set({ widgetsHidden: true }); return; }
        try {
          await invoke("update_tray_text", { text: "Show Dashboard" });
          await getCurrentWindow().hide();
        } catch {}
      },
      tasks: [],
      notes: [],
      logs: [],
      olderLogs: false,
      focusLog: [],
      noteTaskLinks: [],
      askArchive: [],
      autoArchived: [],
      tags: [],
      loading: false,
      loaded: false,
      loadFailed: false,
      loadError: null,
      saveFailed: {},
      deleted: {},
      dataEpoch: 0,
      ghost: false,
      taskDraft: null,
      // A copy: an object made in a widget window would keep its page in memory.
      setTaskDraft: (draft) => set({ taskDraft: draft && { ...draft } }),

      openData: async () => {
        set({ loading: true });
        try {
          await initSchema();
          await markSeeded();
        } catch (err) {
          console.error("Database init failed:", err);
          set({ loading: false, loadFailed: true, loadError: loadErrorOf(err) });
          return;
        }
        await get().loadData();
      },

      loadData: async () => {
        set({ loading: true });
        try {
          const [tasks, notes, noteTaskLinks, tags] = await Promise.all([
            fetchTasks(), fetchNotes(), fetchNoteTaskLinks(), fetchAllTags(),
          ]);
          set({ tasks, notes: withKept(notes), noteTaskLinks, tags, loaded: true, loadFailed: false, loadError: null, loading: false });
          // Not in this database, say because the user put an older file back.
          for (const [id, note] of [...kept]) if (!notes.some((n) => numericNoteId(n.id) === id) && await get().addNote(note.title, note.text)) forgetKept(id);
          tryLater(set, get);
        } catch (err) {
          console.error("Failed to load data from SQLite:", err);
          set({ loading: false, loadFailed: true, loadError: loadErrorOf(err) });
        }
      },

      /* ─── TRUE OPTIMISTIC UI MUTATIONS ─── */

      addTask: async (title, tags, deadlineDate, reminderDate, repeat) => {
        const state = get();
        const cleanTags = Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)));
        if (cleanTags.length === 0) cleanTags.push("General");
        const maxId = state.tasks.reduce((max, t) => Math.max(max, numericId(t.id)), 0);
        const tempId = `t${maxId + 1}`;
        const mergedTags = Array.from(new Set([...state.tags, ...cleanTags])).sort();
        set({ tasks: [...state.tasks, { id: tempId, text: title, tags: cleanTags, completed: false, deadlineDate: deadlineDate || undefined, reminderDate: reminderDate || undefined, repeat: repeat || undefined }], tags: mergedTags });
        try {
          const result = await createTask(title, cleanTags, deadlineDate, reminderDate, repeat);
          if (result.taskId === undefined) { await get().loadData(); return true; } // stored: adding it again would double it
          const realId = `t${result.taskId}`;
          set((s) => ({
            tasks: s.tasks.map((t) => (t.id === tempId ? { ...t, id: realId } : t)),
          }));
          told(set, "todo", true);
          await joinNotes(get, realId, cleanTags);
          await showNewLog(get);
          return true;
        } catch (err) {
          console.error("Failed to create task, rolling back:", err);
          set((s) => ({ tasks: s.tasks.filter((t) => t.id !== tempId), tags: state.tags }));
          told(set, "todo", false);
          return false;
        }
      },

      toggleTask: (taskId, currentlyCompleted) => {
        if (!currentlyCompleted && Date.now() - (spawnedAt.get(taskId) ?? 0) < DOUBLE_CLICK_MS) return Promise.resolve();
        const today = localToday();
        const before = get().tasks.find((t) => numericId(t.id) === taskId);
        set((s) => ({
          tasks: s.tasks.map((t) =>
            numericId(t.id) === taskId ? { ...t, completed: !currentlyCompleted, completionDate: currentlyCompleted ? undefined : today } : t
          ),
        }));
        ticks++;
        if (currentlyCompleted) ticked.delete(`t${taskId}`); else ticked.add(`t${taskId}`);
        // One at a time: an undo must see the task that finishing has just added.
        toggleQueue = toggleQueue.then(async () => {
          try {
            const { added, removedId } = await toggleTaskCompletion(taskId, currentlyCompleted, today, lastReminderDay(new Date(), get().reminderTime));
            if (added) {
              spawnedAt.set(numericId(added.id), Date.now());
              set((s) => {
                const at = s.tasks.findIndex((t) => numericId(t.id) === taskId);
                return {
                  tasks: [...s.tasks.slice(0, at), added, ...s.tasks.slice(at)],
                  noteTaskLinks: [
                    ...s.noteTaskLinks,
                    ...s.noteTaskLinks.filter((l) => numericId(l.taskId) === taskId).map((l) => ({ noteId: l.noteId, taskId: added.id })),
                  ],
                };
              });
            }
            told(set, "todo", true);
            if (removedId) {
              set((s) => ({
                tasks: s.tasks.filter((t) => t.id !== removedId),
                noteTaskLinks: s.noteTaskLinks.filter((l) => l.taskId !== removedId),
              }));
            }
          } catch (err) {
            console.error("Finishing or reopening the task failed, reloading:", err);
            // First by hand: reading may fail too.
            set((s) => ({ tasks: s.tasks.map((t) => (before && t.id === before.id ? { ...t, completed: before.completed, completionDate: before.completionDate } : t)) }));
            ticked.delete(`t${taskId}`);
            told(set, "todo", false);
            await get().loadData();
          }
          if (--ticks === 0) {
            const finished = [...ticked];
            ticked.clear();
            await reviveNotes(set, get);
            await archiveFinished(set, get, finished);
          }
          await showNewLog(get);
        });
        return toggleQueue;
      },

      editTaskTitle: async (taskId, newTitle) => {
        const prev = get().tasks;
        set((s) => ({ tasks: s.tasks.map((t) => (numericId(t.id) === taskId ? { ...t, text: newTitle } : t)) }));
        let ok = true;
        try { await updateTaskTitle(taskId, newTitle); }
        catch (err) { console.error("Renaming the task failed:", err); set({ tasks: prev }); ok = false; }
        told(set, "todo", ok);
        await showNewLog(get);
        return ok;
      },

      editTaskFully: async (taskId, title, tags, deadlineDate, reminderDate, repeat) => {
        const cleanTags = Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)));
        if (cleanTags.length === 0) cleanTags.push("General");
        // Capture the BEFORE state for the advanced-log delta.
        const prev = get().tasks.find((t) => numericId(t.id) === taskId);
        try {
          await mutate(set, get, {
            optimistic: (s) => ({
              tasks: s.tasks.map((t) =>
                numericId(t.id) === taskId
                  ? { ...t, text: title, tags: cleanTags, deadlineDate: deadlineDate || undefined, reminderDate: reminderDate || undefined, reminded: t.reminderDate === reminderDate ? t.reminded : undefined, repeat: repeat || undefined }
                  : t
              ),
              // Ensure every tag exists in the tags list
              tags: Array.from(new Set([...s.tags, ...cleanTags])).sort(),
            }),
            rollbackKeys: ["tasks", "tags"],
            write: () => updateTaskFull(taskId, title, cleanTags, deadlineDate, reminderDate, repeat),
            log: () => {
              // Build delta parts ("·"-separated). First segment = simple view;
              // the rest is surfaced only in the Activity Log's Advanced mode.
              const parts = [`Updated task: "${title}"`];
              if (prev) {
                if (prev.text !== title) parts.push(`renamed from "${prev.text}"`);
                const od = prev.deadlineDate || "none", nd = deadlineDate || "none";
                if (od !== nd) parts.push(`deadline ${od} → ${nd}`);
                const or = prev.reminderDate || "none", nr = reminderDate || "none";
                if (or !== nr) parts.push(`reminder ${or} → ${nr}`);
                const op = prev.repeat ? repeatKind(prev.repeat) : "none", np = repeat ? repeatKind(repeat) : "none";
                if (op !== np) parts.push(`repeat ${op} → ${np}`);
                const added = cleanTags.filter((t) => !prev.tags.includes(t));
                const removed = prev.tags.filter((t) => !cleanTags.includes(t));
                if (added.length) parts.push(`+tags [${added.join(", ")}]`);
                if (removed.length) parts.push(`−tags [${removed.join(", ")}]`);
              }
              return {
                actionType: "TASK_EDITED",
                detail: parts.join(" · "),
                entityType: "task" as const,
                entityId: taskId,
              };
            },
          });
          told(set, "todo", true);
          await joinNotes(get, `t${taskId}`, cleanTags.filter((t) => !prev?.tags.includes(t)));
          return true;
        } catch (err) {
          // mutate() already rolled back the optimistic UI; the edit modal stays open.
          console.error("editTaskFully failed, rolled back:", err);
          told(set, "todo", false);
          return false;
        }
      },

      markReminded: async (taskIds) => {
        const shown = get().tasks.filter((t) => taskIds.includes(t.id));
        set((s) => ({ tasks: s.tasks.map((t) => (shown.includes(t) ? { ...t, reminded: t.reminderDate } : t)) }));
        try { for (const t of shown) await setReminded(numericId(t.id), t.reminderDate!); }
        catch (err) { console.error("Storing that a reminder was shown failed:", err); } // it comes once more after a restart
      },

      addTagToTask: async (taskId, tagName) => {
        const name = tagName.trim();
        if (!name) return;
        const prevTasks = get().tasks;
        const prevTags = get().tags;
        set((s) => ({
          tasks: s.tasks.map((t) => (t.id === taskId && !t.tags.includes(name) ? { ...t, tags: [...t.tags, name] } : t)),
          tags: s.tags.includes(name) ? s.tags : [...s.tags, name].sort(),
        }));
        try { await addTaskTag(numericId(taskId), name); await get().refreshLogs(); }
        catch (err) { console.error("addTagToTask failed:", err); set({ tasks: prevTasks, tags: prevTags }); }
      },

      removeTagFromTask: async (taskId, tagName) => {
        const task = get().tasks.find((t) => t.id === taskId);
        if (!task || task.tags.length <= 1 || !task.tags.includes(tagName)) return; // keep >=1 tag
        const prevTasks = get().tasks;
        set((s) => ({ tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, tags: t.tags.filter((tg) => tg !== tagName) } : t)) }));
        try { await removeTaskTag(numericId(taskId), tagName); await get().refreshLogs(); }
        catch (err) { console.error("removeTagFromTask failed:", err); set({ tasks: prevTasks }); }
      },

      editNoteTitle: async (noteId, newTitle) => {
        set((s) => ({ notes: s.notes.map((n) => (numericNoteId(n.id) === noteId ? { ...n, title: newTitle } : n)) }));
        try {
          await writeNote(set, get, noteId, () => updateNoteTitle(noteId, newTitle));
          told(set, "notes", true);
        } catch (err) {
          console.error("Failed to save note title:", err);
          keepNote(set, get, noteId);
          told(set, "notes", false);
        }
      },

      saveNoteContent: async (noteId, content) => {
        const before = get().notes.find((n) => numericNoteId(n.id) === noteId);
        const note = before; // for title in the log
        const prevLen = before ? stripHtml(before.text).length : 0;
        set((s) => ({ notes: s.notes.map((n) => (numericNoteId(n.id) === noteId ? { ...n, text: content } : n)) }));
        try {
          await writeNote(set, get, noteId, () => updateNoteContent(noteId, content));
          told(set, "notes", true);
          // Advanced-log delta: plain-text length change (avoids dumping HTML).
          const newLen = stripHtml(content).length;
          if (note && newLen !== prevLen) {
            await logNoteEdit(noteId, note.title, prevLen, newLen);
            await showNewLog(get);
          }
        } catch (err) {
          console.error("Failed to save note content:", err);
          keepNote(set, get, noteId);
          told(set, "notes", false);
        }
      },

      deleteTaskById: async (taskId) => {
        const task = get().tasks.find((t) => t.id === taskId);
        const numId = numericId(taskId);
        const at = get().tasks.findIndex((t) => t.id === taskId);
        const links = linksOf(get(), "taskId", taskId);
        const shown = get().noteTaskLinks.filter((l) => l.taskId === taskId);
        set((s) => ({ tasks: s.tasks.filter((t) => t.id !== taskId), noteTaskLinks: s.noteTaskLinks.filter((l) => l.taskId !== taskId) }));
        try {
          const back = await deleteTaskDb(numId);
          told(set, "todo", true);
          if (back.length > 0) offerUndo(set, "todo", [{ id: taskId, at, back, links }]);
          if (task) await logAction("TASK_DELETED", `Deleted task: "${task.text}" in [${task.tags.join(", ")}]`);
        } catch (err) {
          console.error("Deleting the task failed:", err);
          set((s) => ({ tasks: insertAt(s.tasks, at, task), noteTaskLinks: [...s.noteTaskLinks, ...shown] }));
          told(set, "todo", false);
        }
        await showNewLog(get);
      },

      deleteNoteById: async (noteId) => {
        const note = get().notes.find((n) => n.id === noteId);
        const numId = numericNoteId(noteId);
        const at = get().notes.findIndex((n) => n.id === noteId);
        const links = linksOf(get(), "noteId", noteId);
        const shown = get().noteTaskLinks.filter((l) => l.noteId === noteId);
        set((s) => ({ notes: s.notes.filter((n) => n.id !== noteId), noteTaskLinks: s.noteTaskLinks.filter((l) => l.noteId !== noteId), highlightedNoteId: s.highlightedNoteId === noteId ? null : s.highlightedNoteId }));
        try {
          const back = await deleteNoteDb(numId, note);
          forgetKept(numId);
          told(set, "notes", true);
          if (back.length > 0) offerUndo(set, "notes", [{ id: noteId, at, back, links }]);
          if (note) await logAction("NOTE_DELETED", `Deleted note: "${note.title}"`);
        } catch (err) {
          console.error("Deleting the note failed:", err);
          set((s) => ({ notes: insertAt(s.notes, at, note), noteTaskLinks: [...s.noteTaskLinks, ...shown] }));
          told(set, "notes", false);
        }
        await showNewLog(get);
      },

      undoDelete: async (where) => {
        const rows = get().deleted[where];
        if (!rows) return;
        forgetDeleted(set, where); // a second click has nothing to do
        const links = rows.flatMap((r) => r.links);
        try {
          // The last one first: it was deleted after the others.
          await undoDeleteDb([...rows].reverse().flatMap((r) => r.back), links.map((l) => ({ noteId: numericNoteId(l.noteId), taskId: numericId(l.taskId) })));
          const [tasks, notes, stored, tags] = await Promise.all([fetchTasks(), fetchNotes(), fetchNoteTaskLinks(), fetchAllTags()]);
          const isLink = (a: { noteId: string; taskId: string }) => (b: typeof a) => a.noteId === b.noteId && a.taskId === b.taskId;
          const inPlace = <T extends { id: string }>(list: T[], found: T[]) => rows.reduceRight((l, r) => insertAt(l, r.at, found.find((x) => x.id === r.id)), list);
          set((s) => ({
            ...(where === "todo" ? { tasks: inPlace(rows.some((r) => r.tag !== undefined) ? s.tasks.map((t) => ({ ...t, tags: tasks.find((x) => x.id === t.id)?.tags ?? t.tags })) : s.tasks, tasks) } : { notes: inPlace(s.notes, notes) }),
            noteTaskLinks: [...s.noteTaskLinks, ...links.filter((l) => stored.some(isLink(l)) && !s.noteTaskLinks.some(isLink(l)))],
            tags,
          }));
          told(set, where, true);
          for (const r of rows) {
            if (r.tag !== undefined) await logAction("CATEGORY_RESTORED", `Restored tag: "${r.tag}"`);
            else if (where === "todo") await logAction("TASK_RESTORED", `Restored task: "${tasks.find((t) => t.id === r.id)?.text}"`);
            else await logAction("NOTE_RESTORED", `Restored note: "${notes.find((n) => n.id === r.id)?.title}"`);
          }
          await reviveNotes(set, get);
        } catch (err) {
          console.error("Undoing the delete failed:", err);
          offerUndo(set, where, rows);
          told(set, where, false);
        }
        await showNewLog(get);
      },

      clearAskArchive: () => set({ askArchive: [] }),
      setNoteArchived: async (noteId, archived, from = "notes") => {
        const note = get().notes.find((n) => n.id === noteId);
        if (!note) return;
        const show = (on: boolean) => set((s) => ({ notes: s.notes.map((n) => (n.id === noteId ? { ...n, archived: on } : n)) }));
        show(archived);
        set((s) => ({ askArchive: s.askArchive.filter((id) => id !== noteId), autoArchived: s.autoArchived.filter((id) => id !== noteId) }));
        try { await setNoteArchivedDb(numericNoteId(noteId), archived); }
        catch (err) { console.error("Archiving the note failed:", err); show(!archived); told(set, from, false); return; }
        told(set, from, true);
        await logAction(archived ? "NOTE_ARCHIVED" : "NOTE_RESTORED", `${archived ? "Archived" : "Restored"} note: "${note.title}"`);
        await showNewLog(get);
      },

      addNote: async (title, content) => {
        const state = get();
        const maxId = state.notes.reduce((max, n) => Math.max(max, numericNoteId(n.id)), 0);
        const tempId = `n${maxId + 1}`;
        set({ notes: [...state.notes, { id: tempId, title, text: content }] });
        try {
          const id = `n${(await createNoteDb(title, content)).noteId}`;
          set((s) => ({ notes: s.notes.map((n) => (n.id === tempId ? { ...n, id } : n)) }));
          told(set, "notes", true);
          await showNewLog(get);
          return id;
        } catch (err) {
          console.error("Failed to create note, rolling back:", err);
          set((s) => ({ notes: s.notes.filter((n) => n.id !== tempId) }));
          told(set, "notes", false);
          return false;
        }
      },

      resetAllData: async () => {
        set({ deleted: {} });
        await factoryReset();
        forgetKept();
        // True blank slate — wipe every data slice AND any filter state that
        // could still reference vanished categories/dates.
        set((s) => ({
          tasks: [], notes: [], logs: [], olderLogs: false, focusLog: [], noteTaskLinks: [], tags: [], askArchive: [], autoArchived: [],
          loaded: true, loadFailed: false, loadError: null, saveFailed: {},
          highlightedNoteId: null,
          activeCategoryFilter: "",
          activeDateFilter: "",
          dataEpoch: s.dataEpoch + 1,
        }));
      },

      refreshLogs: async (lines = logLines) => {
        logLines = lines;
        if (!get().isLogOpen) return;
        const { logs, older } = await fetchLogs(lines);
        if (lines === logLines) set({ logs, olderLogs: older }); // else more or fewer were asked for meanwhile
      },
      refreshFocusLog: async () => { const focusLog = await fetchFocusLog(localToday()); set({ focusLog }); },
      refreshTags: async () => { const tags = await fetchAllTags(); set({ tags }); },

      linkNote: async (noteId, taskId, from = "notes") => {
        const nid = numericNoteId(noteId); const tid = numericId(taskId);
        set((s) => ({ noteTaskLinks: [...s.noteTaskLinks, { noteId, taskId }] }));
        try { await linkNoteToTask(nid, tid); told(set, from, true); }
        catch (err) {
          console.error("Linking the note failed:", err);
          set((s) => ({ noteTaskLinks: s.noteTaskLinks.filter((l) => !(l.noteId === noteId && l.taskId === taskId)) }));
          told(set, from, false);
        }
        await reviveNotes(set, get);
        await showNewLog(get);
      },

      unlinkNote: async (noteId, taskId, from = "notes") => {
        const nid = numericNoteId(noteId); const tid = numericId(taskId);
        const prev = get().noteTaskLinks;
        set((s) => ({ noteTaskLinks: s.noteTaskLinks.filter((l) => !(l.noteId === noteId && l.taskId === taskId)) }));
        try { await unlinkNoteFromTask(nid, tid); told(set, from, true); }
        catch (err) { console.error("Unlinking the note failed:", err); set({ noteTaskLinks: prev }); told(set, from, false); }
      },

      linkNoteToTagName: async (noteId, tagName) => {
        const nid = numericNoteId(noteId);
        const state = get();
        const tagTaskIds = state.tasks.filter((t) => t.tags.includes(tagName)).map((t) => t.id);
        const newLinks = tagTaskIds.filter((tid) => !state.noteTaskLinks.some((l) => l.noteId === noteId && l.taskId === tid)).map((tid) => ({ noteId, taskId: tid }));
        if (newLinks.length === 0) return;
        set((s) => ({ noteTaskLinks: [...s.noteTaskLinks, ...newLinks] }));
        try { await linkNoteToTag(nid, tagName); told(set, "notes", true); }
        catch (err) {
          console.error("Linking the tag failed:", err);
          set((s) => ({ noteTaskLinks: s.noteTaskLinks.filter((l) => !newLinks.some((nl) => nl.noteId === l.noteId && nl.taskId === l.taskId)) }));
          told(set, "notes", false);
        }
        await reviveNotes(set, get);
        await showNewLog(get);
      },

      unlinkNoteFromTagName: async (noteId, tagName) => {
        const prev = get().noteTaskLinks;
        const tagged = new Set(get().tasks.filter((t) => t.tags.includes(tagName)).map((t) => t.id));
        set({ noteTaskLinks: prev.filter((l) => l.noteId !== noteId || !tagged.has(l.taskId)) });
        try { await unlinkNoteFromTag(numericNoteId(noteId), tagName); told(set, "notes", true); }
        catch (err) { console.error("Unlinking the tag failed:", err); set({ noteTaskLinks: prev }); told(set, "notes", false); }
      },

      renameCategoryAction: async (oldName, newName) => {
        try {
          const d = await getDb();
          const rows = await d.select<{ ID: number }[]>("SELECT ID FROM Categories WHERE Name = ?1", [oldName]);
          if (rows.length > 0) await renameCategory(rows[0].ID, newName);
        } catch (err) { console.error("Renaming the tag failed:", err); return false; }
        set((s) => ({ tags: s.tags.map((t) => (t === oldName ? newName : t)), tasks: s.tasks.map((t) => (t.tags.includes(oldName) ? { ...t, tags: Array.from(new Set(t.tags.map((tg) => (tg === oldName ? newName : tg)))) } : t)), activeCategoryFilter: s.activeCategoryFilter === oldName ? newName : s.activeCategoryFilter }));
        await showNewLog(get);
        return true;
      },

      deleteCategoryAction: async (name) => {
        // Confirmation is owned by the UI (custom ConfirmModal) — no native
        // OS dialog here. This action assumes the caller already confirmed.
        const before = get();
        let list = before.tasks;
        // As if they were deleted one after another, so each has its place when they come back.
        const gone = list.filter((t) => t.tags.length === 1 && t.tags[0] === name).map((t) => {
          const at = list.indexOf(t);
          list = list.filter((x) => x !== t);
          return { id: t.id, at, links: linksOf(before, "taskId", t.id) };
        });
        try {
          const back = await mutate(set, get, {
            // Snapshot → optimistic: drop the tag from every task. Tasks left
            // with NO tag are deleted (their note links too); multi-tag tasks
            // survive with the tag stripped. Clear any filter on it.
            optimistic: (s) => {
              const orphanIds = s.tasks.filter((t) => t.tags.includes(name) && t.tags.length === 1).map((t) => t.id);
              return {
                tags: s.tags.filter((t) => t !== name),
                tasks: s.tasks
                  .filter((t) => !orphanIds.includes(t.id))
                  .map((t) => (t.tags.includes(name) ? { ...t, tags: t.tags.filter((tg) => tg !== name) } : t)),
                noteTaskLinks: s.noteTaskLinks.filter((l) => !orphanIds.includes(l.taskId)),
                activeCategoryFilter: s.activeCategoryFilter === name ? "" : s.activeCategoryFilter,
              };
            },
            rollbackKeys: ["tags", "tasks", "noteTaskLinks", "activeCategoryFilter"],
            write: () => deleteCategory(name),
            log: ({ id }) => ({
              actionType: "CATEGORY_DELETED",
              detail: `Deleted tag: "${name}" (tag-less tasks removed)`,
              entityType: "category" as const,
              entityId: id ?? undefined,
            }),
          });
          told(set, "todo", true);
          if (back.id !== null) offerUndo(set, "todo", [
            ...gone.map((g) => ({ ...g, back: back.tasks.get(numericId(g.id)) ?? [] })),
            { id: "", at: 0, links: [], back: back.tag, tag: name },
          ]);
        } catch (err) {
          // mutate() already restored the snapshot.
          console.error("deleteCategoryAction failed, rolled back:", err);
          told(set, "todo", false);
          throw err;
        }
      },

      addCategoryAction: async (name) => { await createCategory(name); const state = get(); if (!state.tags.includes(name)) set({ tags: [...state.tags, name].sort() }); await showNewLog(get); },

      refreshNoteTaskLinks: async () => { const noteTaskLinks = await fetchNoteTaskLinks(); set({ noteTaskLinks }); },

      reorderNotes: async (orderedIds) => {
        const prev = get().notes;
        const byId = new Map(prev.map((n) => [n.id, n]));
        const reordered = orderedIds.map((id) => byId.get(id)).filter(Boolean) as Note[];
        // Guard: keep any note not present in orderedIds (shouldn't happen) at end.
        const extras = prev.filter((n) => !orderedIds.includes(n.id));
        set({ notes: [...reordered, ...extras] });
        try { await reorderNotesDb([...reordered, ...extras].map((n) => numericNoteId(n.id))); told(set, "notes", true); }
        catch (err) { console.error("reorderNotes failed:", err); set({ notes: prev }); told(set, "notes", false); }
      },

      reorderTasks: async (orderedPendingIds) => {
        const prev = get().tasks;
        const byId = new Map(prev.map((t) => [t.id, t]));
        const newPending = orderedPendingIds.map((id) => byId.get(id)).filter(Boolean) as Task[];
        const rest = prev.filter((t) => !orderedPendingIds.includes(t.id)); // completed + any unlisted
        set({ tasks: [...newPending, ...rest] });
        // Persist Position for the dragged (pending) tasks only; completed keep theirs.
        try { await reorderTasksDb(newPending.map((t) => numericId(t.id))); told(set, "todo", true); }
        catch (err) { console.error("reorderTasks failed:", err); set({ tasks: prev }); told(set, "todo", false); }
      },
    }),
    {
      name: "productivity-app-storage",
      partialize: (state) => ({
        isToDoOpen: state.isToDoOpen,
        isCalendarOpen: state.isCalendarOpen,
        isNotesOpen: state.isNotesOpen,
        isLogOpen: state.isLogOpen,
        isFocusOpen: state.isFocusOpen,
        isSoundOpen: state.isSoundOpen,
        isSettingsOpen: state.isSettingsOpen,
        activeCategoryFilter: state.activeCategoryFilter,
        highlightedNoteId: state.highlightedNoteId,
        widgetPositions: state.widgetPositions,
        stack: state.stack,
        zoomed: state.zoomed,
        displayMode: state.displayMode,
        floatPositions: state.floatPositions,
        dashboardPlace: state.dashboardPlace,
        uiSize: state.uiSize,
        fitToScreen: state.fitToScreen,
        widgetThemeColor: state.widgetThemeColor,
        widgetOpacity: state.widgetOpacity,
        wallpaperPath: state.wallpaperPath,
        ghostShortcut: state.ghostShortcut,
        noteNewKey: state.noteNewKey,
        noteSearchKey: state.noteSearchKey,
        notesDone: state.notesDone,
        todoByDue: state.todoByDue,
        remindersEnabled: state.remindersEnabled,
        reminderWhenClosed: state.reminderWhenClosed,
        reminderTime: state.reminderTime,
        reminderLeadDays: state.reminderLeadDays,
        reminderSoundInDnd: state.reminderSoundInDnd,
      }),
    }
  )
));

// Quit tries once more.
if (!hasMain()) unsaved.add(() => saveKept(useAppStore.setState, useAppStore.getState));

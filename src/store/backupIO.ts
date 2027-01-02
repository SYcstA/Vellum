/** Tauri-side backup orchestration (dialogs + files + DB). Pure parts live in backup.ts. */
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { BaseDirectory, mkdir, readDir, readTextFile, remove, rename, writeTextFile } from "@tauri-apps/plugin-fs";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { appDataDir, join } from "@tauri-apps/api/path";
import { localDateStr } from "../utils/date";
import { backupFileName, backupsToDelete, copyFileName, lastCopy, parseBackup, serializeBackup, type BackupV1, type CopyKind } from "./backup";
import { loadDraft, saveTyped } from "../utils/draft";
import { dumpTables, replaceAllTables, replaceDamaged } from "./db";
import { fromMain } from "./shared";
import { forgetKept, keptOf, useAppStore } from "./useAppStore";
import { useFocusStore } from "./useFocusStore";
import { useTagStore } from "./useTagStore";

const FILTERS = [{ name: "Vellum backup", extensions: ["json"] }];
const APP_DATA = { baseDir: BaseDirectory.AppData };
/** Folder under AppData for the copies Vellum makes by itself. A dev build has the AppData of the installed app, and must not count its copies as that one's. */
const COPIES = import.meta.env.DEV ? "backups/dev" : "backups";
/** How many copies to keep; older ones are deleted. */
const KEEP: Record<CopyKind, number> = { "pre-import": 5, daily: 7, "before-reset": 5 };

/** Everything as the text of a backup, `withDraft` also the new note that was not added yet, with what is still being typed or could not be saved: only the main window knows that. */
const currentData = fromMain("currentData", () => async (withDraft = false): Promise<string> => {
  await saveTyped();
  const tables = await dumpTables();
  const notes = tables.notes.map((n) => { const kept = keptOf(n.ID); return kept ? { ...n, Title: kept.title, Content: kept.text } : n; });
  const draft = withDraft ? loadDraft() : null;
  if (draft) notes.push({ ID: notes.reduce((max, n) => Math.max(max, n.ID), 0) + 1, Title: draft.title, Content: draft.content, Position: null, Archived: 0 });
  return serializeBackup({ ...tables, notes });
});

/** Ask for a location and write the current data there. Returns the path, or null if cancelled. */
export async function exportBackup(): Promise<string | null> {
  const path = await save({ defaultPath: backupFileName(), filters: FILTERS });
  if (!path) return null;
  await writeTextFile(path, await currentData());
  return path;
}

/** Ask for a file, read it and fully validate it. Throws a readable Error; the DB is untouched. */
export async function pickBackup(): Promise<{ path: string; backup: BackupV1 } | null> {
  const picked = await open({ multiple: false, directory: false, filters: FILTERS });
  if (typeof picked !== "string") return null;
  return { path: picked, backup: parseBackup(await readTextFile(picked)) };
}

const copyNames = async (): Promise<string[]> => (await readDir(COPIES, APP_DATA)).map((e) => e.name);
/** With Windows' own separators. */
const inCopies = async (...name: string[]): Promise<string> => join(await appDataDir(), COPIES, ...name);

/** Save a copy of the current data in the backups folder. Returns its path. */
async function saveCopy(kind: CopyKind): Promise<string> {
  await mkdir(COPIES, { ...APP_DATA, recursive: true });
  const name = copyFileName(kind), part = `${COPIES}/vellum-${kind}.part`;
  // It gets its name only when it is whole: Vellum may end while it writes.
  await writeTextFile(part, await currentData(kind === "before-reset"), APP_DATA); // a reset deletes the draft too
  await rename(part, `${COPIES}/${name}`, { oldPathBaseDir: BaseDirectory.AppData, newPathBaseDir: BaseDirectory.AppData });
  await pruneCopies(kind);
  return inCopies(name);
}

/** The copy of today, unless there is one. Never of an empty database: a week of those would push out the full ones.
 *  The main window makes it, also when Settings in its own window asks again. */
export const dailyCopy = fromMain("dailyCopy", () => async (): Promise<void> => {
  const { tasks, notes } = useAppStore.getState();
  if (tasks.length === 0 && notes.length === 0) return;
  const last = lastCopy(await copyNames().catch(() => []), "daily");
  let made = false;
  try {
    if (last?.day !== localDateStr()) { await saveCopy("daily"); made = true; }
    useAppStore.setState({ copyFailed: undefined });
  } catch (err) {
    useAppStore.setState({ copyFailed: String(err) });
    throw err;
  } finally {
    if (await secondCopy()) made = true;
    if (made) useAppStore.setState((s) => ({ copiesMade: s.copiesMade + 1 }));
  }
});

/** The newest daily copy also in the folder the user chose, if it is not there yet. Goes through src-tauri/src/second_copy.rs,
 *  which writes nothing else there and keeps the last 7. Never a reason for the copy above to fail. True if it wrote one. */
async function secondCopy(): Promise<boolean> {
  const folder = useAppStore.getState().copyFolder;
  if (!folder) return false;
  let made = false;
  let secondCopyFailed: { missing: boolean; text: string } | undefined;
  try {
    const there = await invoke<string[]>("second_copies", { folder });
    const newest = lastCopy(await copyNames(), "daily");
    if (newest && !there.includes(newest.name)) {
      await invoke("save_second_copy", { folder, name: newest.name, text: await readTextFile(`${COPIES}/${newest.name}`, APP_DATA) });
      made = true;
    }
  } catch (err) {
    secondCopyFailed = { missing: err === "missing", text: String(err) };
    if (!secondCopyFailed.missing) console.error("The second copy failed:", err);
  }
  if (useAppStore.getState().copyFolder === folder) useAppStore.setState({ secondCopyFailed });
  return made;
}
/** Where the daily copy goes as well from now on, null for nowhere else. The first one is made at once. */
export const chooseCopyFolder = fromMain("chooseCopyFolder", () => async (folder: string | null): Promise<void> => {
  const plain = (path: string) => path.replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();
  if (folder && plain(folder) === plain(await inCopies())) throw new Error("Vellum keeps its copies there already. Choose another folder.");
  useAppStore.setState({ copyFolder: folder, secondCopyFailed: undefined });
  if (folder) await dailyCopy().catch(() => {}); // Settings tells it
});
/** When the last copy in that folder was made, or null. */
export const lastSecondCopy = fromMain("lastSecondCopy", () => async (): Promise<{ day: string; time: string } | null> => {
  const folder = useAppStore.getState().copyFolder;
  const last = folder ? lastCopy(await invoke<string[]>("second_copies", { folder }).catch(() => []), "daily") : undefined;
  return last ? { day: last.day, time: last.time } : null;
});

/* A Settings window of its own may not look into the folder: the main window does. */
/** When the last daily copy was made, or null. */
export const lastDailyCopy = fromMain("lastDailyCopy", () => async (): Promise<string | null> => {
  const last = lastCopy(await copyNames().catch(() => []), "daily");
  return last ? `${last.day} ${last.time}` : null;
});
/** Show the last daily copy in its folder. */
export const showBackups = fromMain("showBackups", () => async (): Promise<void> => {
  await mkdir(COPIES, { ...APP_DATA, recursive: true });
  const last = lastCopy(await copyNames(), "daily");
  await revealItemInDir(await inCopies(...(last ? [last.name] : [])));
});

/**
 * Save a safety copy of the current data, then replace everything with `backup`.
 * Returns the safety copy's path. If either cannot be done nothing is replaced
 * (the error propagates).
 */
async function applyBackup(backup: BackupV1): Promise<string> {
  if (isDamaged()) { // nothing can be read for a safety copy: the damaged file is that
    const file = await replaceDamaged(backup, localDateStr());
    forgetKept();
    return join(await appDataDir(), file);
  }
  const copy = await saveCopy("pre-import");
  useAppStore.setState({ deleted: {} }); // an Undo must not put old rows into the new data
  await replaceAllTables(backup);
  forgetKept();
  return copy;
}

/** Apply a backup and reload the stores. The main window does it, as a Settings window can be closed halfway. An error means that nothing was replaced. */
export const importBackup = fromMain("importBackup", () => async (backup: BackupV1): Promise<string> => {
  const reload = async () => {
    await useAppStore.getState().loadData();
    // Not read: then the lists still hold what is gone, and its IDs.
    useAppStore.setState((s) => ({ dataEpoch: s.dataEpoch + 1, loaded: !s.loadFailed }));
  };
  try {
    const safetyPath = await applyBackup(backup);
    useAppStore.setState({ saveFailed: {} }); // that was about the old data
    await reload();
    await useAppStore.getState().refreshLogs().catch((err) => console.error("Refreshing the log failed:", err));
    useFocusStore.getState().reset(); // its task ID may now be another task
    // IDs changed: drop selections/filters that may point at rows that no longer exist.
    useAppStore.setState({ highlightedNoteId: null, askArchive: [], autoArchived: [], activeCategoryFilter: "", activeDateFilter: "" });
    return safetyPath;
  } catch (err) {
    try { await reload(); } catch { /* the first error is the one to report */ }
    throw err;
  }
});

const isDamaged = (): boolean => { const { loadFailed, loadError } = useAppStore.getState(); return loadFailed && loadError?.why === "damaged"; };
/** The newest daily copy that can be read: what damaged the data may have damaged a copy too. */
async function wholeCopy(): Promise<{ day: string; time: string; backup: BackupV1 } | null> {
  let names = await copyNames().catch((): string[] => []);
  for (let last = lastCopy(names, "daily"); last; last = lastCopy(names, "daily")) {
    const { name, day, time } = last;
    try { return { day, time, backup: parseBackup(await readTextFile(`${COPIES}/${name}`, APP_DATA)) }; }
    catch (err) { console.warn(`The copy ${name} cannot be read:`, err); }
    names = names.filter((n) => n !== name);
  }
  return null;
}
/** Of when the copy is that putBackCopy would put back, or null. */
export const copyToPutBack = fromMain("copyToPutBack", () => async (): Promise<{ day: string; time: string } | null> => {
  const copy = await wholeCopy();
  return copy && { day: copy.day, time: copy.time };
});
/** For data that is damaged: go on with the newest copy. The damaged file is kept. An error means that nothing has changed. */
export const putBackCopy = fromMain("putBackCopy", () => async (): Promise<void> => {
  if (!isDamaged()) throw new Error("The data is not damaged.");
  useAppStore.setState({ loading: true });
  try {
    const copy = await wholeCopy();
    if (!copy) throw new Error("There is no copy that can be read.");
    await replaceDamaged(copy.backup, localDateStr());
  } catch (err) {
    useAppStore.setState({ loading: false });
    throw err;
  }
  await useAppStore.getState().openData(); // with the text of notes that could not be saved any more
  useAppStore.setState((s) => ({ dataEpoch: s.dataEpoch + 1 }));
});

/** Factory reset, after a copy of everything. Resolves false, with nothing deleted, if there can be no copy; `anyway` goes on without one.
 *  The main window does it, as a Settings window can be closed halfway. An error means that nothing was deleted. */
export const resetEverything = fromMain("resetEverything", () => async (anyway = false): Promise<boolean> => {
  try {
    await saveCopy("before-reset");
  } catch (err) {
    console.error("The copy before the factory reset failed:", err);
    if (!anyway) return false;
    if (isDamaged()) await replaceDamaged({ categories: [], tasks: [], taskTags: [], notes: [], noteTaskTags: [], logs: [] }, localDateStr());
  }
  await useAppStore.getState().resetAllData();
  useFocusStore.getState().reset();
  void useTagStore.getState().forget();
  return true;
});

/** Best-effort: a failure to tidy up must never block what the copy is for. */
async function pruneCopies(kind: CopyKind): Promise<void> {
  try {
    for (const name of backupsToDelete(await copyNames(), KEEP[kind], kind)) await remove(`${COPIES}/${name}`, APP_DATA);
  } catch (err) {
    console.warn("Could not prune old copies:", err);
  }
}

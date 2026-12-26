/** Tauri-side backup orchestration (dialogs + files + DB). Pure parts live in backup.ts. */
import { open, save } from "@tauri-apps/plugin-dialog";
import { BaseDirectory, mkdir, readDir, readTextFile, remove, writeTextFile } from "@tauri-apps/plugin-fs";
import { appDataDir, join } from "@tauri-apps/api/path";
import { backupFileName, backupsToDelete, parseBackup, preImportFileName, serializeBackup, type BackupV1 } from "./backup";
import { saveTyped } from "../utils/draft";
import { dumpTables, replaceAllTables } from "./db";
import { fromMain } from "./shared";
import { forgetKept, useAppStore } from "./useAppStore";
import { useFocusStore } from "./useFocusStore";

const FILTERS = [{ name: "Vellum backup", extensions: ["json"] }];
/** Folder under AppData where the automatic pre-import export is kept. */
const SAFETY_DIR = "backups";
/** How many automatic pre-import copies to keep; older ones are deleted. */
const KEEP_SAFETY_COPIES = 5;

/** Everything as the text of a backup, with what is still being typed. */
async function currentData(): Promise<string> {
  await saveTyped();
  return serializeBackup(await dumpTables());
}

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

/**
 * Save a safety copy of the current data, then replace everything with `backup`.
 * Returns the safety copy's path. If either cannot be done nothing is replaced
 * (the error propagates).
 */
async function applyBackup(backup: BackupV1): Promise<string> {
  await mkdir(SAFETY_DIR, { baseDir: BaseDirectory.AppData, recursive: true });
  const name = preImportFileName();
  await writeTextFile(`${SAFETY_DIR}/${name}`, await currentData(), { baseDir: BaseDirectory.AppData });
  await pruneSafetyCopies();
  await replaceAllTables(backup);
  forgetKept();
  return join(await appDataDir(), SAFETY_DIR, name);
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

/** Best-effort: a failure to tidy up must never block an import. */
async function pruneSafetyCopies(): Promise<void> {
  try {
    const entries = await readDir(SAFETY_DIR, { baseDir: BaseDirectory.AppData });
    for (const name of backupsToDelete(entries.map((e) => e.name), KEEP_SAFETY_COPIES)) {
      await remove(`${SAFETY_DIR}/${name}`, { baseDir: BaseDirectory.AppData });
    }
  } catch (err) {
    console.warn("Could not prune old safety copies:", err);
  }
}

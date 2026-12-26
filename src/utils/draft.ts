import { fromMain } from "../store/shared";

/** Saves what is typed but not stored yet, of every window. Quitting waits for them. */
export const unsaved = fromMain("unsaved", () => new Set<() => unknown>());
export const saveTyped = () => Promise.allSettled([...unsaved].map(async (save) => save()));

/** Autosave for the unsaved "New Note" form, so a crash or closed widget loses nothing. */
const KEY = "vellum_note_draft";

/** `parked`: left for another note, so the form stays closed until "Continue draft". */
export type NoteDraft = { title: string; content: string; parked?: true };

export function loadDraft(): NoteDraft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (d && typeof d.title === "string" && typeof d.content === "string") {
      return { title: d.title, content: d.content, ...(d.parked === true && { parked: true }) };
    }
  } catch {
    // corrupt or storage unavailable: treat as no draft
  }
  return null;
}

/** A blank draft (no title, no content) is not worth keeping: removes the key. */
export function saveDraft(d: NoteDraft): void {
  try {
    if (d.title.trim() === "" && d.content.trim() === "") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    // storage full/unavailable: autosave is best-effort
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

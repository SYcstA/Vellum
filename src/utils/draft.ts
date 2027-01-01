import { fromMain } from "../store/shared";
import { isBlank, textToHtml } from "./notes";

/** Saves what is typed but not stored yet, of every window. Quitting waits for them. */
export const unsaved = fromMain("unsaved", () => new Set<() => unknown>());
export const saveTyped = () => Promise.allSettled([...unsaved].map(async (save) => save()));

/** Autosave for the unsaved "New Note" form, so a crash or closed widget loses nothing. */
const KEY = "vellum_note_draft";

/** Everything shares the 5 million characters of localStorage; a draft with large pictures must not take the room of the settings. */
const ROOM = 2_000_000;

/** `content` is HTML. `parked`: left for another note, so the form stays closed until "Continue draft". */
export type NoteDraft = { title: string; content: string; parked?: true };

export function loadDraft(): NoteDraft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (d && typeof d.title === "string" && typeof d.content === "string") {
      // Up to v0.5.3 the form held plain text.
      return { title: d.title, content: d.html === true ? d.content : textToHtml(d.content), ...(d.parked === true && { parked: true }) };
    }
  } catch {
    // corrupt or storage unavailable: treat as no draft
  }
  return null;
}

/** A blank draft (no title, no content) is not worth keeping: removes the key. False if it was too large, and only its text is kept. */
export function saveDraft(d: NoteDraft): boolean {
  const whole = d.content.length < ROOM;
  const content = whole ? d.content : d.content.replace(/<img\b[^>]*\ssrc="data:[^>]*>/gi, "");
  try {
    if (d.title.trim() === "" && isBlank(d.content)) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify({ ...d, content, html: true }));
  } catch {
    // storage full/unavailable: autosave is best-effort
  }
  return whole;
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

import { useAppStore } from "../store/useAppStore";
import { useAppHotkeys } from "./hotkeys";

/** New note and search notes, from whichever window has the keyboard. */
export function useNoteHotkeys(): void {
  const requestNoteAction = useAppStore((s) => s.requestNoteAction);
  const noteNewKey = useAppStore((s) => s.noteNewKey);
  const noteSearchKey = useAppStore((s) => s.noteSearchKey);
  useAppHotkeys({
    [noteNewKey]: () => requestNoteAction("new"),
    [noteSearchKey]: () => requestNoteAction("search"),
  });
}

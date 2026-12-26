import { useEffect, useRef, useState } from "react";
import { tasksDone, useAppStore } from "../store/useAppStore";
import { Dialog } from "./Overlay";
import { Box, LARGE, MAIN, PLAIN } from "./ui";

function Question({ ids }: { ids: string[] }) {
  const notes = useAppStore((s) => s.notes);
  const setNoteArchived = useAppStore((s) => s.setNoteArchived);
  const setNotesDone = useAppStore((s) => s.setNotesDone);
  const [ask, setAsk] = useState(true);
  const yes = useRef<HTMLButtonElement>(null);
  // Made in the main window: an array of this one would keep its page in memory.
  const close = useAppStore((s) => s.clearAskArchive);
  const answer = (archive: boolean) => {
    if (!ask) setNotesDone(archive ? "archive" : "keep");
    if (archive) for (const id of ids) void setNoteArchived(id, true, "todo");
    close();
  };
  useEffect(() => {
    const focus = setTimeout(() => yes.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => { clearTimeout(focus); document.removeEventListener("keydown", onKey);
      // The box that was ticked is gone to Completed, and the keyboard with it.
      document.querySelector<HTMLElement>(".task input[type=checkbox]")?.focus({ preventScroll: true });
    };
  }, []);

  const one = ids.length === 1;
  return (
    <Dialog title={one ? "Archive this note?" : `Archive these ${ids.length} notes?`} actions={<>
      <button onClick={() => answer(false)} className={`${PLAIN} ${LARGE}`}>Keep</button>
      <button ref={yes} onClick={() => answer(true)} className={`${MAIN} ${LARGE}`}>Archive</button>
    </>}>
      <ul className="shrink-0 space-y-0.5 text-[13px] leading-5 text-white/90">
        {notes.filter((n) => ids.includes(n.id)).map((n) => <li key={n.id} className="truncate" title={n.title}>{n.title}</li>)}
      </ul>
      <p className="shrink-0 mt-1.5 text-[13px] leading-relaxed text-white/70">All tasks linked to {one ? "it" : "them"} are done.<span className="[@media(max-height:340px)]:hidden"> You find archived notes below the list in Notes.</span></p>
      <label className="shrink-0 mt-3 flex items-center gap-2 py-1 w-fit text-xs text-white/90 cursor-pointer">
        <Box look="strong" checked={ask} onChange={(e) => setAsk(e.target.checked)} />Ask every time
      </label>
      {!ask && <p className="shrink-0 mt-0.5 text-[11px] leading-snug text-white/60">Your answer then holds for all notes. Change it in Settings.</p>}
    </Dialog>
  );
}

/** Asks about notes whose linked tasks are all done. To-Do shows it, as that is where tasks are ticked. */
export default function ArchiveDialog() {
  const asked = useAppStore((s) => s.askArchive);
  const notes = useAppStore((s) => s.notes);
  const tasks = useAppStore((s) => s.tasks);
  const noteTaskLinks = useAppStore((s) => s.noteTaskLinks);
  const ids = asked.filter((id) => notes.some((n) => n.id === id && !n.archived) && tasksDone({ tasks, noteTaskLinks }, id));
  return ids.length > 0 ? <Question ids={ids} /> : null;
}

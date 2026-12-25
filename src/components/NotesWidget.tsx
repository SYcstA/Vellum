import { lazy, Suspense, useState, useRef, useEffect, useCallback } from "react";
import { useAppStore } from "../store/useAppStore";
import { noteContentToHtml, stripHtml } from "../utils/notes";
import { Check, ChevronRight, X } from "lucide-react";
import ConfirmModal from "./ConfirmModal";
// TinyMCE is ~1.4 MB: load it only when a note is first opened.
const RichTextEditor = lazy(() => import("./RichTextEditor"));
import { DragDropContext, Droppable, Draggable, type DropResult } from "@hello-pangea/dnd";
import { createPortal } from "react-dom";
import { loadDraft, saveDraft, clearDraft, unsaved } from "../utils/draft";
import WidgetFrame from "./WidgetFrame";
import { useSheet } from "./Overlay";
import { EMPTY, FIELD, IconButton, LARGE, MAIN, PLAIN, RING, SMALL, SOFT, TAG } from "./ui";

function NotesWidget() {
  const notes = useAppStore((s) => s.notes);
  const tags = useAppStore((s) => s.tags);
  const noteTaskLinks = useAppStore((s) => s.noteTaskLinks);
  const highlightedNoteId = useAppStore((s) => s.highlightedNoteId);
  const noteSelectionEpoch = useAppStore((s) => s.noteSelectionEpoch);
  const editNoteTitle = useAppStore((s) => s.editNoteTitle);
  const saveNoteContent = useAppStore((s) => s.saveNoteContent);
  const linkNoteToTagName = useAppStore((s) => s.linkNoteToTagName);
  const setHighlightedNoteId = useAppStore((s) => s.setHighlightedNoteId);
  const unlinkNote = useAppStore((s) => s.unlinkNote);
  const deleteNoteById = useAppStore((s) => s.deleteNoteById);
  const addNote = useAppStore((s) => s.addNote);
  const reorderNotes = useAppStore((s) => s.reorderNotes);
  const light = useAppStore((s) => s.widgetThemeColor === "light");
  const sheet = useSheet();
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleValue, setTitleValue] = useState("");
  // An unsaved New Note from a previous run/close is restored (see utils/draft.ts).
  const [initialDraft] = useState(loadDraft);
  const [addingNote, setAddingNote] = useState(initialDraft !== null && !initialDraft.parked);
  const [newNoteTitle, setNewNoteTitle] = useState(initialDraft?.title ?? "");
  const [newNoteContent, setNewNoteContent] = useState(initialDraft?.content ?? "");
  const [contentValue, setContentValue] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<{ noteId: string; noteTitle: string } | null>(null);
  const [noteSearch, setNoteSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const pendingNoteAction = useAppStore((s) => s.pendingNoteAction);
  const clearNoteAction = useAppStore((s) => s.clearNoteAction);
  const [tagFilter, setTagFilter] = useState("");
  // Resizable list↔editor splitter; width persisted across sessions.
  const [listWidth, setListWidth] = useState<number>(() => {
    const v = localStorage.getItem("vellum_notes_list_width");
    return v ? parseInt(v, 10) : 140;
  });
  const splitDragRef = useRef<{ startX: number; startW: number } | null>(null);
  const [epoch] = useState(() => useAppStore.getState().dataEpoch);
  /** Typed, but not saved yet. */
  const pendingRef = useRef<{ noteId: string; html: string; timer: ReturnType<typeof setTimeout> } | null>(null);

  const savingRef = useRef<Promise<void>>(undefined);

  const highlightRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const selectedNote = activeNoteId ? notes.find((n) => n.id === activeNoteId) : undefined;

  // Manual search over note title + plain-text (HTML-stripped) content.
  const noteQuery = noteSearch.trim().toLowerCase();
  const filteredNotes = noteQuery
    ? notes.filter((n) => n.title.toLowerCase().includes(noteQuery) || stripHtml(n.text).toLowerCase().includes(noteQuery))
    : notes;
  const canReorderNotes = noteQuery === "" && notes.length > 1;

  const onNotesDragEnd = (result: DropResult) => {
    if (!result.destination || result.destination.index === result.source.index) return;
    const ids = filteredNotes.map((n) => n.id);
    const [moved] = ids.splice(result.source.index, 1);
    ids.splice(result.destination.index, 0, moved);
    reorderNotes(ids);
  };

  function numericNoteId(id: string): number {
    return parseInt(id.replace("n", ""), 10);
  }

  useEffect(() => {
    if (notes.length === 0) return;
    if (highlightedNoteId) {
      const exists = notes.some((n) => n.id === highlightedNoteId);
      if (exists) { setActiveNoteId(highlightedNoteId); return; }
    }
    setActiveNoteId(null);
    // noteSelectionEpoch is included so clicking the SAME linked task again
    // re-opens its note even when highlightedNoteId is unchanged.
  }, [notes, highlightedNoteId, noteSelectionEpoch]);

  useEffect(() => {
    if (highlightedNoteId && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightedNoteId, noteSelectionEpoch]);

  const savePending = () => {
    const pending = pendingRef.current;
    if (!pending) return savingRef.current;
    clearTimeout(pending.timer);
    pendingRef.current = null;
    const { notes, dataEpoch } = useAppStore.getState();
    if (dataEpoch === epoch && notes.some((n) => n.id === pending.noteId)) savingRef.current = saveNoteContent(numericNoteId(pending.noteId), pending.html);
    return savingRef.current;
  };

  useEffect(() => {
    savePending();
    if (selectedNote) setContentValue(noteContentToHtml(selectedNote.text));
  }, [selectedNote?.id]);

  const linkedTagsForNote = (noteId: string): string[] => {
    const taskIds = noteTaskLinks.filter((l) => l.noteId === noteId).map((l) => l.taskId);
    const allTasks = useAppStore.getState().tasks;
    const tagSet = new Set<string>();
    for (const tid of taskIds) { const task = allTasks.find((t) => t.id === tid); if (task) task.tags.forEach((tg) => tagSet.add(tg)); }
    return Array.from(tagSet);
  };

  const handleTitleBlur = async () => {
    if (selectedNote && titleValue.trim()) { await editNoteTitle(numericNoteId(selectedNote.id), titleValue.trim()); }
    setEditingTitle(false);
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
    if (e.key === "Escape") setEditingTitle(false);
  };

  const handleContentChange = useCallback((value: string) => {
    setContentValue(value);
    if (!selectedNote) return;
    clearTimeout(pendingRef.current?.timer);
    pendingRef.current = { noteId: selectedNote.id, html: value, timer: setTimeout(savePending, 600) };
  }, [selectedNote, saveNoteContent]);

  const handleTagToggle = async (tagName: string) => {
    if (!selectedNote) return;
    const linked = linkedTagsForNote(selectedNote.id);
    if (linked.includes(tagName)) {
      const taskIds = noteTaskLinks.filter((l) => l.noteId === selectedNote.id).map((l) => l.taskId);
      const allTasks = useAppStore.getState().tasks;
      for (const tid of taskIds) { const task = allTasks.find((t) => t.id === tid); if (task && task.tags.includes(tagName)) await unlinkNote(selectedNote.id, tid); }
    } else {
      await linkNoteToTagName(selectedNote.id, tagName);
    }
  };

  useEffect(() => { localStorage.setItem("vellum_notes_list_width", String(listWidth)); }, [listWidth]);

  const onSplitDown = (e: React.MouseEvent) => {
    e.preventDefault();
    splitDragRef.current = { startX: e.clientX, startW: listWidth };
    const move = (ev: MouseEvent) => {
      if (!splitDragRef.current) return;
      const dx = ev.clientX - splitDragRef.current.startX;
      setListWidth(Math.min(400, Math.max(90, splitDragRef.current.startW + dx)));
    };
    const up = () => { splitDragRef.current = null; window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // Cancel discards the draft. If there is anything typed, ask first and offer to save it.
  const typed = newNoteTitle.trim() !== "" || newNoteContent.trim() !== "";
  const hasDraft = addingNote && typed;
  const [askLeave, setAskLeave] = useState(false);

  // App hotkeys (Ctrl+N / Ctrl+F) arrive as a one-shot request from the store.
  useEffect(() => {
    if (!pendingNoteAction) return;
    if (pendingNoteAction === "new") setAddingNote(true);
    else if (pendingNoteAction === "read") parkDraft();
    else searchRef.current?.focus();
    clearNoteAction();
  }, [pendingNoteAction]);

  // Both debounces (note, draft) are cut short when the widget closes or the app quits;
  // save then, so the last keystrokes survive. (After Save/Discard addingNote is false: no-op.)
  const draftRef = useRef({ adding: addingNote, title: newNoteTitle, content: newNoteContent });
  draftRef.current = { adding: addingNote, title: newNoteTitle, content: newNoteContent };
  useEffect(() => {
    const save = () => {
      const d = draftRef.current;
      if (d.adding) saveDraft({ title: d.title, content: d.content });
      return savePending();
    };
    unsaved.add(save);
    return () => { unsaved.delete(save); void save(); };
  }, []);

  // Debounced autosave while the New Note form is open.
  useEffect(() => {
    if (!addingNote) return;
    const t = setTimeout(() => saveDraft({ title: newNoteTitle, content: newNoteContent }), 600);
    return () => clearTimeout(t);
  }, [addingNote, newNoteTitle, newNoteContent]);

  const discardDraft = () => {
    clearDraft();
    setAddingNote(false); setNewNoteTitle(""); setNewNoteContent("");
  };

  /** Makes way for another note; "Continue draft" brings the draft back. */
  const parkDraft = () => {
    if (!addingNote) return;
    saveDraft({ title: newNoteTitle, content: newNoteContent, parked: true });
    setAddingNote(false);
  };
  const openNote = (noteId: string) => { parkDraft(); setActiveNoteId(noteId); setHighlightedNoteId(noteId); };

  const handleAddNote = async () => {
    const title = newNoteTitle.trim() || "Untitled";
    const content = newNoteContent.trim() || "New note content...";
    // A failed save keeps the form and the autosaved draft: nothing is lost.
    if (!(await addNote(title, content))) return;
    discardDraft();
  };

  // Single note row; reused for static + draggable rendering. dnd props are
  // optional so the same markup works in both modes. Merges the drag ref with
  // highlightRef when this note is the highlighted one.
  const renderNoteItem = (
    note: typeof notes[0],
    dragRef?: (el: HTMLElement | null) => void,
    dragProps?: { style?: React.CSSProperties },
    handleProps?: object | null,
    isDragging?: boolean
  ) => {
    const isSelected = note.id === activeNoteId;
    const setRef = (el: HTMLDivElement | null) => {
      if (dragRef) dragRef(el);
      if (highlightedNoteId === note.id) highlightRef.current = el;
    };
    return (
      <div key={note.id} ref={setRef} {...dragProps} style={{ ...dragProps?.style, ...(isDragging && sheet) }}
        className={`group relative flex items-center rounded-lg transition-colors ${isSelected ? "bg-white/10" : "hover:bg-white/5"}`}>
        {/* The whole row drags; Space lifts it, Enter opens it. */}
        <div role="button" tabIndex={0} {...handleProps} onClick={() => openNote(note.id)} onKeyDown={(e) => { if (!e.defaultPrevented && (e.key === "Enter" || (e.key === " " && !handleProps))) { e.preventDefault(); openNote(note.id); } }}
          aria-current={isSelected || undefined} title={note.title}
          className={`flex-1 min-w-0 h-[30px] px-2 flex items-center rounded-lg cursor-pointer text-[13px] group-hover:pr-7 group-focus-within:pr-7 [@media(hover:none)]:pr-7 ${RING} focus-visible:ring-inset ${isSelected ? "font-medium text-indigo-200" : "text-white/80"}`}>
          <span className="flex-1 truncate">{note.title}</span>
        </div>
        <IconButton icon={X} name={`Delete ${note.title}`} title="Delete note" small size={13} tone="text-white/60 hover:text-red-400" onClick={() => setConfirmDelete({ noteId: note.id, noteTitle: note.title })}
          className="absolute right-[3px] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100" />
      </div>
    );
  };

  return (
    <>
      <WidgetFrame name="notes" title="Notes" minWidth={380} minHeight={280} fallback={{ x: 900, y: 50, width: 480, height: 400 }}>
          <div className="flex-1 flex overflow-hidden">
            <div style={{ width: listWidth }} className="@container shrink-0 flex flex-col border-r border-white/8">
              <div className="shrink-0 px-4 @max-[110px]:px-2 pt-3 pb-2 space-y-2">
                <button onClick={() => setAddingNote(true)} className={`${SOFT} ${SMALL} w-full !px-0 whitespace-nowrap`}>
                  {typed && !addingNote ? "Continue draft" : "+ New Note"}
                </button>
                <input ref={searchRef} type="text" value={noteSearch} onChange={(e) => setNoteSearch(e.target.value)} placeholder="Search notes…" className={FIELD} />
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable] fade-end pl-2 pb-4">
              {notes.length === 0 && <p className={EMPTY}>No notes.</p>}
              {notes.length > 0 && filteredNotes.length === 0 && <p className={EMPTY}>No match.</p>}
              {/* Drag-reorder only on the full (unsearched) list — reordering a
                  filtered subset is ambiguous. While searching, render plain. */}
              {canReorderNotes ? (
                <DragDropContext onDragEnd={onNotesDragEnd}>
                  <Droppable droppableId="notes-list">
                    {(dp) => (
                      <div ref={dp.innerRef} {...dp.droppableProps}>
                        {filteredNotes.map((note, idx) => (
                          <Draggable key={note.id} draggableId={note.id} index={idx}>
                            {(drag, snapshot) => {
                              const node = renderNoteItem(note, drag.innerRef, drag.draggableProps, drag.dragHandleProps, snapshot.isDragging);
                              // Portal dragging clone to <body> — Rnd's transform offsets it otherwise.
                              return snapshot.isDragging ? createPortal(node, document.body) : node;
                            }}
                          </Draggable>
                        ))}
                        {dp.placeholder}
                      </div>
                    )}
                  </Droppable>
                </DragDropContext>
              ) : (
                filteredNotes.map((note) => renderNoteItem(note))
              )}
              </div>
            </div>
            {/* Draggable splitter: resize note list vs editor canvas. */}
            <div className="relative z-10 w-0 shrink-0">
              <div onMouseDown={onSplitDown} title="Drag to resize" className="absolute inset-y-0 -left-1 w-2 cursor-col-resize hover:bg-indigo-400/40 transition-colors" />
            </div>
            <div className="[container-type:size] flex-1 min-w-0 flex flex-col overflow-hidden">
              {addingNote ? (
                <div className="flex-1 min-h-0 flex flex-col gap-2 px-4 pt-3 pb-4">
                  <input type="text" value={newNoteTitle} onChange={(e) => setNewNoteTitle(e.target.value)} placeholder="Note title" autoFocus className={`${FIELD} shrink-0 !text-sm font-semibold`} />
                  <textarea value={newNoteContent} onChange={(e) => setNewNoteContent(e.target.value)} placeholder="Note content..." className={`${FIELD} flex-1 min-h-0 !h-auto !py-1.5 !text-sm !leading-relaxed resize-none`} />
                  <div className="shrink-0 flex justify-end gap-2">
                    <button onClick={handleAddNote} disabled={!newNoteTitle.trim() && !newNoteContent.trim()} className={`${MAIN} ${LARGE}`}>Save</button>
                    <button onClick={() => (hasDraft ? setAskLeave(true) : discardDraft())} className={`${PLAIN} ${LARGE}`}>Cancel</button>
                  </div>
                </div>
              ) : selectedNote ? (
                <>
                  {/* A heading until it is in use: only then it has the edge of a field. */}
                  <input ref={titleInputRef} type="text" value={editingTitle ? titleValue : selectedNote.title} placeholder="Note title" aria-label="Note title"
                    onFocus={() => { setTitleValue(selectedNote.title); setEditingTitle(true); }}
                    onChange={(e) => { setTitleValue(e.target.value); if (!editingTitle && e.target.value.trim()) editNoteTitle(numericNoteId(selectedNote.id), e.target.value.trim()); }}
                    onBlur={editingTitle ? handleTitleBlur : undefined} onKeyDown={handleTitleKeyDown}
                    className={`${FIELD} shrink-0 !w-auto mx-2 mt-2 mb-1 !px-2 !text-sm font-semibold !border-transparent !bg-transparent enabled:hover:!bg-white/5 focus:!border-indigo-400`} />
                  <div className="flex-1 min-h-0">
                    <Suspense fallback={<div className={`${EMPTY} h-full flex items-center justify-center`}>Loading editor…</div>}>
                      <RichTextEditor value={contentValue} onChange={handleContentChange} dark={!light} />
                    </Suspense>
                  </div>
                  <details className="group shrink-0 border-t border-white/8">
                    <summary className={`h-8 px-4 flex items-center gap-1 text-[11px] font-medium text-white/60 hover:text-white/90 cursor-pointer transition-colors select-none list-none ${RING} focus-visible:ring-inset`}>
                      <ChevronRight size={12} strokeWidth={2} className="-ml-0.5 transition-transform duration-150 motion-reduce:transition-none group-open:rotate-90" aria-hidden="true" />Link to tags…
                    </summary>
                    <div className="max-h-[calc(45cqh-33px)] overflow-y-auto fade-end px-4 pb-4 space-y-2">
                      {tags.length > 5 && <input type="text" value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} placeholder="Search tags…" className={FIELD} />}
                      <div className="flex flex-wrap gap-1.5">
                        {tags.length === 0 && <span className="text-xs text-white/60">No tags yet.</span>}
                        {tags.filter((t) => t.toLowerCase().includes(tagFilter.trim().toLowerCase())).map((tag) => {
                          const linked = linkedTagsForNote(selectedNote.id).includes(tag);
                          return (
                            <button key={tag} onClick={() => handleTagToggle(tag)} aria-pressed={linked}
                              className={`${TAG} !h-6 px-2 max-w-full cursor-pointer transition-colors ${RING} ${linked ? "text-indigo-300 bg-indigo-500/15 hover:bg-indigo-500/25" : "text-white/60 bg-white/5 hover:bg-white/10"}`}>
                              {linked && <Check size={11} strokeWidth={2.5} className="shrink-0" aria-hidden="true" />}<span className="truncate">{tag}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </details>
                </>
              ) : (
                <p className={`${EMPTY} flex-1 flex items-center justify-center px-4`}>Select a note from the list</p>
              )}
            </div>
          </div>
      </WidgetFrame>
      <ConfirmModal
        open={askLeave}
        title="Unsaved new note"
        message={`Your draft will be lost if you leave. Save it first?${newNoteTitle.trim() ? "" : ' (No title yet, it will be saved as "Untitled".)'}`}
        confirmLabel="Save note"
        confirmTone="primary"
        secondaryLabel="Discard"
        cancelLabel="Keep editing"
        onConfirm={() => { setAskLeave(false); void handleAddNote(); }}
        onSecondary={() => { setAskLeave(false); discardDraft(); }}
        onCancel={() => setAskLeave(false)}
      />
      <ConfirmModal
        open={confirmDelete !== null}
        title="Delete Note"
        message={`Are you sure you want to delete: "${confirmDelete?.noteTitle}"?`}
        onConfirm={async () => { if (confirmDelete) { await deleteNoteById(confirmDelete.noteId); setConfirmDelete(null); }}}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}

/** Starts over when all data was replaced: its dialogs hold IDs. */
export default function Notes() {
  return <NotesWidget key={useAppStore((s) => s.dataEpoch)} />;
}
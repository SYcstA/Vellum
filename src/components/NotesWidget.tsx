import { Fragment, lazy, Suspense, useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useAppStore } from "../store/useAppStore";
import { isBlank, noteContentToHtml, stripHtml } from "../utils/notes";
import { Archive, ArchiveRestore, ChevronRight, Circle, CircleCheck, GripVertical, X } from "lucide-react";
import ConfirmModal from "./ConfirmModal";
// TinyMCE is ~1.4 MB: load it only when a note is first opened.
const RichTextEditor = lazy(() => import("./RichTextEditor"));
import { DragDropContext, Droppable, Draggable, type DropResult } from "@hello-pangea/dnd";
import { createPortal } from "react-dom";
import { loadDraft, saveDraft, clearDraft, unsaved } from "../utils/draft";
import WidgetFrame from "./WidgetFrame";
import { useSheet } from "./Overlay";
import { Linked, LinkedList, LinkPicker, type LinkedItem, type PickRow } from "./Links";
import { EMPTY, FIELD, HEADING, IconButton, LARGE, MAIN, Message, PLAIN, RING, SMALL, SOFT } from "./ui";

function NotesWidget() {
  const notes = useAppStore((s) => s.notes);
  const tags = useAppStore((s) => s.tags);
  const tasks = useAppStore((s) => s.tasks);
  const noteTaskLinks = useAppStore((s) => s.noteTaskLinks);
  const highlightedNoteId = useAppStore((s) => s.highlightedNoteId);
  const noteSelectionEpoch = useAppStore((s) => s.noteSelectionEpoch);
  const editNoteTitle = useAppStore((s) => s.editNoteTitle);
  const saveNoteContent = useAppStore((s) => s.saveNoteContent);
  const linkNoteToTagName = useAppStore((s) => s.linkNoteToTagName);
  const setHighlightedNoteId = useAppStore((s) => s.setHighlightedNoteId);
  const unlinkNoteFromTagName = useAppStore((s) => s.unlinkNoteFromTagName);
  const linkNote = useAppStore((s) => s.linkNote);
  const unlinkNote = useAppStore((s) => s.unlinkNote);
  const openTask = useAppStore((s) => s.openTask);
  const deleteNoteById = useAppStore((s) => s.deleteNoteById);
  const setNoteArchived = useAppStore((s) => s.setNoteArchived);
  const addNote = useAppStore((s) => s.addNote);
  const reorderNotes = useAppStore((s) => s.reorderNotes);
  const theme = useAppStore((s) => s.widgetThemeColor);
  const loaded = useAppStore((s) => s.loaded);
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
  const [noteSearch, setNoteSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const pendingNoteAction = useAppStore((s) => s.pendingNoteAction);
  const clearNoteAction = useAppStore((s) => s.clearNoteAction);
  // Resizable list↔editor splitter; width persisted across sessions. Null until it was dragged:
  // a bare "140" is what older versions stored by themselves, a chosen width has its "px".
  const listRef = useRef<HTMLDivElement>(null);
  const [listWidth, setListWidth] = useState<number | null>(() => {
    const v = localStorage.getItem("vellum_notes_list_width");
    return v && v !== "140" ? parseInt(v, 10) || null : null;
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
  const [found, filteredNotes, filteredArchived] = useMemo(() => {
    const found = noteQuery
      ? notes.filter((n) => n.title.toLowerCase().includes(noteQuery) || stripHtml(n.text).toLowerCase().includes(noteQuery))
      : notes;
    return [found, found.filter((n) => !n.archived), found.filter((n) => n.archived)];
  }, [notes, noteQuery]);
  const canReorderNotes = noteQuery === "" && filteredNotes.length > 1;
  const [archivedExpanded, setArchivedExpanded] = useState(false);
  // Also when a search finds nothing else.
  const archivedOpen = archivedExpanded || (noteQuery !== "" && filteredNotes.length === 0);
  // The note that is open is always in sight, also when it has just been archived.
  useEffect(() => { if (selectedNote?.archived) setArchivedExpanded(true); }, [selectedNote?.id, selectedNote?.archived, noteSelectionEpoch]);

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

  const scrolledTo = useRef("");
  useEffect(() => {
    // Once per request; an archived one is drawn only when its list has opened.
    const wanted = `${highlightedNoteId} ${noteSelectionEpoch}`;
    if (!highlightedNoteId || !highlightRef.current || scrolledTo.current === wanted) return;
    scrolledTo.current = wanted;
    highlightRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightedNoteId, noteSelectionEpoch, archivedExpanded, filteredNotes]);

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

  // Linked tasks: open ones first, both in the order of To-Do.
  const byState = [...tasks.filter((t) => !t.completed), ...tasks.filter((t) => t.completed)];
  const linkedIds = new Set(noteTaskLinks.filter((l) => l.noteId === activeNoteId).map((l) => l.taskId));
  const linkedTasks: LinkedItem[] = byState.filter((t) => linkedIds.has(t.id)).map((t) =>
    ({ id: t.id, title: t.text, done: t.completed, icon: t.completed ? CircleCheck : Circle, tone: t.completed ? "text-emerald-300" : undefined }));
  /** The open list and the button that opened it. */
  const [list, setList] = useState<{ all: boolean; by: HTMLElement } | null>(null);
  useEffect(() => setList(null), [activeNoteId, addingNote]);

  const pickGroups = (noteId: string) => {
    const row = (t: typeof tasks[0]): PickRow => {
      const linked = linkedIds.has(t.id), find = t.tags.join(", ");
      return { id: t.id, text: t.text, find, aside: t.completed ? t.completionDate : find, done: t.completed, linked, toggle: () => void (linked ? unlinkNote : linkNote)(noteId, t.id) };
    };
    const tagRow = (tag: string): PickRow => {
      const tagged = tasks.filter((t) => t.tags.includes(tag)), done = tagged.filter((t) => t.completed).length, linked = tagged.filter((t) => linkedIds.has(t.id)).length;
      const all = linked > 0 && linked === tagged.length, count = `${tagged.length} task${tagged.length === 1 ? "" : "s"}`;
      return {
        id: `tag ${tag}`, text: `All tasks tagged ${tag}`, off: tagged.length === 0, linked: all || (linked > 0 && "part"),
        // "Added later" as joinNotes in the store does it.
        about: tagged.length === 0 ? "No tasks yet" : linked > 0 && !all ? `${linked} of ${count} linked` : `${count}${done ? `, ${done} done` : ""}${tagged.length > 1 ? ", plus any added later" : ""}`,
        toggle: () => void (all ? unlinkNoteFromTagName : linkNoteToTagName)(noteId, tag),
      };
    };
    return [{ rows: tasks.filter((t) => !t.completed).map(row) }, { name: "Completed", rows: tasks.filter((t) => t.completed).map(row) }, { name: "Tags", rows: tags.map(tagRow) }];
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

  useEffect(() => { if (listWidth !== null) localStorage.setItem("vellum_notes_list_width", `${listWidth}px`); }, [listWidth]);

  const listLimits = (width: number) => Math.min(400, Math.max(90, width));
  /** For who cannot see the line; set when it gets the keyboard, as the width may still follow the window. */
  const [measured, setMeasured] = useState(140);
  const onSplitKey = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: -10, ArrowRight: 10 }[e.key];
    if (!by || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    setListWidth(listLimits(listRef.current!.offsetWidth + by));
  };

  const onSplitDown = (e: React.MouseEvent) => {
    e.preventDefault();
    splitDragRef.current = { startX: e.clientX, startW: listRef.current!.offsetWidth };
    const move = (ev: MouseEvent) => {
      if (!splitDragRef.current) return;
      const dx = ev.clientX - splitDragRef.current.startX;
      setListWidth(listLimits(splitDragRef.current.startW + dx));
    };
    const up = () => { splitDragRef.current = null; window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // Cancel discards the draft. If there is anything typed, ask first and offer to save it.
  const typed = newNoteTitle.trim() !== "" || !isBlank(newNoteContent);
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
      // Other data (import, Factory Reset): the draft was kept or deleted with the old.
      if (d.adding && useAppStore.getState().dataEpoch === epoch) saveDraft({ title: d.title, content: d.content });
      return savePending();
    };
    unsaved.add(save);
    return () => { unsaved.delete(save); void save(); };
  }, []);

  /** Its pictures do not fit in the draft. */
  const [tooLarge, setTooLarge] = useState(false);
  // Debounced autosave while the New Note form is open.
  useEffect(() => {
    if (!addingNote) return;
    const t = setTimeout(() => setTooLarge(!saveDraft({ title: newNoteTitle, content: newNoteContent })), 600);
    return () => clearTimeout(t);
  }, [addingNote, newNoteTitle, newNoteContent]);

  const discardDraft = () => {
    clearDraft();
    setAddingNote(false); setNewNoteTitle(""); setNewNoteContent("");
  };

  /** Makes way for another note; "Continue draft" brings the draft back. */
  const parkDraft = () => {
    const { adding, title, content } = draftRef.current;
    if (!adding) return;
    saveDraft({ title, content, parked: true });
    setAddingNote(false);
  };
  const openNote = (noteId: string) => { parkDraft(); setActiveNoteId(noteId); setHighlightedNoteId(noteId); };

  const adding = useRef(false);
  const handleAddNote = async () => {
    if (adding.current) return;
    adding.current = true;
    const title = newNoteTitle.trim() || "Untitled";
    const content = isBlank(newNoteContent) ? "" : newNoteContent;
    // A failed save keeps the form and the autosaved draft: nothing is lost.
    const id = await addNote(title, content).finally(() => { adding.current = false; });
    if (!id) return;
    discardDraft();
    setNoteSearch(""); // might hide it
    setHighlightedNoteId(id);
    // The button that had the keyboard is gone.
    setTimeout(() => highlightRef.current?.querySelector<HTMLElement>("[role=button]")?.focus({ preventScroll: true }));
  };

  const newRef = useRef<HTMLButtonElement>(null);
  /** Takes a row away, and the keyboard goes on where it was. */
  const takeAway = (e: React.MouseEvent, change: () => void, stay = false) => {
    // The second click of a double click would hit the note that moved up.
    if (e.detail > 1) return;
    const list = e.currentTarget.closest(".overflow-y-auto")!, rows = () => [...list.querySelectorAll<HTMLElement>("[data-note]")];
    const at = rows().findIndex((row) => row.contains(e.currentTarget));
    change();
    if (!stay) setTimeout(() => { const left = rows(); (left[Math.min(at, left.length - 1)]?.querySelector<HTMLElement>("[role=button]") ?? newRef.current)?.focus(); });
  };
  const archive = (e: React.MouseEvent, note: typeof notes[0]) => takeAway(e, () => void setNoteArchived(note.id, !note.archived), e.detail > 0);
  // After the mouse too: Ctrl+Z brings the note back while the keyboard is in this window.
  const remove = (e: React.MouseEvent, note: typeof notes[0]) => takeAway(e, () => { void savePending(); void deleteNoteById(note.id); });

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
        data-note={note.id} className={`group relative flex items-center rounded-lg transition-colors ${isSelected ? "bg-white/10" : "hover:bg-white/5"}`}>
        <div role="button" tabIndex={0} onClick={() => openNote(note.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (!e.repeat) openNote(note.id); } }}
          aria-current={isSelected || undefined} title={note.title}
          className={`flex-1 min-w-0 h-[30px] pl-3 pr-2 flex items-center rounded-lg cursor-pointer text-[13px] group-hover:pr-[52px] group-focus-within:pr-[52px] [@media(hover:none)]:pr-[52px] ${RING} focus-visible:ring-inset ${isSelected ? "font-medium text-indigo-200" : note.archived ? "text-white/60" : "text-white/80"}`}>
          <span className="flex-1 truncate">{note.title}</span>
        </div>
        {/* In the margin, as in To-Do. It reaches over the first letters, so a click on it opens the note too. */}
        {handleProps && (
          <span {...handleProps} onClick={() => openNote(note.id)} aria-label={`Move ${note.title}`} title="Drag to reorder"
            className={`absolute inset-y-0 left-0 w-6 pl-px flex items-center rounded-lg cursor-grab active:cursor-grabbing text-white/60 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity ${RING} focus-visible:ring-inset`}>
            <GripVertical size={11} strokeWidth={1.75} />
          </span>
        )}
        <div className="absolute right-[3px] flex opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
          <IconButton icon={note.archived ? ArchiveRestore : Archive} name={`${note.archived ? "Restore" : "Archive"} ${note.title}`} title={note.archived ? "Restore note" : "Archive note"} small size={13} onClick={(e) => archive(e, note)} />
          <IconButton icon={X} name={`Delete ${note.title}`} title="Delete note" small size={13} tone="text-white/60 hover:text-red-400" onClick={(e) => remove(e, note)} />
        </div>
      </div>
    );
  };

  // Typing in a note or in the new one draws the window again, but not this. What it calls must not hold the draft: see parkDraft.
  const rows = useMemo(() => (
    <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable] fade-end pl-1 pb-4">
      {loaded && !noteQuery && filteredNotes.length === 0 && <p className={`${EMPTY} pl-1`}>No notes.</p>}
      {noteQuery && found.length === 0 && <p className={`${EMPTY} pl-1`}>No match.</p>}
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
      {/* As Completed in To-Do: collapsible, never draggable. */}
      {filteredArchived.length > 0 && (
        <div className="mt-2">
          <button onClick={() => setArchivedExpanded(!archivedExpanded)} aria-expanded={archivedOpen} title="Archived notes" className={`${HEADING} w-full min-h-[30px] pl-3 pr-2 flex items-center gap-1.5 text-left rounded-lg cursor-pointer transition-colors hover:bg-white/5 ${RING} focus-visible:ring-inset`}>
            <ChevronRight size={16} strokeWidth={1.75} className={`shrink-0 text-white/60 transition-transform duration-150 motion-reduce:transition-none ${archivedOpen ? "rotate-90" : ""}`} />
            <span className="truncate tabular-nums">Archived ({filteredArchived.length})</span>
          </button>
          {archivedOpen && filteredArchived.map((note) => renderNoteItem(note))}
        </div>
      )}
    </div>
  ), [filteredNotes, activeNoteId, highlightedNoteId, archivedExpanded, loaded, theme, setNoteArchived, deleteNoteById]);

  const loadingEditor = <div className={`${EMPTY} h-full flex items-center justify-center`}>Loading editor…</div>;

  return (
    <>
      <WidgetFrame name="notes" title="Notes" minWidth={380} minHeight={280} fallback={{ x: 900, y: 50, width: 480, height: 400 }}>
          <div className="flex-1 flex overflow-hidden">
            <div ref={listRef} style={{ width: listWidth ?? "clamp(140px, 25%, 220px)" }} className="@container shrink-0 flex flex-col border-r border-white/8">
              <div className="shrink-0 px-4 @max-[110px]:px-2 pt-3 pb-2 space-y-2">
                <button ref={newRef} onClick={() => setAddingNote(true)} className={`${SOFT} ${SMALL} w-full !px-0 whitespace-nowrap`}>
                  {typed && !addingNote ? "Continue draft" : "+ New Note"}
                </button>
                <input ref={searchRef} type="text" value={noteSearch} onChange={(e) => setNoteSearch(e.target.value)} placeholder="Search notes…" className={FIELD} />
              </div>
              {rows}
            </div>
            {/* Draggable splitter: resize note list vs editor canvas. */}
            <div className="relative z-10 w-0 shrink-0">
              <div onMouseDown={onSplitDown} onKeyDown={onSplitKey} onFocus={() => setMeasured(listRef.current!.offsetWidth)} title="Drag to resize"
                role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Width of the list" aria-valuenow={listWidth ?? measured} aria-valuemin={90} aria-valuemax={400}
                className={`absolute inset-y-0 -left-1 w-2 cursor-col-resize hover:bg-indigo-400/40 transition-colors ${RING} focus-visible:ring-inset focus-visible:bg-indigo-400/40`} />
            </div>
            <div className="[container-type:size] flex-1 min-w-0 flex flex-col overflow-hidden">
              {addingNote ? (
                <Fragment key="new">
                  <input type="text" value={newNoteTitle} onChange={(e) => setNewNoteTitle(e.target.value)} placeholder="Note title" autoFocus className={`${FIELD} shrink-0 !w-auto mx-4 mt-3 mb-2 !text-sm font-semibold`} />
                  <div className="flex-1 min-h-0">
                    <Suspense fallback={loadingEditor}>
                      <RichTextEditor value={newNoteContent} onChange={setNewNoteContent} dark={theme !== "light"} placeholder="Note content…" />
                    </Suspense>
                  </div>
                  {tooLarge && <Message wrong className="px-4 border-t border-white/8">Too large for a draft. Save the note to keep its pictures.</Message>}
                  <div className="shrink-0 flex justify-end gap-2 px-4 py-3 border-t border-white/8">
                    <button onClick={() => (hasDraft ? setAskLeave(true) : discardDraft())} className={`${PLAIN} ${LARGE}`}>Cancel</button>
                    <button onClick={handleAddNote} disabled={!typed} className={`${MAIN} ${LARGE}`}>Save</button>
                  </div>
                </Fragment>
              ) : selectedNote ? (
                <>
                  {/* A heading until it is in use: only then it has the edge of a field. */}
                  <input ref={titleInputRef} type="text" value={editingTitle ? titleValue : selectedNote.title} placeholder="Note title" aria-label="Note title"
                    onFocus={() => { setTitleValue(selectedNote.title); setEditingTitle(true); }}
                    onChange={(e) => { setTitleValue(e.target.value); if (!editingTitle && e.target.value.trim()) editNoteTitle(numericNoteId(selectedNote.id), e.target.value.trim()); }}
                    onBlur={editingTitle ? handleTitleBlur : undefined} onKeyDown={handleTitleKeyDown}
                    className={`${FIELD} shrink-0 !w-auto mx-2 mt-2 mb-1 !px-2 !text-sm font-semibold !border-transparent !bg-transparent enabled:hover:!bg-white/5 focus:!border-indigo-400`} />
                  <div className="note-links shrink-0 px-4 pb-1.5 flex items-center gap-1">
                    {linkedTasks.length > 0 && <Linked items={linkedTasks} onOpen={openTask} onUnlink={(id) => void unlinkNote(selectedNote.id, id)} onMore={(by) => setList(list ? null : { all: true, by })} />}
                    <button data-add aria-expanded={list?.all === false} onClick={(e) => setList(list?.all === false ? null : { all: false, by: e.currentTarget })}
                      className={`${PLAIN} shrink-0 h-6 px-2 rounded-md text-[11px] ${linkedTasks.length === 0 ? "-ml-2" : ""}`}>+ Link</button>
                  </div>
                  {list && (list.all
                    ? <LinkedList by={list.by} label="Linked tasks" items={linkedTasks} onOpen={openTask} onUnlink={(id) => void unlinkNote(selectedNote.id, id)} onClose={() => setList(null)} />
                    : <LinkPicker by={list.by} label="Link tasks" placeholder="Search tasks and tags…" groups={pickGroups(selectedNote.id)} empty="No tasks yet." onClose={() => setList(null)} />)}
                  <div className="flex-1 min-h-0">
                    <Suspense fallback={loadingEditor}>
                      <RichTextEditor value={contentValue} onChange={handleContentChange} dark={theme !== "light"} />
                    </Suspense>
                  </div>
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
    </>
  );
}

/** Starts over when all data was replaced: what is open in it holds IDs. */
export default function Notes() {
  return <NotesWidget key={useAppStore((s) => s.dataEpoch)} />;
}
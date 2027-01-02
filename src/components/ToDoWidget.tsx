import { useState, useRef, useCallback, useEffect } from "react";
import { useAppStore } from "../store/useAppStore";
import { dayName, fullDay, localDateStr, useLocalToday } from "../utils/date";
import { REPEAT_KINDS, repeatKind, repeatLabel, type RepeatKind } from "../utils/repeat";
import { repeatOnSave } from "../utils/repeatForm";
import { Check, X, Pencil, FileText, ChevronRight, GripVertical, Timer, Repeat, Archive, CalendarArrowDown } from "lucide-react";
import { DragDropContext, Droppable, Draggable, type DropResult } from "@hello-pangea/dnd";
import { createPortal } from "react-dom";
import CategoryCombobox from "./CategoryCombobox";
import DatePicker from "./DatePicker";
import ArchiveDialog from "./ArchiveDialog";
import ReminderNote from "./ReminderNote";
import FocusDialog, { startFromTask } from "./FocusDialog";
import type { FocusTask } from "../utils/focusTimer";
import { taskTiming } from "../utils/taskTiming";
import { validateReminderDate } from "../utils/reminders";
import { Linked, LinkedList, LinkPicker, type LinkedItem, type PickRow } from "./Links";
import { Dialog, useSheet } from "./Overlay";
import { Box, EMPTY, FIELD, HEADING, IconButton, LARGE, MAIN, Message, PLAIN, RING, Select, SMALL, SOFT, TAG } from "./ui";
import TagField from "./TagField";
import WidgetFrame from "./WidgetFrame";

const INPUT = `${FIELD} text-ellipsis`;
const HINT = "text-white/70 bg-white/5";

function ToDoWidget() {
  const tasks = useAppStore((s) => s.tasks);
  const notes = useAppStore((s) => s.notes);
  const noteTaskLinks = useAppStore((s) => s.noteTaskLinks);
  const linkNote = useAppStore((s) => s.linkNote);
  const unlinkNote = useAppStore((s) => s.unlinkNote);
  const addTask = useAppStore((s) => s.addTask);
  const toggleTask = useAppStore((s) => s.toggleTask);
  const editTaskTitle = useAppStore((s) => s.editTaskTitle);
  const editTaskFully = useAppStore((s) => s.editTaskFully);
  const openTask = useAppStore((s) => s.openTask);
  const openNotesWithHighlight = useAppStore((s) => s.openNotesWithHighlight);
  const deleteTaskById = useAppStore((s) => s.deleteTaskById);
  const reorderTasks = useAppStore((s) => s.reorderTasks);
  const activeCategoryFilter = useAppStore((s) => s.activeCategoryFilter);
  const activeDateFilter = useAppStore((s) => s.activeDateFilter);
  const setActiveDateFilter = useAppStore((s) => s.setActiveDateFilter);
  const byDue = useAppStore((s) => s.todoByDue);
  const setByDue = useAppStore((s) => s.setTodoByDue);
  const loaded = useAppStore((s) => s.loaded);
  const loadFailed = useAppStore((s) => s.loadFailed);
  const sheet = useSheet();

  const todayStr = useLocalToday();

  const [draft] = useState(() => useAppStore.getState().taskDraft);
  const [inputTitle, setInputTitle] = useState(draft?.title ?? "");
  const [inputTag, setInputTag] = useState(draft?.tag ?? "");
  const [inputDeadline, setInputDeadline] = useState(draft?.deadline ?? "");
  const [inputRepeat, setInputRepeat] = useState<RepeatKind | "">(draft?.repeat ?? "");
  const [showAddForm, setShowAddForm] = useState(draft !== null);
  const [completedExpanded, setCompletedExpanded] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [focusOn, setFocusOn] = useState<FocusTask | null>(null);
  /** The open list of notes, `all` those linked to the task or the ones to choose from, and what opened it. */
  const [list, setList] = useState<{ taskId: string; all: boolean; by: HTMLElement } | null>(null);
  const [taskSearch, setTaskSearch] = useState("");

  /* Full edit modal state */
  const [fullEditTask, setFullEditTask] = useState<{
    taskId: string;
    title: string;
    category: string;
    deadline: string;
  } | null>(null);
  const [fullEditTitle, setFullEditTitle] = useState("");
  const [fullEditCategory, setFullEditCategory] = useState("");
  const [fullEditDeadline, setFullEditDeadline] = useState("");
  const [fullEditReminder, setFullEditReminder] = useState("");
  const [fullEditRepeat, setFullEditRepeat] = useState<RepeatKind | "">("");
  const [fullEditFailed, setFullEditFailed] = useState(false);
  const [inputReminder, setInputReminder] = useState(draft?.reminder ?? "");
  const [reminderError, setReminderError] = useState("");
  const reminderTime = useAppStore((s) => s.reminderTime);

  const draftRef = useRef(draft);
  draftRef.current = showAddForm ? { title: inputTitle, tag: inputTag, deadline: inputDeadline, repeat: inputRepeat, reminder: inputReminder } : null;
  // Still open in the store: only the display mode changed, and To-Do comes back in the other one.
  useEffect(() => () => {
    const { isToDoOpen, setTaskDraft } = useAppStore.getState();
    setTaskDraft(isToDoOpen ? draftRef.current : null);
  }, []);

  const newButton = useRef<HTMLButtonElement>(null);
  /** What the filters have put in the form. Anything else was typed, and stays. */
  const filled = useRef({ tag: "", deadline: "" });
  const toggleForm = () => {
    if (!showAddForm) {
      if (inputTag === filled.current.tag) setInputTag(activeCategoryFilter);
      if (inputDeadline === filled.current.deadline && inputDeadline !== activeDateFilter) changeInputDeadline(activeDateFilter);
      filled.current = { tag: activeCategoryFilter, deadline: activeDateFilter };
    }
    setShowAddForm(!showAddForm);
  };
  // Tags entered comma-separated → array (trimmed, de-duped, non-empty).
  const parseTags = (raw: string) => Array.from(new Set(raw.split(",").map((t) => t.trim()).filter(Boolean)));
  const handleSave = useCallback(async () => {
    const title = inputTitle.trim();
    const tags = parseTags(inputTag);
    if (tags.length === 0) tags.push("General");
    if (!title) return;
    const bad = validateReminderDate(inputReminder, new Date(), reminderTime);
    if (bad) { setReminderError(bad); return; }
    const { deadline, repeat } = repeatOnSave({ kind: inputRepeat, deadline: inputDeadline, today: localDateStr() });
    // Not saved: the form stays as it is.
    const before = new Set(useAppStore.getState().tasks.map((t) => t.id));
    if (!(await addTask(title, tags, deadline || undefined, inputReminder || undefined, repeat))) return;
    setInputRepeat(""); setInputTitle(""); setInputTag(""); setInputDeadline(""); setInputReminder(""); setReminderError(""); setShowAddForm(false);
    filled.current = { tag: "", deadline: "" };
    const added = useAppStore.getState().tasks.filter((t) => !before.has(t.id)).pop();
    if (added) openTask(added.id);
    // Not to the new task: a second Enter would finish it.
    newButton.current?.focus();
  }, [inputTitle, inputTag, inputDeadline, inputReminder, inputRepeat, reminderTime, addTask, openTask]);
  const handleToggle = (taskId: string, currentlyCompleted: boolean) => toggleTask(parseInt(taskId.replace("t", ""), 10), currentlyCompleted);
  const handleDoubleClick = (taskId: string, currentText: string) => { clearTimeout(titleClick.current); setList(null); setEditingTaskId(taskId); setEditValue(currentText); };
  const handleEditBlur = async () => {
    // Not saved: the field stays.
    if (editingTaskId && editValue.trim() && !(await editTaskTitle(parseInt(editingTaskId.replace("t", ""), 10), editValue.trim()))) return;
    setEditingTaskId(null); setEditValue("");
  };
  const handleEditKeyDown = (e: React.KeyboardEvent) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setEditingTaskId(null); setEditValue(""); } };
  const linkedNotes = (taskId: string): LinkedItem[] => {
    const ids = new Set(noteTaskLinks.filter((l) => l.taskId === taskId).map((l) => l.noteId));
    return notes.filter((n) => ids.has(n.id)).map((n) => ({ id: n.id, title: n.title, icon: n.archived ? Archive : FileText }));
  };
  const noteRow = (n: typeof notes[0], taskId: string): PickRow => {
    const linked = noteTaskLinks.some((l) => l.taskId === taskId && l.noteId === n.id);
    return { id: n.id, text: n.title, linked, toggle: () => void (linked ? unlinkNote : linkNote)(n.id, taskId, "todo") };
  };
  const titleClick = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(titleClick.current), []);
  /** Not at once: it may be the first click of a double click, for which Windows gives half a second. The tags of the notes do not wait. */
  const handleTaskClick = (taskId: string, by: HTMLElement) => {
    clearTimeout(titleClick.current);
    titleClick.current = setTimeout(() => {
      const linked = linkedNotes(taskId);
      if (linked.length === 1) openNotesWithHighlight(linked[0].id);
      else if (linked.length > 1) setList({ taskId, all: true, by });
    }, 500);
  };

  // A task opened from a note: whatever hides it gives way, and it stands out for a moment.
  const shownTask = useAppStore((s) => s.shownTask);
  const [marked, setMarked] = useState<{ id: string; focus: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shownTask) return;
    const { clearShownTask } = useAppStore.getState();
    clearShownTask();
    const task = tasks.find((t) => t.id === shownTask.id);
    if (!task) return;
    if (!inCategory(task)) useAppStore.getState().setActiveCategoryFilter("");
    if (!onDate(task)) setActiveDateFilter("");
    if (!isFound(task)) setTaskSearch("");
    if (task.completed) setCompletedExpanded(true);
    setMarked({ id: task.id, focus: shownTask.focus });
  }, [shownTask]);
  useEffect(() => {
    if (!marked) return;
    const row = () => listRef.current!.querySelector(`[data-task="${marked.id}"]`);
    const show = () => row()?.scrollIntoView({ block: "center" });
    show();
    if (marked.focus) row()?.querySelector<HTMLElement>("input")?.focus({ preventScroll: true });
    // A window that opens for it gets its size only after this.
    const watch = new ResizeObserver(show);
    watch.observe(listRef.current!);
    const t = setTimeout(() => setMarked(null), 2000);
    return () => { clearTimeout(t); watch.disconnect(); };
  }, [marked]);

  // A repeat hangs off its deadline, so clearing the date turns it off.
  const changeInputDeadline = (val: string) => { setInputDeadline(val); if (!val) setInputRepeat(""); };
  const changeEditDeadline = (val: string) => { setFullEditDeadline(val); if (!val) setFullEditRepeat(""); };

  const repeatSelect = (value: RepeatKind | "", onChange: (kind: RepeatKind | "") => void) => (
    <Select icon={Repeat} value={value} onChange={(e) => onChange(e.target.value as RepeatKind | "")} aria-label="Repeat" title="Repeat" className="grow">
      <option value="">None</option>
      {REPEAT_KINDS.map((kind) => <option key={kind} value={kind}>{repeatLabel(kind)}</option>)}
    </Select>
  );

  /** At once: Undo brings it back. The keyboard goes on to the next row. */
  const remove = (e: React.MouseEvent, taskId: string) => {
    // The second click of a double click would hit the task that moved up.
    if (e.detail > 1) return;
    const rows = [...listRef.current!.querySelectorAll<HTMLElement>("[data-task]")];
    const at = rows.findIndex((r) => r.dataset.task === taskId);
    ((rows[at + 1] ?? rows[at - 1])?.querySelector("input") ?? newButton.current)?.focus();
    void deleteTaskById(taskId);
  };

  /* Full edit handlers */
  const openFullEdit = (task: typeof tasks[0]) => {
    setFullEditTask({ taskId: task.id, title: task.text, category: task.tags.join(", "), deadline: task.deadlineDate || "" });
    setFullEditTitle(task.text);
    setFullEditCategory(task.tags.join(", "));
    setFullEditDeadline(task.deadlineDate || "");
    setFullEditReminder(task.reminderDate || "");
    setFullEditRepeat(task.repeat ? repeatKind(task.repeat) : "");
    setReminderError("");
    setFullEditFailed(false);
  };

  const saveFullEdit = async () => {
    if (!fullEditTask) return;
    const title = fullEditTitle.trim();
    const tags = parseTags(fullEditCategory);
    if (tags.length === 0) tags.push("General");
    if (!title) return;
    const numId = parseInt(fullEditTask.taskId.replace("t", ""), 10);
    // Only a CHANGED reminder date is checked, so an old past one never blocks other edits.
    const current = tasks.find((t) => t.id === fullEditTask.taskId);
    const saved = current?.reminderDate || "";
    const bad = fullEditReminder !== saved ? validateReminderDate(fullEditReminder, new Date(), reminderTime) : null;
    if (bad) { setReminderError(bad); return; }
    const { deadline, repeat } = repeatOnSave({ kind: fullEditRepeat, deadline: fullEditDeadline, saved: { repeat: current?.repeat, deadline: current?.deadlineDate }, today: localDateStr() });
    if (!(await editTaskFully(numId, title, tags, deadline || undefined, fullEditReminder || undefined, repeat))) { setFullEditFailed(true); return; }
    setReminderError("");
    setFullEditTask(null);
  };

  const cancelFullEdit = () => {
    setFullEditTask(null);
  };
  const fullEditChanged = () => {
    const t = tasks.find((x) => x.id === fullEditTask!.taskId);
    return fullEditTitle !== fullEditTask!.title || fullEditCategory !== fullEditTask!.category || fullEditDeadline !== fullEditTask!.deadline
      || fullEditReminder !== (t?.reminderDate || "") || fullEditRepeat !== (t?.repeat ? repeatKind(t.repeat) : "");
  };

  // A task matches the active filters when it satisfies BOTH the category filter
  // and the date filter (deadline OR completion falling on the picked date).
  const taskQuery = taskSearch.trim().toLowerCase();
  const inCategory = (t: typeof tasks[0]) => !activeCategoryFilter || t.tags.includes(activeCategoryFilter);
  const onDate = (t: typeof tasks[0]) => !activeDateFilter || t.deadlineDate === activeDateFilter || t.completionDate === activeDateFilter;
  const isFound = (t: typeof tasks[0]) => !taskQuery || t.text.toLowerCase().includes(taskQuery) || t.tags.some((tg) => tg.toLowerCase().includes(taskQuery));
  const matchesFilters = (t: typeof tasks[0]) => inCategory(t) && onDate(t) && isFound(t);
  const inOrder = tasks.filter((t) => !t.completed && matchesFilters(t));
  // Overdue, today, later, and then those without a deadline. Those of one day stay as they were dragged.
  const filteredPending = byDue ? [...inOrder].sort((a, b) => (a.deadlineDate || "9999").localeCompare(b.deadlineDate || "9999")) : inOrder;
  const filteredCompleted = tasks.filter((t) => t.completed && matchesFilters(t));

  // Also when a search or a day finds nothing else.
  const completedOpen = completedExpanded || ((taskQuery !== "" || activeDateFilter !== "") && filteredPending.length === 0);

  // Drag-reorder is only valid on the natural pending order (no active filter/
  // search or sorting reshuffling the list). Disable the grip when one is on.
  const canReorderTasks = !byDue && !activeCategoryFilter && !activeDateFilter && !taskQuery && filteredPending.length > 1;

  const onTasksDragEnd = (result: DropResult) => {
    if (!result.destination || result.destination.index === result.source.index) return;
    const ids = filteredPending.map((t) => t.id);
    const [moved] = ids.splice(result.source.index, 1);
    ids.splice(result.destination.index, 0, moved);
    reorderTasks(ids);
  };

  const renderTask = (
    task: typeof tasks[0],
    isCompleted: boolean,
    drag?: { dragRef?: (el: HTMLElement | null) => void; dragProps?: { style?: React.CSSProperties }; handleProps?: object | null; isDragging?: boolean }
  ) => {
    const isEditing = editingTaskId === task.id;
    // Reactive via todayStr. `isCompleted` is the list the row sits in.
    const timing = taskTiming({ ...task, completed: isCompleted }, todayStr);
    const isOverdue = timing === "overdue";
    const completedLate = timing === "done-late";
    const linked = linkedNotes(task.id);
    return (
      <div key={task.id} ref={drag?.dragRef} {...drag?.dragProps} style={{ ...drag?.dragProps?.style, ...(drag?.isDragging && sheet) }}
        data-task={task.id} data-marked={marked?.id === task.id || undefined}
        className={`task group relative flex items-start gap-2.5 pl-3 pr-2 py-1.5 rounded-lg transition-colors ${marked?.id === task.id ? "bg-indigo-400/12" : "hover:bg-white/5"}`}>
        {/* In the margin, so that every checkbox stands under the fields; the checkbox lies on top of it. No <button>: from one the drag library starts no drag. */}
        {drag?.handleProps !== undefined && (
          <span {...drag?.handleProps} aria-label={`Move ${task.text}`} title="Drag to reorder"
            className={`absolute inset-y-0 left-0 w-7 pl-px flex justify-start pt-[9px] rounded-lg cursor-grab active:cursor-grabbing text-white/60 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity ${RING}`}>
            <GripVertical size={11} strokeWidth={1.75} />
          </span>
        )}
        <span className={`relative flex mt-0.5 ${drag?.handleProps ? "[&>.check-box::after]:!left-0" : ""}`}>
          <Box checked={isCompleted} onChange={() => handleToggle(task.id, isCompleted)} onKeyDown={(e) => { if (e.key === "Enter" && !e.repeat) handleToggle(task.id, isCompleted); }}
            aria-label={task.text} title={isCompleted ? "Reopen task" : "Mark as completed"} />
        </span>
        <div className="flex-1 min-w-0">
          {/* Over the end of the first line, which fades there (App.css) and by its mask would lie on top. Beside it where there is no hover and they always show. */}
          <div className="absolute z-10 right-1 top-1.5 [@media(hover:none)]:static [@media(hover:none)]:float-right [@media(hover:none)]:-mr-1 [@media(hover:none)]:pl-2 flex h-5 items-center transition-opacity opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
            {!isCompleted && <IconButton icon={Timer} name={`Focus on ${task.text}`} title="Focus on this task" small onClick={() => { const it = { id: task.id, title: task.text }; if (!startFromTask(it)) setFocusOn(it); }} />}
            <IconButton icon={FileText} name={`Link notes to ${task.text}`} title="Link notes" small data-add aria-expanded={list?.taskId === task.id && !list.all} onClick={(e) => setList(list?.taskId === task.id && !list.all ? null : { taskId: task.id, all: false, by: e.currentTarget })} />
            <IconButton icon={Pencil} name={`Edit ${task.text}`} title="Edit task details" small size={13} onClick={() => openFullEdit(task)} />
            <IconButton icon={X} name={`Delete ${task.text}`} title="Delete task" small tone="text-white/60 hover:text-red-400" onClick={(e) => remove(e, task.id)} />
          </div>
          {isEditing ? (
            <input type="text" value={editValue} onChange={(e) => setEditValue(e.target.value)} onBlur={handleEditBlur} onKeyDown={handleEditKeyDown} autoFocus className={`${FIELD} block !w-[calc(100%-104px)] !h-[26px] !px-1.5 -ml-[7px] -my-[3px]`} placeholder="Edit task" />
          ) : (
            <p className={`task-title text-[13px] leading-5 break-words ${linked.length > 0 ? "cursor-pointer" : ""} ${isCompleted ? "text-white/60 line-through" : "text-white/90"}`}
              onClick={(e) => handleTaskClick(task.id, e.currentTarget)} onDoubleClick={() => handleDoubleClick(task.id, task.text)}
              title={linked.length > 0 ? "Click for linked notes • Double-click to edit" : "Double-click to edit"}>
              {task.text}
            </p>
          )}
          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            {task.tags.map((tag) => (
              <span key={tag} className={`${TAG} min-w-0 max-w-full ${isCompleted ? HINT : "text-indigo-300 bg-indigo-500/15"}`}><span className="truncate">{tag}</span></span>
            ))}
            {task.deadlineDate && (
              <span className={`${TAG} ${isOverdue ? "text-red-300 bg-red-500/15 in-data-[theme=light]:bg-red-500/10" : timing === "due-today" ? "warn bg-amber-500/15" : HINT}`} title={`Deadline: ${fullDay(task.deadlineDate)}`}>
                {dayName(task.deadlineDate, todayStr)}{isOverdue ? " · overdue" : ""}
              </span>
            )}
            {!isCompleted && task.repeat && <span className={`${TAG} ${HINT}`}><Repeat size={10} strokeWidth={2} /> {repeatLabel(task.repeat)}</span>}
            {task.completionDate && <span className={`${TAG} ${completedLate ? "warn bg-amber-500/15" : "text-emerald-300 bg-emerald-500/15"}`} title={`Completed ${completedLate ? "late" : "on time"}, ${fullDay(task.completionDate)}`}><Check size={11} strokeWidth={2.5} /> {dayName(task.completionDate, todayStr)}{completedLate ? " · late" : ""}</span>}
            {linked.length > 0 && <Linked items={linked} onOpen={openNotesWithHighlight} onUnlink={(id) => void unlinkNote(id, task.id, "todo")} onMore={(by) => setList(list ? null : { taskId: task.id, all: true, by })} className="grow basis-40" />}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <WidgetFrame name="todo" title="To-Do" minWidth={320} minHeight={280} fallback={{ x: 50, y: 50, width: 420, height: 400 }}
        headerExtra={(loaded || !loadFailed) && <button ref={newButton} onClick={toggleForm} className={`${SOFT} ${SMALL}`}>{showAddForm ? "Close" : "New"}</button>}>
        {/* With the form open the fixed part can be higher than the window: then everything scrolls. */}
        <div className={`flex-1 min-h-0 flex flex-col ${showAddForm ? "overflow-y-auto fade-end" : ""}`}>
          <div className="shrink-0 px-4 py-3 space-y-2 border-b border-white/8">
            {showAddForm && (
              <div className="pb-2 space-y-2">
                <input type="text" value={inputTitle} onChange={(e) => setInputTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") handleSave(); }} placeholder="Task title…" autoFocus className={INPUT} />
                <div className="flex gap-2">
                  <div className="flex-1 min-w-0">
                    <TagField value={inputTag} onChange={setInputTag} onEnter={() => void handleSave()} />
                  </div>
                  <DatePicker value={inputDeadline} onChange={changeInputDeadline} />
                </div>
                {/* The two part when the window is narrow. */}
                <div className="flex flex-wrap gap-2">
                  <div className="grow-[99] basis-48">
                    <DatePicker value={inputReminder} onChange={(val) => { setInputReminder(val); setReminderError(""); }} placeholder="Remind me on… (optional)" minDate={todayStr} />
                  </div>
                  {repeatSelect(inputRepeat, setInputRepeat)}
                </div>
                {reminderError ? <p role="alert" className="text-[11px] text-red-300">{reminderError}</p> : <ReminderNote date={inputReminder} />}
                <button onClick={handleSave} disabled={!inputTitle.trim()} className={`${MAIN} ${LARGE} w-full`}>+ Add Task</button>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <div className="flex-1 min-w-0"><CategoryCombobox /></div>
              <input type="text" value={taskSearch} onChange={(e) => setTaskSearch(e.target.value)} placeholder="Search tasks…" className={`${INPUT} flex-1 min-w-0`} />
              <IconButton icon={CalendarArrowDown} name="Sort by deadline" aria-pressed={byDue} tone={byDue ? "text-indigo-300 bg-white/10" : undefined} onClick={() => setByDue(!byDue)} />
            </div>
            {activeDateFilter && (
              <div className="flex items-center gap-2 text-[11px] font-medium tabular-nums text-indigo-300 bg-indigo-400/15 rounded-lg pl-2.5 pr-1 py-0.5">
                <span className="flex-1 truncate">Showing tasks for {fullDay(activeDateFilter)}</span>
                <IconButton icon={X} name="Clear date filter" small tone="text-indigo-300" onClick={() => setActiveDateFilter("")} />
              </div>
            )}
          </div>
          <div ref={listRef} className={`flex-1 ${showAddForm ? "min-h-32" : "min-h-0"} overflow-y-auto [scrollbar-gutter:stable] fade-end pl-1 pt-1.5 pb-4`}>
            {filteredPending.length === 0 && filteredCompleted.length === 0 ? (
              loaded && <p className={`${EMPTY} pl-3 pr-0 break-words`}>{taskQuery ? `No tasks match "${taskSearch}".` : activeDateFilter ? `No tasks for ${fullDay(activeDateFilter)}.` : activeCategoryFilter ? `No tasks tagged "${activeCategoryFilter}".` : "No tasks yet. Click '+ New' to add one!"}</p>
            ) : (
              <>
                {/* Pending: drag-reorder when no filter active; otherwise static. */}
                <DragDropContext onDragEnd={onTasksDragEnd}>
                  <Droppable droppableId="pending-tasks" isDropDisabled={!canReorderTasks}>
                    {(dp) => (
                      <div ref={dp.innerRef} {...dp.droppableProps}>
                        {filteredPending.map((task, idx) => (
                          <Draggable key={task.id} draggableId={task.id} index={idx} isDragDisabled={!canReorderTasks}>
                            {(drag, snapshot) => {
                              const node = renderTask(task, false, { dragRef: drag.innerRef, dragProps: drag.draggableProps, handleProps: canReorderTasks ? drag.dragHandleProps : undefined, isDragging: snapshot.isDragging });
                              // Portal the dragging clone to <body>: Rnd wraps widgets in a
                              // CSS transform, which otherwise offsets the fixed-position
                              // drag clone (flies right / vanishes).
                              return snapshot.isDragging ? createPortal(node, document.body) : node;
                            }}
                          </Draggable>
                        ))}
                        {dp.placeholder}
                      </div>
                    )}
                  </Droppable>
                </DragDropContext>

                {/* Completed: collapsible, never draggable. */}
                {filteredCompleted.length > 0 && (
                  <div className="mt-2">
                    <button onClick={() => setCompletedExpanded(!completedExpanded)} aria-expanded={completedOpen} className={`${HEADING} w-full min-h-[30px] pl-3 pr-2 flex items-center gap-2.5 text-left rounded-lg cursor-pointer transition-colors hover:bg-white/5 ${RING} focus-visible:ring-inset`}>
                      <ChevronRight size={16} strokeWidth={1.75} className={`text-white/60 transition-transform duration-150 motion-reduce:transition-none ${completedOpen ? "rotate-90" : ""}`} />
                      <span className="tabular-nums">Completed ({filteredCompleted.length})</span>
                    </button>
                    {completedOpen && filteredCompleted.map((task) => renderTask(task, true))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </WidgetFrame>

      {/* Full edit modal */}
      {fullEditTask && (
        <Dialog title="Edit Task" onClose={cancelFullEdit} onBackdrop={fullEditChanged() ? undefined : cancelFullEdit} actions={<>
          <button onClick={cancelFullEdit} className={`${PLAIN} ${LARGE}`}>Cancel</button>
          <button onClick={saveFullEdit} disabled={!fullEditTitle.trim()} className={`${MAIN} ${LARGE}`}>Save</button>
        </>}>
            <div className="space-y-2">
              <input type="text" value={fullEditTitle} onChange={(e) => setFullEditTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void saveFullEdit(); }} placeholder="Task title…" autoFocus className={INPUT} />
              <TagField value={fullEditCategory} onChange={setFullEditCategory} onEnter={() => void saveFullEdit()} />
              <div className="pt-2 grid grid-cols-[auto_1fr_24px] items-center gap-x-2 gap-y-2 text-[13px] text-white/70">
                <span>Deadline:</span>
                <DatePicker value={fullEditDeadline} onChange={changeEditDeadline} />
                {fullEditDeadline ? <IconButton icon={X} name="Clear deadline" small tone="text-white/60 hover:text-red-400" onClick={() => changeEditDeadline("")} /> : <i />}
                <span>Repeat:</span>
                {repeatSelect(fullEditRepeat, setFullEditRepeat)}
                <i />
                <span>Remind on:</span>
                <DatePicker value={fullEditReminder} onChange={(val) => { setFullEditReminder(val); setReminderError(""); }} placeholder="None" label="Remind on" minDate={todayStr} />
                {fullEditReminder ? <IconButton icon={X} name="Clear reminder" small tone="text-white/60 hover:text-red-400" onClick={() => { setFullEditReminder(""); setReminderError(""); }} /> : <i />}
              </div>
              {reminderError ? <p role="alert" className="text-[11px] text-red-300">{reminderError}</p> : <ReminderNote date={fullEditReminder} />}
              {fullEditFailed && <Message wrong>Could not save.</Message>}
            </div>
        </Dialog>
      )}

      <ArchiveDialog />

      {focusOn && <FocusDialog task={focusOn} onClose={() => setFocusOn(null)} />}

      {list && (list.all
        ? <LinkedList by={list.by} label="Linked notes" items={linkedNotes(list.taskId)} onOpen={openNotesWithHighlight} onUnlink={(id) => void unlinkNote(id, list.taskId, "todo")} onClose={() => setList(null)} />
        : <LinkPicker by={list.by} label="Link notes" placeholder="Search notes…" empty="No notes yet." onClose={() => setList(null)}
            groups={[{ rows: notes.filter((n) => !n.archived).map((n) => noteRow(n, list.taskId)) }, { name: "Archived", rows: notes.filter((n) => n.archived).map((n) => noteRow(n, list.taskId)) }]} />)}
    </>
  );
}

/** Starts over when all data was replaced: its dialogs hold IDs. */
export default function ToDo() {
  return <ToDoWidget key={useAppStore((s) => s.dataEpoch)} />;
}
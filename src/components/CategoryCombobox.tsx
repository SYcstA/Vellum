import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { usePlacedPopup } from "../utils/popup";
import { useAppStore, type Task } from "../store/useAppStore";
import { ChevronDown, Pencil, X, Plus } from "lucide-react";
import ConfirmModal from "./ConfirmModal";
import { POPUP, useSheet } from "./Overlay";
import { choice, EMPTY, FIELD, IconButton, RING } from "./ui";

/** What deleting the tag does to the tasks: only those without another tag go with it. */
function deleteQuestion(tag: string | null, tasks: Task[]): string {
  const tagged = tasks.filter((t) => t.tags.includes(tag!));
  const gone = tagged.filter((t) => t.tags.length === 1).length, kept = tagged.length - gone;
  return [
    `Delete the tag "${tag}"?`,
    tagged.length === 0 && "No task has it.",
    gone > 0 && (gone === 1 ? "1 task has no other tag and is deleted too." : `${gone} tasks have no other tag and are deleted too.`),
    kept > 0 && (kept === 1 ? "1 task has other tags and only loses this one." : `${kept} tasks have other tags and only lose this one.`),
  ].filter(Boolean).join(" ");
}

function CategoryCombobox() {
  const tasks = useAppStore((s) => s.tasks);
  const tags = useAppStore((s) => s.tags);
  const activeCategoryFilter = useAppStore((s) => s.activeCategoryFilter);
  const sheet = useSheet();
  const setActiveCategoryFilter = useAppStore((s) => s.setActiveCategoryFilter);
  const renameCategoryAction = useAppStore((s) => s.renameCategoryAction);
  const deleteCategoryAction = useAppStore((s) => s.deleteCategoryAction);
  const addCategoryAction = useAppStore((s) => s.addCategoryAction);

  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [editingCat, setEditingCat] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [renameError, setRenameError] = useState("");
  /** Enter ends the renaming, not a click elsewhere: then the keyboard goes back to the field if it fails. */
  const byEnter = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node) && !panelRef.current?.contains(e.target as Node)) {
        setIsOpen(false);
        setSearch("");
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Filter tags based on search
  const filteredTags = search.trim()
    ? tags.filter((t) => t.toLowerCase().includes(search.trim().toLowerCase()))
    : tags;

  const sameName = tags.find((t) => t.toLowerCase() === search.trim().toLowerCase());
  const isNewCategory = search.trim() && !sameName;

  usePlacedPopup(isOpen && !confirmDelete, containerRef, panelRef, { minWidth: 260, minHeight: 120 }, [filteredTags.length, isNewCategory, renameError]);

  /** Once it is drawn. Only the last one asked for: the search field must not take the keyboard from a name that is being changed. */
  const focusTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const focusSoon = (field: React.RefObject<HTMLInputElement | null>) => {
    clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => field.current?.focus(), 50);
  };

  const handleSelect = (tag: string, toggle = true) => {
    setActiveCategoryFilter(toggle && tag === activeCategoryFilter ? "" : tag);
    closeList();
  };
  /** The keyboard goes back to the button of the list. */
  const closeList = () => {
    setIsOpen(false);
    setSearch("");
    containerRef.current?.querySelector("button")?.focus();
  };

  const [createError, setCreateError] = useState("");
  const handleCreateNew = async () => {
    if (!search.trim()) return;
    try {
      await addCategoryAction(search.trim());
    } catch (err) {
      console.error("addCategoryAction failed:", err);
      setCreateError("Could not save.");
      return;
    }
    setActiveCategoryFilter(search.trim());
    closeList();
  };

  const handleStartRename = (e: React.MouseEvent, tag: string) => {
    e.stopPropagation();
    setEditingCat(tag);
    setEditValue(tag);
    setRenameError("");
    focusSoon(editInputRef);
  };

  const handleRenameBlur = async () => {
    const name = editValue.trim(), back = byEnter.current;
    byEnter.current = false;
    if (editingCat && name && name !== editingCat) {
      const error = tags.some((t) => t !== editingCat && t.toLowerCase() === name.toLowerCase()) ? "A tag with this name already exists"
        : (await renameCategoryAction(editingCat, name)) ? "" : "Could not save.";
      setRenameError(error);
      if (error) { if (back) editInputRef.current?.focus(); return; }
    }
    setEditingCat(null);
    setEditValue("");
  };

  const handleRenameKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") { byEnter.current = true; (e.target as HTMLInputElement).blur(); }
    if (e.key === "Escape") setEditingCat(null);
  };

  const handleDeleteClick = (e: React.MouseEvent, tag: string) => {
    e.stopPropagation();
    setConfirmDelete(tag);
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    try {
      await deleteCategoryAction(target);
    } catch { /* To-Do says that it was not saved, and the question would lie over that. */ }
    closeQuestion();
  };
  /** The list comes back with new buttons, so the keyboard goes to its field. A mouse press on the question has closed the list: then to its button. */
  const closeQuestion = () => {
    setConfirmDelete(null);
    clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => (inputRef.current ?? containerRef.current?.querySelector("button"))?.focus(), 50);
  };

  // The list sits at the end of <body>, so Tab has to be brought back to its button.
  const handlePanelKeyDown = (e: React.KeyboardEvent) => {
    const last = [...panelRef.current!.querySelectorAll("button, input")].pop();
    const back = e.key === "Tab" && e.shiftKey && e.target === inputRef.current;
    if (!(e.key === "Escape" && !editingCat) && !back && !(e.key === "Tab" && !e.shiftKey && e.target === last)) return;
    if (e.key === "Escape" || back) e.preventDefault();
    if (e.key === "Escape") e.stopPropagation();
    closeList();
  };

  const toggleOpen = () => {
    setIsOpen(!isOpen);
    if (!isOpen) {
      setEditingCat(null);
      focusSoon(inputRef);
    } else {
      setSearch("");
    }
  };

  return (
    <>
      <div ref={containerRef} className="relative">
        {/* Trigger button */}
        <button
          onClick={toggleOpen}
          className={`w-full h-8 flex items-center gap-2 px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-[13px] text-white/90 transition-colors cursor-pointer ${RING}`}
          aria-expanded={isOpen}
          title="Filter by tag"
        >
          <span className="flex-1 text-left truncate">
            {activeCategoryFilter || "All tags"}
          </span>
          <ChevronDown size={13} strokeWidth={2} className="text-white/60" />
        </button>

        {/* Dropdown */}
        {isOpen && !confirmDelete && createPortal(
          <div ref={panelRef} data-popup="" onKeyDown={handlePanelKeyDown} className={`${POPUP} flex flex-col overflow-hidden`} style={sheet}>
            {/* Search input */}
            <div className="p-1.5 border-b border-white/8">
              <input
                ref={inputRef}
                type="text"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setCreateError(""); }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  if (sameName) handleSelect(sameName, false);
                  else void handleCreateNew();
                }}
                placeholder="Search or create..."
                title="Search or create tag"
                className={FIELD}
              />
              {createError && <p role="alert" className="px-1 pt-1.5 text-[11px] leading-snug text-red-300">{createError}</p>}
            </div>

            {/* Options list */}
            <div className="min-h-0 max-h-48 overflow-y-auto fade-end p-1 pb-4">
              {/* "All tags" option */}
              <button
                onClick={() => handleSelect("")}
                className={choice(!activeCategoryFilter)}
              >
                All tags
              </button>

              {filteredTags.map((tag) => (
                <div
                  key={tag}
                  className={`group ${choice(activeCategoryFilter === tag)} !py-0`}
                  onClick={() => handleSelect(tag)}
                >
                  {editingCat === tag ? (
                    <div className="flex-1 min-w-0" onClick={(e) => e.stopPropagation()}>
                      <input
                        ref={editInputRef}
                        type="text"
                        value={editValue}
                        onChange={(e) => { setEditValue(e.target.value); setRenameError(""); }}
                        onBlur={handleRenameBlur}
                        onKeyDown={handleRenameKeyDown}
                        className={`${FIELD} !h-6 !px-1.5 !text-xs`}
                        placeholder="Rename tag"
                      />
                      {renameError && <p role="alert" className="py-1 text-[11px] leading-snug text-red-300">{renameError}</p>}
                    </div>
                  ) : (
                    <button className={`flex-1 min-w-0 min-h-[30px] -ml-2 pl-2 truncate text-left rounded-lg cursor-pointer ${RING} focus-visible:ring-inset`}>{tag}</button>
                  )}
                  <div className="flex -mr-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity">
                    <IconButton icon={Pencil} name={`Rename ${tag}`} title="Rename tag" small size={12} onClick={(e) => handleStartRename(e, tag)} />
                    <IconButton icon={X} name={`Delete ${tag}`} title="Delete tag" small size={13} tone="text-white/60 hover:text-red-400" onClick={(e) => handleDeleteClick(e, tag)} />
                  </div>
                </div>
              ))}

              {/* Create new option */}
              {isNewCategory && (
                <button
                  onClick={handleCreateNew}
                  className={choice()}
                >
                  <Plus size={13} strokeWidth={2} className="shrink-0 text-indigo-300" />
                  <span>Press Enter to create "<strong>{search.trim()}</strong>"</span>
                </button>
              )}

              {filteredTags.length === 0 && !isNewCategory && (
                <p className={EMPTY}>No matching tags</p>
              )}
            </div>
          </div>,
          document.body
        )}
      </div>

      <ConfirmModal
        open={confirmDelete !== null}
        title="Delete Tag"
        message={deleteQuestion(confirmDelete, tasks)}
        confirmLabel="Delete"
        careful
        onConfirm={handleConfirmDelete}
        onCancel={closeQuestion}
      />
    </>
  );
}

export default CategoryCombobox;
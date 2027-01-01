import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAppStore } from "../store/useAppStore";
import { usePlacedPopup } from "../utils/popup";
import { POPUP, useSheet } from "./Overlay";
import { choice, FIELD } from "./ui";

/** The tags of a task, with commas between them. Suggests for the one that is being typed. */
function TagField({ value, onChange, onEnter }: { value: string; onChange: (value: string) => void; onEnter: () => void }) {
  const tags = useAppStore((s) => s.tags);
  const sheet = useSheet();
  const id = useId();
  const [open, setOpen] = useState(false);
  /** The suggestion the arrows are on. Without one Enter saves. */
  const [at, setAt] = useState(-1);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const cut = value.lastIndexOf(",") + 1;
  const typed = value.slice(cut).trim().toLowerCase();
  const taken = value.slice(0, cut).split(",").map((t) => t.trim().toLowerCase());
  const offered = typed ? tags.filter((t) => t.toLowerCase().includes(typed) && !taken.includes(t.toLowerCase()) && t !== value.slice(cut).trim()) : [];
  const shown = open && offered.length > 0;
  usePlacedPopup(shown, field, list, { minHeight: 70 }, [offered.length]);

  const pick = (tag: string) => { onChange(`${value.slice(0, cut)}${cut ? " " : ""}${tag}`); setOpen(false); setAt(-1); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (shown && step) {
      e.preventDefault();
      const next = at < 0 && step < 0 ? offered.length - 1 : (at + step + offered.length) % offered.length;
      setAt(next);
      list.current!.children[next].scrollIntoView?.({ block: "nearest" });
    } else if (shown && e.key === "Escape") {
      e.preventDefault(); e.stopPropagation();
      setOpen(false);
    } else if (e.key === "Enter") {
      if (shown && at >= 0) pick(offered[at]);
      else onEnter();
    }
  };

  return (
    <>
      <input ref={field} type="text" value={value} onChange={(e) => { onChange(e.target.value); setOpen(true); setAt(-1); }} onKeyDown={onKeyDown} onBlur={() => setOpen(false)}
        role="combobox" aria-autocomplete="list" aria-expanded={shown} aria-controls={shown ? id : undefined} aria-activedescendant={shown && at >= 0 ? `${id}-${at}` : undefined}
        aria-label="Tags" placeholder="Tags (comma-separated, e.g. PKL, Urgent)" className={`${FIELD} text-ellipsis`} />
      {/* A press in it leaves the keyboard in the field. */}
      {shown && createPortal(
        <div ref={list} id={id} role="listbox" aria-label="Tags" data-popup="" onMouseDown={(e) => e.preventDefault()} className={`${POPUP} max-h-32 overflow-y-auto p-1`} style={sheet}>
          {offered.map((t, i) => <div key={t} id={`${id}-${i}`} role="option" aria-selected={i === at} onClick={() => pick(t)} className={choice(i === at)}><span className="truncate">{t}</span></div>)}
        </div>,
        document.body,
      )}
    </>
  );
}

export default TagField;

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X, type LucideIcon } from "lucide-react";
import { usePlacedPopup } from "../utils/popup";
import { POPUP, useSheet } from "./Overlay";
import { Box, choice, EMPTY, FIELD, HEADING, IconButton, RING, TAG } from "./ui";

/* What a note and a task are linked to, seen from either side: Linked shows it, LinkPicker changes it, LinkedList has all of it.
 * `by` is the button that opened a list. The list stands by the row of that button in To-Do, else by the button. */

const CHIP = `${TAG} !h-6 bg-white/5 hover:bg-white/10 transition-colors cursor-pointer ${RING} focus-visible:ring-inset`;

export type LinkedItem = { id: string; title: string; icon: LucideIcon; tone?: string; done?: boolean };
type Actions = { onOpen: (id: string, byKeyboard: boolean) => void; onUnlink: (id: string) => void };

/** The keyboard must not fall out of the window with the thing that was unlinked: on to the button that links. */
const unlinkFrom = (e: React.MouseEvent, id: string, onUnlink: Actions["onUnlink"]) => {
  const add = e.currentTarget.closest(".task, .note-links")?.querySelector<HTMLElement>("[data-add]");
  onUnlink(id);
  add?.focus();
};
const spoken = (item: LinkedItem) => `Open ${item.title}${item.done ? " (done)" : ""}`;

/** One line of linked things, and "+3 more" for those that find no place in it. */
export function Linked({ items, onOpen, onUnlink, onMore, className = "" }: { items: LinkedItem[]; onMore: (by: HTMLElement) => void; className?: string } & Actions) {
  const line = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(items.length);
  // They wrap, and only the first row of them is seen. Each gives up width down to 112 px before one goes.
  useLayoutEffect(() => {
    const box = line.current!, all = [...box.children] as HTMLElement[];
    const measure = () => {
      box.style.maxWidth = "";
      const seen = all.filter((e) => e.offsetTop === all[0].offsetTop), last = seen[seen.length - 1];
      // No gap where the next one found no place: "+3 more" follows the last one.
      if (seen.length < all.length) box.style.maxWidth = `${last.offsetLeft + last.offsetWidth - all[0].offsetLeft + 1}px`;
      setFit(seen.length);
    };
    measure();
    const watch = new ResizeObserver(measure);
    // The row around it too: narrowed, this line does not grow with it.
    watch.observe(box.parentElement!);
    watch.observe(box.parentElement!.parentElement!);
    return () => watch.disconnect();
  }, [fit, items.map((i) => i.id + i.title).join()]);
  return (
    <div className={`min-w-0 flex items-center gap-1 ${className}`}>
      <div ref={line} className="min-w-0 h-6 flex flex-wrap gap-1 overflow-hidden">
        {items.map((item, i) => (
          <span key={item.id} className={`group/link relative flex grow basis-28 min-w-18 max-w-fit ${i < fit ? "" : "invisible"}`}>
            <button onClick={(e) => { e.stopPropagation(); onOpen(item.id, e.detail === 0); }} aria-label={spoken(item)} title={item.title}
              className={`${CHIP} w-full min-w-0 max-w-48 [@media(hover:none)]:pr-6 ${item.done ? "text-white/60" : "text-white/80"}`}>
              <item.icon size={12} strokeWidth={1.75} className={`shrink-0 ${item.tone ?? "text-white/60"}`} aria-hidden="true" />
              <span className={`link-name truncate ${item.done ? "line-through" : ""}`}>{item.title}</span>
            </button>
            <IconButton icon={X} name={`Unlink ${item.title}`} title="Unlink" small size={12} onClick={(e) => { e.stopPropagation(); unlinkFrom(e, item.id, onUnlink); }}
              className="absolute right-0 focus-visible:ring-inset opacity-0 group-hover/link:opacity-100 group-focus-within/link:opacity-100 [@media(hover:none)]:opacity-100" />
          </span>
        ))}
      </div>
      {fit < items.length && (
        <button onClick={(e) => { e.stopPropagation(); onMore(e.currentTarget); }} className={`${CHIP} shrink-0 whitespace-nowrap text-white/70`}>+{items.length - fit} more</button>
      )}
    </div>
  );
}

/** `top` stands in the bar with the x: at the least size the list fills the window, and nothing beside it is left to press. */
function LinkPopup({ by, label, top, onClose, children }: { by: HTMLElement; label: string; top: ReactNode; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement>(by.closest<HTMLElement>(".task") ?? by);
  const close = useRef(onClose);
  close.current = onClose;
  usePlacedPopup(true, anchor, panel, { minWidth: 300, minHeight: 200 }, []);

  useEffect(() => {
    panel.current!.querySelector<HTMLElement>("[data-row]")?.focus({ preventScroll: true });
    // `by` closes it itself.
    const outside = (e: MouseEvent) => { if (!panel.current!.contains(e.target as Node) && !by.contains(e.target as Node)) close.current(); };
    // A press in the text of the note stays in the page of the editor.
    const intoText = () => { if (document.activeElement?.tagName === "IFRAME") close.current(); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close.current(); by.focus(); } };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("blur", intoText);
    return () => { document.removeEventListener("mousedown", outside); document.removeEventListener("keydown", escape); window.removeEventListener("blur", intoText); };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      const rows = [...panel.current!.querySelectorAll<HTMLElement>("[data-row]:not(:disabled)")];
      e.preventDefault();
      rows[rows.indexOf(e.target as HTMLElement) + step]?.focus();
    } else if (e.key === "Tab") {
      // The list sits at the end of <body>, so Tab has to be brought back to its button.
      const all = [...panel.current!.querySelectorAll<HTMLElement>("button, input:not(:disabled)")];
      if (e.target !== (e.shiftKey ? all[0] : all[all.length - 1])) return;
      if (e.shiftKey) e.preventDefault();
      onClose();
      by.focus();
    }
  };
  return createPortal(
    <div ref={panel} role="dialog" aria-label={label} onKeyDown={onKeyDown} className={`${POPUP} flex flex-col overflow-hidden`} style={useSheet()}>
      <div className="shrink-0 p-1.5 flex items-center gap-1 border-b border-white/8">
        {top}
        <IconButton icon={X} name="Close" small onClick={() => { onClose(); by.focus(); }} />
      </div>
      {children}
    </div>,
    document.body,
  );
}

export type PickRow = {
  id: string; text: string;
  /** On the right. */
  aside?: string;
  /** More words the search finds it by. */
  find?: string;
  /** Second line. */
  about?: string;
  done?: boolean; off?: boolean;
  linked: boolean | "part"; toggle: () => void;
};
/** Links and unlinks at once, and stays open for the next one. A named last group is always announced at the lower edge. */
export function LinkPicker({ by, label, placeholder, groups, empty, onClose }: { by: HTMLElement; label: string; placeholder: string; groups: { name?: string; rows: PickRow[] }[]; empty: string; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const { backgroundColor } = useSheet();
  const wanted = search.trim().toLowerCase();
  const found = groups.map((g) => ({ ...g, rows: g.rows.filter((r) => `${r.text}\n${r.find ?? ""}`.toLowerCase().includes(wanted)) })).filter((g) => g.rows.length > 0);
  return (
    <LinkPopup by={by} label={label} onClose={onClose}
      top={<input data-row type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={placeholder} className={FIELD} />}>
      <div className="min-h-0 max-h-72 overflow-y-auto px-1 pt-1 scroll-pb-9">
        {found.length === 0 && <p className={EMPTY}>{groups.some((g) => g.rows.length) ? "No match." : empty}</p>}
        {found.flatMap(({ name, rows }, i) => [
          name && (
            <h3 key={name} className={`-mx-1 ${i > 0 && i === found.length - 1 ? "sticky bottom-0 z-10 border-t border-white/8" : ""}`} style={{ backgroundColor }}>
              {/* Goes to its first row, which can be far below. */}
              <button onClick={(e) => e.currentTarget.parentElement!.nextElementSibling!.querySelector("input")!.focus()} className={`${HEADING} w-full h-[30px] px-3 text-left tabular-nums cursor-pointer ${RING} focus-visible:ring-inset`}>{name} ({rows.length})</button>
            </h3>
          ),
          ...rows.map((r) => (
            <label key={r.id} className={`${choice()} ${r.off ? "opacity-40 pointer-events-none" : ""}`}>
              <Box data-row look="strong" checked={r.linked === true} disabled={r.off} ref={(e) => { if (e) e.indeterminate = r.linked === "part"; }} onChange={r.toggle} onKeyDown={(e) => { if (e.key === "Enter") r.toggle(); }} />
              <span className="flex-1 min-w-0" title={r.text}>
                <span className={`block truncate ${r.done ? "text-white/60 line-through" : ""}`}>{r.text}</span>
                {r.about && <span className="block truncate text-[11px] tabular-nums text-white/60">{r.about}</span>}
              </span>
              {r.aside && <span className="shrink-0 max-w-[40%] truncate text-[11px] tabular-nums text-white/60" title={r.aside}>{r.aside}</span>}
            </label>
          )),
        ])}
        <div className="h-1" />
      </div>
    </LinkPopup>
  );
}

/** Everything that is linked, for when the line has no room for it. */
export function LinkedList({ by, label, items, onOpen, onUnlink, onClose }: { by: HTMLElement; label: string; items: LinkedItem[]; onClose: () => void } & Actions) {
  return (
    <LinkPopup by={by} label={label} onClose={onClose} top={<h3 className={`${HEADING} flex-1 px-1.5 tabular-nums`}>{label} ({items.length})</h3>}>
      <div className="min-h-0 max-h-72 overflow-y-auto p-1">
        {items.map((item) => (
          <div key={item.id} className="group/link relative">
            <button data-row onClick={(e) => { onOpen(item.id, e.detail === 0); onClose(); }} aria-label={spoken(item)} title={item.title} className={`${choice()} pr-8`}>
              <item.icon size={14} strokeWidth={1.75} className={`shrink-0 ${item.tone ?? "text-white/60"}`} aria-hidden="true" />
              <span className={`truncate ${item.done ? "text-white/60 line-through" : ""}`}>{item.title}</span>
            </button>
            <IconButton icon={X} name={`Unlink ${item.title}`} title="Unlink" small size={13}
              onClick={(e) => {
                const row = e.currentTarget.parentElement!, next = (row.nextElementSibling ?? row.previousElementSibling)?.querySelector<HTMLElement>("[data-row]");
                onUnlink(item.id);
                if (next) next.focus(); else { onClose(); by.focus(); }
              }}
              className="absolute right-1 top-[3px] opacity-0 group-hover/link:opacity-100 group-focus-within/link:opacity-100 [@media(hover:none)]:opacity-100" />
          </div>
        ))}
      </div>
    </LinkPopup>
  );
}

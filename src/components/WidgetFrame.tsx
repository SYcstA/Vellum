import { useEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Rnd } from "react-rnd";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Pin, X } from "lucide-react";
import { useAppStore, zoomedPlaces, type SavesIn } from "../store/useAppStore";
import { dailyCopy } from "../store/backupIO";
import { glassStyle, pillStyle } from "../utils/glass";
import { useSoundStore } from "../store/useSoundStore";
import { BOTTOM, tidyLayout, unfold, type PlaceName, type Rect, type WidgetName } from "../utils/layout";
import { clampWidgetPosition, useInView } from "../utils/window";
import { close, setPin } from "./floatingActions";
import DataFailed from "./DataFailed";
import { IconButton, Message, RING } from "./ui";

/** True in a window that holds a single widget (Floating mode). */
export function isFloating(): boolean {
  return new URLSearchParams(window.location.search).has("w");
}

/** The header moves the native window. Not `data-tauri-drag-region`, which also maximises on a double click. */
export function dragWindow(e: MouseEvent) {
  if (e.button !== 0 || e.detail !== 1 || (e.target as Element).closest(BUTTONS)) return;
  getCurrentWindow().startDragging().catch((err) => console.error("startDragging failed:", err));
}

/** The windows that show what is in the database. */
const WITH_DATA: WidgetName[] = ["todo", "notes", "calendar", "log"];

/** Pixels per press, for what is dragged with the mouse. */
const STEP = 10;
const ARROWS: Record<string, readonly [x: number, y: number]> = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] };
const within = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

const BUTTONS = "button, input, select, textarea, a, label";

/** Pin and Close of a floating window. */
export function WindowButtons({ name }: { name: WidgetName }) {
  const pinned = useAppStore((s) => s.floatPositions[name]?.pin ?? false);
  return (
    <>
      <IconButton icon={Pin} name="Pin" title="Always on top" small aria-pressed={pinned} onClick={() => setPin(name, !pinned)}
        tone={pinned ? "text-indigo-300" : undefined} fill={pinned ? "currentColor" : undefined} />
      <IconButton icon={X} name="Close" small onClick={() => close(name)} />
    </>
  );
}

export type Mover = HTMLAttributes<HTMLDivElement>;

type Props = {
  name: WidgetName;
  /** Under which name its place is kept, if that is not its own. */
  place?: PlaceName;
  /** Sound's bar: no header, always the same height, and higher only while its list is out. */
  bar?: boolean;
  title: string;
  /** Limits of the Dashboard box; a floating window gets its limits from whoever opens it. */
  minWidth: number;
  minHeight: number;
  /** Dashboard box while no position is saved; by default where Tidy up puts it. */
  fallback?: Rect;
  /** Small icon buttons, or one with words. */
  headerExtra?: ReactNode;
  style?: CSSProperties;
  /** `up`: the bar's list goes above it. `mover`: what its own header needs, to be moved like the others. */
  children: ReactNode | ((up: boolean, mover: Mover) => ReactNode);
};

/** What Undo brings back, in words. */
function whatWent(name: SavesIn, deleted: { tag?: string }[] = []): string {
  const tags = deleted.filter((d) => d.tag !== undefined).length, rows = deleted.length - tags;
  const word = name === "todo" ? "task" : "note";
  const counted = rows === 0 ? "" : rows === 1 ? (tags ? `1 ${word}` : word) : `${rows} ${word}s`;
  const parts = [tags === 0 ? "" : tags === 1 ? "tag" : `${tags} tags`, counted].filter(Boolean).join(" and ");
  return parts && `${parts[0].toUpperCase()}${parts.slice(1)} deleted`;
}

/** "Note deleted" with Undo. Its time stands still while the line has the keyboard or the pointer. */
function UndoLine({ where, onUndo, children }: { where: SavesIn; onUndo: () => void; children: string }) {
  const rows = useAppStore((s) => s.deleted[where]);
  const holdUndo = useAppStore((s) => s.holdUndo);
  const [keyboard, setKeyboard] = useState(false);
  const [pointer, setPointer] = useState(false);
  const held = keyboard || pointer;
  // Again when more is deleted meanwhile, which starts the time anew.
  useEffect(() => {
    if (!held) return;
    holdUndo(where, true);
    return () => holdUndo(where, false);
  }, [held, rows]);
  return (
    <div onFocus={() => setKeyboard(true)} onBlur={() => setKeyboard(false)} onMouseEnter={() => setPointer(true)} onMouseLeave={() => setPointer(false)} className="shrink-0">
      <Message action={["Undo", onUndo]} className="px-4 border-b border-white/8">{children}</Message>
    </div>
  );
}

/** Where Ctrl+Z has a meaning of its own. */
const TEXT = "input:not([type=checkbox], [type=range]), textarea, select, [contenteditable=true], .tox";

function WidgetFrame({ name, place = name, bar = false, title, minWidth, minHeight, fallback, headerExtra, style, children }: Props) {
  const stored = useAppStore((s) => zoomedPlaces(s, "dashboard")?.[place] ?? s.widgetPositions[place]);
  const setWidgetPos = useAppStore((s) => s.setWidgetPosition);
  const toFront = useAppStore((s) => s.toFront);
  const level = useAppStore((s) => s.stack.indexOf(name) + 1);
  const theme = useAppStore((s) => s.widgetThemeColor);
  const opacity = useAppStore((s) => s.widgetOpacity);
  const own = stored ?? fallback ?? tidyLayout(window.innerWidth, window.innerHeight, [place])[place]!;
  const pos = useInView(own, minWidth, minHeight);
  const floating = isFloating();
  const saveFailed = useAppStore((s) => (name === "todo" || name === "notes" ? s.saveFailed[name] : undefined));
  const deleted = useAppStore((s) => (name === "todo" || name === "notes" ? whatWent(name, s.deleted[name]) : ""));
  const copyFailed = useAppStore((s) => name === "todo" && s.copyFailed !== undefined);
  const undoDelete = useAppStore((s) => s.undoDelete);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const undo = async () => {
    const id = useAppStore.getState().deleted[name as SavesIn]?.slice(-1)[0]?.id;
    await undoDelete(name as SavesIn);
    // The button is gone; the keyboard goes on in the row that came back.
    if (document.activeElement && document.activeElement !== document.body) return;
    const row = surfaceRef.current?.querySelector(`[data-task="${id}"], [data-note="${id}"]`);
    (row?.querySelector<HTMLElement>("[role=button], input, button") ?? surfaceRef.current?.querySelector<HTMLElement>(".drag-header"))?.focus();
  };
  const undoByKeyboard = (e: KeyboardEvent) => {
    if (!deleted || !e.ctrlKey || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || e.defaultPrevented) return;
    // Not from a dialog of this widget, which hangs outside it.
    if (!e.currentTarget.contains(e.target as Node) || (e.target as Element).closest(TEXT)) return;
    e.preventDefault();
    void undo();
  };
  const failed = useAppStore((s) => s.loadFailed && !s.loaded) && WITH_DATA.includes(name);
  const listOpen = useSoundStore((s) => bar && s.listOpen);
  const listUp = useSoundStore((s) => s.listUp);
  const box = listOpen ? unfold(pos, { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight - BOTTOM }) : { ...pos, up: false };

  const save = (x: number, y: number, width: number, height: number) => {
    const c = clampWidgetPosition(x, y + pos.y - box.y, width, height);
    setWidgetPos(place, { x: c.x, y: c.y, width, height });
  };

  /** What the mouse does to the box, with its limits: the arrows move, Shift and an arrow move the right or the lower edge (not the bar's lower one). */
  const byKeyboard = (e: KeyboardEvent) => {
    const by = ARROWS[e.key];
    if (!by || e.target !== e.currentTarget || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    if (e.shiftKey) {
      const width = within(box.width + by[0], minWidth, window.innerWidth - box.x), height = bar ? box.height : within(box.height + by[1], minHeight, window.innerHeight - box.y);
      if (width !== box.width || height !== box.height) save(box.x, box.y, width === box.width ? own.width : width, height === box.height ? own.height : height);
    } else {
      const x = within(box.x + by[0], 0, window.innerWidth - box.width), y = within(box.y + by[1], 0, window.innerHeight - box.height);
      if (x !== box.x || y !== box.y) save(x, y, own.width, own.height);
    }
  };

  const mover: Mover = floating ? { onMouseDown: dragWindow } : { tabIndex: 0, role: "group", "aria-label": `${title}: arrows move, Shift and arrows resize`, onKeyDown: byKeyboard };

  const surface = (
    <div ref={surfaceRef} data-widget={name} onKeyDown={undoByKeyboard} className="relative glass-noise w-full h-full rounded-2xl overflow-hidden flex flex-col"
      style={floating ? { ...pillStyle(theme), ...style, width: "100vw", height: "100vh" } : { ...glassStyle(theme, opacity), ...style }}>
      {!bar && <div {...mover}
        className={`drag-header ${RING} focus-visible:ring-inset rounded-t-2xl shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-white/8 select-none cursor-move`}>
        <span className="min-w-0 truncate text-[13px] font-semibold tracking-tight text-white/90">{title}</span>
        <div className="shrink-0 -my-1.5 flex items-center gap-1">
          {headerExtra}
          {floating && <WindowButtons name={name} />}
        </div>
      </div>}
      {saveFailed && <Message wrong className="px-4 border-b border-white/8">{saveFailed}</Message>}
      {copyFailed && <Message wrong action={["Try again", () => void dailyCopy().catch(() => {})]} className="px-4 border-b border-white/8">Today's backup copy could not be saved.</Message>}
      {deleted && <UndoLine where={name as SavesIn} onUndo={() => void undo()}>{deleted}</UndoLine>}
      {failed ? <DataFailed /> : typeof children === "function" ? children(floating ? listUp : box.up, mover) : children}
    </div>
  );

  if (floating) return surface;
  return (
    <Rnd
      position={{ x: box.x, y: box.y }}
      size={{ width: box.width, height: box.height }}
      minWidth={minWidth}
      minHeight={minHeight}
      enableResizing={bar ? { left: true, right: true } : undefined}
      cancel={bar ? BUTTONS : undefined}
      bounds="window"
      dragHandleClassName="drag-header"
      style={{ zIndex: level }}
      onPointerDownCapture={() => toFront(name)}
      onFocusCapture={() => toFront(name)}
      // A mere click ends here too, and must not save a place that is only pulled in.
      onDragStop={(_e: any, d: { x: number; y: number }) => { if (d.x !== box.x || d.y !== box.y) save(d.x, d.y, own.width, own.height); }}
      onResizeStop={(_e: any, _dir: any, ref: any, delta: { width: number; height: number }, p: { x: number; y: number }) => save(p.x, p.y,
        delta.width ? parseInt(ref.style.width, 10) : own.width, delta.height ? parseInt(ref.style.height, 10) : own.height)}
    >
      {surface}
    </Rnd>
  );
}

export default WidgetFrame;

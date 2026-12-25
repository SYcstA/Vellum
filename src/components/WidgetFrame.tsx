import { type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { Rnd } from "react-rnd";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Pin, X } from "lucide-react";
import { useAppStore, zoomedPlaces } from "../store/useAppStore";
import { glassStyle, pillStyle } from "../utils/glass";
import { useSoundStore } from "../store/useSoundStore";
import { BOTTOM, tidyLayout, unfold, type PlaceName, type Rect, type WidgetName } from "../utils/layout";
import { clampWidgetPosition, useInView } from "../utils/window";
import { close, setPin } from "./floatingActions";

/** True in a window that holds a single widget (Floating mode). */
export function isFloating(): boolean {
  return new URLSearchParams(window.location.search).has("w");
}

/** The header moves the native window. Not `data-tauri-drag-region`, which also maximises on a double click. */
export function dragWindow(e: MouseEvent) {
  if (e.button !== 0 || e.detail !== 1 || (e.target as Element).closest(BUTTONS)) return;
  getCurrentWindow().startDragging().catch((err) => console.error("startDragging failed:", err));
}

const BUTTONS = "button, input, select, textarea, a, label";

/** Pin and Close of a floating window. */
export function WindowButtons({ name }: { name: WidgetName }) {
  const isLight = useAppStore((s) => s.widgetThemeColor) === "light";
  const pinned = useAppStore((s) => s.floatPositions[name]?.pin ?? false);
  const button = `flex items-center rounded transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${isLight ? "text-gray-500 hover:text-gray-800" : "text-white/40 hover:text-white/80"}`;
  return (
    <>
      <button aria-label="Pin" title="Always on top" aria-pressed={pinned} onClick={() => setPin(name, !pinned)}
        className={`${button} ${pinned ? (isLight ? "!text-indigo-600" : "!text-indigo-300") : ""}`}>
        <Pin size={14} strokeWidth={1.75} fill={pinned ? "currentColor" : "none"} />
      </button>
      <button aria-label="Close" title="Close" onClick={() => close(name)} className={button}>
        <X size={14} strokeWidth={2} />
      </button>
    </>
  );
}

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
  titleClass?: string;
  divider?: string;
  headerExtra?: ReactNode;
  style?: CSSProperties;
  /** `up`: the bar's list goes above it. */
  children: ReactNode | ((up: boolean) => ReactNode);
};

function WidgetFrame({ name, place = name, bar = false, title, minWidth, minHeight, fallback, titleClass, divider, headerExtra, style, children }: Props) {
  const stored = useAppStore((s) => zoomedPlaces(s, "dashboard")?.[place] ?? s.widgetPositions[place]);
  const setWidgetPos = useAppStore((s) => s.setWidgetPosition);
  const toFront = useAppStore((s) => s.toFront);
  const level = useAppStore((s) => s.stack.indexOf(name) + 1);
  const theme = useAppStore((s) => s.widgetThemeColor);
  const opacity = useAppStore((s) => s.widgetOpacity);
  const own = stored ?? fallback ?? tidyLayout(window.innerWidth, window.innerHeight, [place])[place]!;
  const pos = useInView(own, minWidth, minHeight);
  const floating = isFloating();
  const listOpen = useSoundStore((s) => bar && s.listOpen);
  const listUp = useSoundStore((s) => s.listUp);
  const box = listOpen ? unfold(pos, { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight - BOTTOM }) : { ...pos, up: false };

  const isLight = theme === "light";
  const save = (x: number, y: number, width: number, height: number) => {
    const c = clampWidgetPosition(x, y + pos.y - box.y, width, height);
    setWidgetPos(place, { x: c.x, y: c.y, width, height });
  };

  const surface = (
    <div data-widget={name} className="relative glass-noise w-full h-full rounded-2xl overflow-hidden flex flex-col"
      style={floating ? { ...pillStyle(theme), ...style, width: "100vw", height: "100vh" } : { ...glassStyle(theme, opacity), ...style }}>
      {!bar && <div onMouseDown={floating ? dragWindow : undefined}
        className={`drag-header flex items-center justify-between px-4 py-3 bg-transparent border-b ${divider ?? (isLight ? "border-black/5" : "border-white/8")} select-none cursor-move`}>
        <span className={`text-[13px] font-semibold tracking-tight ${titleClass ?? (isLight ? "text-gray-800" : "text-white/90")}`}>{title}</span>
        {floating ? (
          <div className="flex items-center gap-2.5">
            {headerExtra}
            <WindowButtons name={name} />
          </div>
        ) : headerExtra}
      </div>}
      {typeof children === "function" ? children(floating ? listUp : box.up) : children}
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

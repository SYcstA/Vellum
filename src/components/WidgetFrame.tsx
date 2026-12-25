import { type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { Rnd } from "react-rnd";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Pin, X } from "lucide-react";
import { useAppStore, zoomedPlaces } from "../store/useAppStore";
import { glassStyle, pillStyle } from "../utils/glass";
import type { Rect, WidgetName } from "../utils/layout";
import { clampWidgetPosition, useInView } from "../utils/window";
import { close, setPin } from "./floatingActions";

/** True in a window that holds a single widget (Floating mode). */
export function isFloating(): boolean {
  return new URLSearchParams(window.location.search).has("w");
}

/** The header moves the native window. Not `data-tauri-drag-region`, which also maximises on a double click. */
export function dragWindow(e: MouseEvent) {
  if (e.button !== 0 || e.detail !== 1 || (e.target as Element).closest("button, input, select, textarea, a, label")) return;
  getCurrentWindow().startDragging().catch((err) => console.error("startDragging failed:", err));
}

type Props = {
  name: WidgetName;
  title: string;
  /** Limits of the Dashboard box; a floating window gets its limits from whoever opens it. */
  minWidth: number;
  minHeight: number;
  /** Dashboard box while no position is saved. */
  fallback?: Rect;
  titleClass?: string;
  divider?: string;
  headerExtra?: ReactNode;
  style?: CSSProperties;
  children: ReactNode;
};

function WidgetFrame({ name, title, minWidth, minHeight, fallback, titleClass, divider, headerExtra, style, children }: Props) {
  const stored = useAppStore((s) => zoomedPlaces(s, "dashboard")?.[name] ?? s.widgetPositions[name]);
  const setWidgetPos = useAppStore((s) => s.setWidgetPosition);
  const toFront = useAppStore((s) => s.toFront);
  const level = useAppStore((s) => s.stack.indexOf(name) + 1);
  const theme = useAppStore((s) => s.widgetThemeColor);
  const opacity = useAppStore((s) => s.widgetOpacity);
  const own = stored ?? fallback ?? { x: 50, y: 50, width: minWidth, height: minHeight };
  const pos = useInView(own, minWidth, minHeight);
  const floating = isFloating();
  const pinned = useAppStore((s) => s.floatPositions[name]?.pin ?? false);

  const isLight = theme === "light";
  const save = (x: number, y: number, width: number, height: number) => {
    const c = clampWidgetPosition(x, y, width, height);
    setWidgetPos(name, { x: c.x, y: c.y, width, height });
  };
  const windowButton = `flex items-center rounded transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${isLight ? "text-gray-500 hover:text-gray-800" : "text-white/40 hover:text-white/80"}`;

  const surface = (
    <div className="relative glass-noise w-full h-full rounded-2xl overflow-hidden flex flex-col"
      style={floating ? { ...pillStyle(theme), ...style, width: "100vw", height: "100vh" } : { ...glassStyle(theme, opacity), ...style }}>
      <div onMouseDown={floating ? dragWindow : undefined}
        className={`drag-header flex items-center justify-between px-4 py-3 bg-transparent border-b ${divider ?? (isLight ? "border-black/5" : "border-white/8")} select-none cursor-move`}>
        <span className={`text-[13px] font-semibold tracking-tight ${titleClass ?? (isLight ? "text-gray-800" : "text-white/90")}`}>{title}</span>
        {floating ? (
          <div className="flex items-center gap-2.5">
            {headerExtra}
            <button aria-label="Pin" title="Always on top" aria-pressed={pinned}
              onClick={() => setPin(name, !pinned)}
              className={`${windowButton} ${pinned ? (isLight ? "!text-indigo-600" : "!text-indigo-300") : ""}`}>
              <Pin size={14} strokeWidth={1.75} fill={pinned ? "currentColor" : "none"} />
            </button>
            <button aria-label="Close" title="Close" onClick={() => close(name)} className={windowButton}>
              <X size={14} strokeWidth={2} />
            </button>
          </div>
        ) : headerExtra}
      </div>
      {children}
    </div>
  );

  if (floating) return surface;
  return (
    <Rnd
      position={{ x: pos.x, y: pos.y }}
      size={{ width: pos.width, height: pos.height }}
      minWidth={minWidth}
      minHeight={minHeight}
      bounds="window"
      dragHandleClassName="drag-header"
      style={{ zIndex: level }}
      onPointerDownCapture={() => toFront(name)}
      onFocusCapture={() => toFront(name)}
      // A mere click ends here too, and must not save a place that is only pulled in.
      onDragStop={(_e: any, d: { x: number; y: number }) => { if (d.x !== pos.x || d.y !== pos.y) save(d.x, d.y, own.width, own.height); }}
      onResizeStop={(_e: any, _dir: any, ref: any, delta: { width: number; height: number }, p: { x: number; y: number }) => save(p.x, p.y,
        delta.width ? parseInt(ref.style.width, 10) : own.width, delta.height ? parseInt(ref.style.height, 10) : own.height)}
    >
      {surface}
    </Rnd>
  );
}

export default WidgetFrame;

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Pause, PanelBottom, PanelRight, Play, Shuffle, SkipBack, SkipForward, Star, Volume2, type LucideIcon } from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import { useSoundStore } from "../../store/useSoundStore";

export const RING = "outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";
/** A button with words, small and quiet. */
export const QUIET = `shrink-0 flex items-center justify-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-lg border border-white/10 bg-white/5 text-white/70 hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${RING}`;
const PRIMARY = `flex items-center justify-center text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${RING}`;
export const usePrimary = () => `${PRIMARY} ${useAppStore((s) => s.widgetThemeColor) === "light" ? "bg-indigo-600 enabled:hover:bg-indigo-700" : "bg-indigo-500/70 enabled:hover:bg-indigo-500/90"}`;

/** 0:00, and h:mm:ss only past an hour. */
function clock(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
export const percent = (v: number) => `${Math.round(v * 100)}%`;

/** Range input whose filled part follows the thumb. */
export function Slider({ value, max, className = "", ...rest }: { value: number; max: number } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "max">) {
  return (
    <input type="range" value={value} max={max} {...rest} style={{ "--at": `${(value / max) * 100}%` } as React.CSSProperties}
      className={`vellum-range h-4 min-w-0 cursor-pointer rounded disabled:opacity-40 disabled:cursor-default ${RING} ${className}`} />
  );
}

export function Box(props: Omit<React.ComponentProps<"input">, "className">) {
  return <input type="checkbox" {...props} className={`w-3.5 h-3.5 shrink-0 rounded-sm accent-indigo-500 [color-scheme:dark] in-data-[theme=light]:[color-scheme:light] cursor-pointer disabled:cursor-default ${RING}`} />;
}

export function IconButton({ icon: Icon, name, title = name, size = 15, tone = "text-white/60 hover:text-white/90", className = "", ...rest }:
  { icon: LucideIcon; name: string; size?: number; tone?: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "name">) {
  return (
    <button aria-label={name} title={title} {...rest}
      className={`w-7 h-7 shrink-0 flex items-center justify-center rounded-lg transition-colors cursor-pointer enabled:hover:bg-white/10 disabled:opacity-40 disabled:cursor-default ${tone} ${RING} ${className}`}>
      <Icon size={size} strokeWidth={1.75} />
    </button>
  );
}

/** If a control in here goes away while it has the keyboard, that moves to what is left, or to `next`. */
export function KeepFocus({ next, className, children }: { next: () => HTMLElement | null | undefined; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const held = box.current?.contains(document.activeElement);
  useLayoutEffect(() => { if (held && document.activeElement === document.body) (box.current!.querySelector("button") ?? next())?.focus(); });
  return <div ref={box} className={className}>{children}</div>;
}

export function StarButton({ path, title, ...rest }: { path: string; title: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "title">) {
  const loved = useSoundStore((s) => s.starred.includes(path));
  return (
    <button aria-pressed={loved} aria-label={`Favorite ${title}`} title="Favorite" onClick={() => useSoundStore.getState().toggleStar(path)} {...rest}
      className={`w-6 h-6 shrink-0 flex items-center justify-center rounded-lg transition-colors cursor-pointer hover:bg-white/10 ${RING} ${loved ? "text-amber-300" : "text-white/40 hover:text-white/80"}`}>
      <Star size={13} strokeWidth={1.75} fill={loved ? "currentColor" : "none"} />
    </button>
  );
}

export function Transport({ shuffleLast = false, big = false }: { shuffleLast?: boolean; big?: boolean }) {
  const sounding = useSoundStore((s) => s.playing && s.musicOpen);
  const empty = useSoundStore((s) => s.albums.length === 0);
  const shuffle = useSoundStore((s) => s.shuffle);
  const primary = usePrimary();
  const { play, pause, next, prev, setShuffle } = useSoundStore.getState();
  const mix = <IconButton icon={Shuffle} name="Shuffle" size={14} aria-pressed={shuffle} onClick={() => setShuffle(!shuffle)} tone={shuffle ? "text-emerald-300 bg-emerald-500/20" : undefined} />;
  return (
    <div className="shrink-0 flex items-center gap-1">
      {!shuffleLast && mix}
      <IconButton icon={SkipBack} name="Previous track" title="Previous" disabled={empty} onClick={prev} tone="text-white/80" />
      <button className={`${primary} rounded-full shrink-0 ${big ? "w-9 h-9" : "w-8 h-8"}`} disabled={empty} aria-label={sounding ? "Pause" : "Play"} title={sounding ? "Pause" : "Play"} onClick={sounding ? pause : play}>
        {sounding ? <Pause size={15} strokeWidth={2} fill="currentColor" /> : <Play size={15} strokeWidth={2} fill="currentColor" className="translate-x-px" />}
      </button>
      <IconButton icon={SkipForward} name="Next track" title="Next" disabled={empty} onClick={next} tone="text-white/80" />
      {shuffleLast && mix}
    </div>
  );
}

export function Seek() {
  const position = useSoundStore((s) => s.position);
  const length = useSoundStore((s) => s.length);
  const { seek } = useSoundStore.getState();
  /** The thumb's place while the pointer holds it, so playback can't pull it away. */
  const [drag, setDrag] = useState<number | null>(null);
  const holding = useRef(false);
  const at = Math.min(drag ?? position, length);
  const release = () => {
    holding.current = false;
    if (drag !== null) { seek(drag); setDrag(null); }
  };
  return (
    <div className="w-full flex items-center gap-2 text-[10px] font-mono text-white/60">
      <span>{clock(at)}</span>
      <Slider className="flex-1" min={0} max={length || 1} step="any" value={at} disabled={length === 0}
        aria-label="Seek" aria-valuetext={`${clock(at)} of ${clock(length)}`}
        onPointerDown={() => { holding.current = true; }}
        onPointerUp={release} onPointerCancel={release}
        onKeyDown={(e) => {
          // step="any" would move an arrow key by a hundredth of the track.
          const by = e.key === "ArrowRight" || e.key === "ArrowUp" ? 5 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -5 : 0;
          if (by) { e.preventDefault(); seek(Math.max(0, Math.min(length, position + by))); }
        }}
        onChange={(e) => { const v = Number(e.target.value); if (holding.current) setDrag(v); else seek(v); }} />
      <span>{clock(length)}</span>
    </div>
  );
}

export function Volume({ className }: { className: string }) {
  const volume = useSoundStore((s) => s.volume);
  return (
    <span className={`flex items-center gap-1.5 ${className}`}>
      <Volume2 size={14} strokeWidth={1.75} className="shrink-0 text-white/50" aria-hidden="true" />
      <Slider className="flex-1 w-0" min={0} max={1} step={0.05} value={volume}
        aria-label="Music volume" aria-valuetext={percent(volume)} onChange={(e) => useSoundStore.getState().setVolume(Number(e.target.value))} />
    </span>
  );
}

/** Whether the last press was on this button, which is another element afterwards. */
let switched = false;
export function FormButton() {
  const bar = useSoundStore((s) => s.form === "bar");
  const button = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (switched) { switched = false; button.current?.querySelector("button")?.focus({ preventScroll: true }); } }, []);
  return (
    <span ref={button} className="flex">
      <IconButton icon={bar ? PanelRight : PanelBottom} name={bar ? "Switch to panel" : "Switch to bar"} size={14}
        className={bar ? "" : "!w-6 !h-6 -my-1.5"} onClick={() => { switched = true; useSoundStore.getState().setForm(bar ? "panel" : "bar"); }} />
    </span>
  );
}

/** What there is to say about the music right now, instead of `children`. */
export function Said({ children }: { children: ReactNode }) {
  const error = useSoundStore((s) => s.error);
  const waiting = useSoundStore((s) => s.playing && !s.musicOpen);
  if (error) return <span role="alert" title={error} className="block truncate text-[11px] text-red-300">{error}</span>;
  if (waiting) return <span className="block truncate text-[11px] text-amber-300">Waiting for focus</span>;
  return <span className="block truncate text-[11px] text-white/60">{children}</span>;
}

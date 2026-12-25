import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Pause, PanelBottom, PanelRight, Play, Shuffle, SkipBack, SkipForward, Star, Volume2 } from "lucide-react";
import { useSoundStore } from "../../store/useSoundStore";
import { IconButton, MAIN, percent, RING, Slider } from "../ui";

/** 0:00, and h:mm:ss only past an hour. */
function clock(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
/** The song that plays: moves while it sounds, rests while it is paused. */
export function Playing({ className = "" }: { className?: string }) {
  const sounding = useSoundStore((s) => s.playing && s.musicOpen);
  return <span aria-hidden="true" className={`sound-playing ${sounding ? "is-on" : ""} ${className}`}><i /><i /><i /></span>;
}

/** If a control in here goes away while it has the keyboard, that moves to what is left, or to `next`. */
export function KeepFocus({ next, className, children }: { next: () => HTMLElement | null | undefined; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const held = box.current?.contains(document.activeElement);
  useLayoutEffect(() => { if (held && document.activeElement === document.body) (box.current!.querySelector("button") ?? next())?.focus(); });
  return <div ref={box} className={className}>{children}</div>;
}

export function StarButton({ path, title, className = "", ...rest }: { path: string; title: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "title">) {
  const loved = useSoundStore((s) => s.starred.includes(path));
  return (
    <button aria-pressed={loved} aria-label={`Favorite ${title}`} title="Favorite" onClick={() => useSoundStore.getState().toggleStar(path)} {...rest}
      className={`w-6 h-6 shrink-0 flex items-center justify-center rounded-lg transition-colors cursor-pointer hover:bg-white/10 ${RING} ${loved ? "text-amber-300" : "text-white/50 hover:text-white/80"} ${className}`}>
      <Star size={13} strokeWidth={1.75} fill={loved ? "currentColor" : "none"} />
    </button>
  );
}

export function ShuffleButton() {
  const shuffle = useSoundStore((s) => s.shuffle);
  return <IconButton icon={Shuffle} name="Shuffle" size={14} aria-pressed={shuffle} onClick={() => useSoundStore.getState().setShuffle(!shuffle)} tone={shuffle ? "text-emerald-300 bg-emerald-500/20" : undefined} />;
}

export function Transport({ big = false }: { big?: boolean }) {
  const sounding = useSoundStore((s) => s.playing && s.musicOpen);
  const empty = useSoundStore((s) => s.albums.length === 0);
  const { play, pause, next, prev } = useSoundStore.getState();
  const size = big ? 18 : 15;
  return (
    <div className={`shrink-0 flex items-center ${big ? "gap-2 [@container_(max-height:300px)]:gap-0.5" : "gap-0.5"}`}>
      <IconButton icon={SkipBack} name="Previous track" title="Previous" disabled={empty} onClick={prev} size={big ? 17 : 15} tone="text-white/80" />
      <button className={`${MAIN} rounded-full shrink-0 enabled:active:scale-95 ${big ? "w-11 h-11 [@container_(max-height:300px)]:w-9 [@container_(max-height:300px)]:h-9" : "w-8 h-8"}`} disabled={empty} aria-label={sounding ? "Pause" : "Play"} title={sounding ? "Pause" : "Play"} onClick={sounding ? pause : play}>
        {sounding ? <Pause size={size} strokeWidth={2} fill="currentColor" /> : <Play size={size} strokeWidth={2} fill="currentColor" className="translate-x-px" />}
      </button>
      <IconButton icon={SkipForward} name="Next track" title="Next" disabled={empty} onClick={next} size={big ? 17 : 15} tone="text-white/80" />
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
    <div className="w-full flex items-center gap-2.5 text-[11px] tabular-nums text-white/60">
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
      <Volume2 size={14} strokeWidth={1.75} className="shrink-0 text-white/60" aria-hidden="true" />
      <Slider className="level flex-1 w-0" min={0} max={1} step={0.05} value={volume}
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
      <IconButton icon={bar ? PanelRight : PanelBottom} name={bar ? "Switch to panel" : "Switch to bar"} small={!bar} size={14} onClick={() => { switched = true; useSoundStore.getState().setForm(bar ? "panel" : "bar"); }} />
    </span>
  );
}

/** What there is to say about the music right now, instead of `children`. */
export function Said({ children }: { children: ReactNode }) {
  const error = useSoundStore((s) => s.error);
  const waiting = useSoundStore((s) => s.playing && !s.musicOpen);
  if (error) return <span role="alert" title={error} className="block truncate text-[11px] text-red-300">{error}</span>;
  if (waiting) return <span className="block truncate text-[11px] warn">Waiting for focus</span>;
  return <span className="block truncate text-[11px] text-white/60">{children}</span>;
}

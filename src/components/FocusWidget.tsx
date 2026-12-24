import { useEffect, useMemo, useState } from "react";
import { Rnd } from "react-rnd";
import { Check, Pause, Play, PictureInPicture2, SkipForward, Square, Volume2, VolumeX } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { MAX_BREAK_MIN, MAX_FOCUS_MIN, useFocusStore } from "../store/useFocusStore";
import { useLocalToday } from "../utils/date";
import { CHIMES, playChime, type ChimeId } from "../utils/chime";
import { clampMinutes, focusToday, formatClock, formatTotal } from "../utils/focusTimer";
import { glassStyle } from "../utils/glass";
import { shrinkToPill, startSession } from "../utils/useMiniSync";
import { clampWidgetPosition, useWidgetBoundaryClamp } from "../utils/window";

const RING = "outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";
/** For an upgrade from v0.3: free of that version's own default places. */
const DEFAULT = { x: 990, y: 470, width: 320, height: 290 };

/** Whole minutes; commits on blur or Enter, junk goes back to the old value. */
function MinutesInput({ label, value, max, onCommit }: { label: string; value: number; max: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex items-center gap-1.5 text-[11px] text-white/60">
      {label}
      <input
        type="text" inputMode="numeric" name={`focus-${label.toLowerCase()}-minutes`} autoComplete="off" maxLength={3} value={draft ?? String(value)}
        onFocus={(e) => { setDraft(String(value)); e.target.select(); }}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
        onBlur={() => { onCommit(clampMinutes(draft ?? "", max, value)); setDraft(null); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        className="w-10 text-center text-xs font-mono px-1 py-1 rounded-lg border bg-white/5 text-white/90 border-white/10 outline-none focus:border-indigo-400/60 transition-colors"
      />
      min
    </label>
  );
}

function FocusWidget() {
  const logs = useAppStore((s) => s.logs);
  const refreshLogs = useAppStore((s) => s.refreshLogs);
  const widgetPos = useAppStore((s) => s.widgetPositions.focus) ?? DEFAULT;
  const setWidgetPos = useAppStore((s) => s.setWidgetPosition);
  const widgetThemeColor = useAppStore((s) => s.widgetThemeColor);
  const widgetOpacity = useAppStore((s) => s.widgetOpacity);
  const { timer, focusMin, breakMin, autoMini, sound, setLengths, setAutoMini, setSound, pause, resume, stop } = useFocusStore();
  useWidgetBoundaryClamp("focus", widgetPos, setWidgetPos);

  useEffect(() => { refreshLogs().catch((err) => console.error("Loading the log failed:", err)); }, [refreshLogs]);
  const today = useLocalToday();
  const total = useMemo(() => focusToday(logs, today), [logs, today]);

  const isLight = widgetThemeColor === "light";
  const { phase, running } = timer;
  const chimeName = CHIMES.find((c) => c.id === sound)?.name;

  const [status, tone] =
    phase === "idle" ? ["Ready", "text-white/60"]
    : phase === "break" ? ["Break", "text-emerald-300"]
    : running ? ["Focusing", "text-indigo-300"]
    : ["Paused", "text-amber-300"];
  const left = phase === "idle" ? focusMin * 60_000 : timer.remainingMs;
  const done = phase === "idle" ? 0 : 1 - timer.remainingMs / timer.durationMs;

  const primary = `flex-1 flex items-center justify-center gap-1.5 text-xs font-medium text-white transition-colors px-3 py-2 rounded-lg ${RING} ${isLight ? "bg-indigo-600 hover:bg-indigo-700" : "bg-indigo-500/60 hover:bg-indigo-500/80"}`;
  const secondary = `flex items-center justify-center gap-1.5 text-xs font-medium text-white/70 bg-white/5 hover:bg-white/10 transition-colors px-3 py-2 rounded-lg ${RING}`;
  const icon = `flex items-center text-white/50 hover:text-white/90 rounded transition-colors ${RING}`;
  const save = (x: number, y: number, width: number, height: number) => {
    const c = clampWidgetPosition(x, y, width, height);
    setWidgetPos("focus", { x: c.x, y: c.y, width, height });
  };

  return (
    <Rnd
      position={{ x: widgetPos.x, y: widgetPos.y }}
      size={{ width: widgetPos.width, height: widgetPos.height }}
      minWidth={280} minHeight={260}
      bounds="window"
      dragHandleClassName="drag-header"
      onDragStop={(_e: any, d: { x: number; y: number }) => save(d.x, d.y, widgetPos.width, widgetPos.height)}
      onResizeStop={(_e: any, _dir: any, ref: any, _delta: any, p: { x: number; y: number }) => save(p.x, p.y, parseInt(ref.style.width, 10), parseInt(ref.style.height, 10))}
    >
      <div className="relative glass-noise w-full h-full rounded-2xl overflow-hidden flex flex-col" style={glassStyle(widgetThemeColor, widgetOpacity)}>
        <div className="drag-header flex items-center justify-between px-4 py-3 bg-transparent border-b border-white/8 select-none cursor-move">
          <span className={`text-[13px] font-semibold tracking-tight ${isLight ? "text-gray-800" : "text-white/90"}`}>Focus</span>
          <div className="flex items-center gap-2.5">
            {phase !== "idle" && (
              <button onClick={shrinkToPill} aria-label="Shrink to pill" title="Shrink to pill" className={icon}>
                <PictureInPicture2 size={14} strokeWidth={1.75} />
              </button>
            )}
            {/* The dropdown lies invisible over the icon, so it opens, reads and works like any other. */}
            <label title={`Sound: ${chimeName}`} className="relative flex items-center rounded text-white/50 hover:text-white/90 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-400">
              {sound === "off" ? <VolumeX size={14} strokeWidth={1.75} /> : <Volume2 size={14} strokeWidth={1.75} />}
              <select aria-label="Sound when a session or break ends" value={sound}
                onChange={(e) => { const next = e.target.value as ChimeId; setSound(next); playChime("focus-done", next); }}
                className={`absolute -inset-1.5 opacity-0 cursor-pointer text-xs ${isLight ? "[&>option]:bg-white [&>option]:text-gray-900" : "[&>option]:bg-zinc-900 [&>option]:text-white"}`}>
                {CHIMES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col">
          <div className="my-auto text-center">
            <p className={`text-xs font-medium ${tone}`} role="status">{status}</p>
            <p className="text-5xl font-mono font-semibold tracking-tight text-white/90 leading-tight" role="timer">{formatClock(left)}</p>
            {phase === "idle" ? null : (
              <>
                <div className="h-1 mt-2 rounded-full bg-white/10 overflow-hidden" aria-hidden="true">
                  <div className={`h-full rounded-full ${phase === "break" ? "bg-emerald-400" : running ? "bg-indigo-400" : "bg-amber-400"}`} style={{ width: `${done * 100}%` }} />
                </div>
                {timer.task && <p className="text-xs text-white/70 mt-2 truncate" title={timer.task.title}>{timer.task.title}</p>}
                {timer.pausedByGap && (
                  <p className="text-[11px] text-white/60 mt-1">Vellum was closed or the PC slept. That time isn't counted.</p>
                )}
              </>
            )}
          </div>

          {phase === "idle" && (
            <div className="space-y-2.5 mt-2">
              <div className="flex items-center justify-between">
                <MinutesInput label="Focus" value={focusMin} max={MAX_FOCUS_MIN} onCommit={(v) => setLengths(v, breakMin)} />
                <MinutesInput label="Break" value={breakMin} max={MAX_BREAK_MIN} onCommit={(v) => setLengths(focusMin, v)} />
              </div>
              <button role="switch" aria-checked={autoMini} onClick={() => setAutoMini(!autoMini)}
                className={`w-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors px-3 py-1.5 rounded-lg border ${RING} ${autoMini ? "text-emerald-300 bg-emerald-500/20 border-emerald-500/30" : "bg-white/5 text-white/60 border-white/10"}`}>
                {autoMini && <Check size={13} strokeWidth={2.5} />}Shrink on Start
              </button>
            </div>
          )}

          <div className="flex gap-2 mt-2.5">
            {phase === "idle" && (
              <button className={primary} onClick={() => startSession(null)}>
                <Play size={13} strokeWidth={2} />Start focus
              </button>
            )}
            {phase === "focus" && (
              <>
                {running
                  ? <button className={primary} onClick={pause}><Pause size={13} strokeWidth={2} />Pause</button>
                  : <button className={primary} onClick={resume}><Play size={13} strokeWidth={2} />Resume</button>}
                <button className={secondary} onClick={stop}><Square size={12} strokeWidth={2} />Stop</button>
              </>
            )}
            {phase === "break" && (
              <button className={`${secondary} flex-1`} onClick={stop}><SkipForward size={13} strokeWidth={2} />Skip break</button>
            )}
          </div>
          {total.sessions > 0 && (
            <p className="text-[11px] text-white/60 text-center mt-2.5">
              {`Today: ${total.sessions} ${total.sessions === 1 ? "session" : "sessions"}, ${formatTotal(total.minutes)}`}
            </p>
          )}
        </div>
      </div>
    </Rnd>
  );
}

export default FocusWidget;

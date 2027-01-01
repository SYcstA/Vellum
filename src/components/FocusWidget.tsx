import { useEffect, useMemo, useState } from "react";
import { Pause, Play, PictureInPicture2, SkipForward, Square, Volume2, VolumeX } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { MAX_BREAK_MIN, MAX_FOCUS_MIN, useFocusStore } from "../store/useFocusStore";
import { useLocalToday } from "../utils/date";
import { CHIMES, playChime, type ChimeId } from "../utils/chime";
import { clampMinutes, focusToday, formatClock, formatTotal } from "../utils/focusTimer";
import { shrinkToPill, startSession } from "../utils/useMiniSync";
import { IconButton, LARGE, MAIN, NUMBER, QUIET, Switch } from "./ui";
import WidgetFrame from "./WidgetFrame";

/** For an upgrade from v0.3: free of that version's own default places. */
const DEFAULT = { x: 990, y: 470, width: 320, height: 290 };

/** Whole minutes; commits on blur or Enter, junk goes back to the old value. */
export function MinutesInput({ label, value, max, onCommit }: { label: string; value: number; max: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex items-center gap-1.5 text-xs text-white/60">
      {label}
      <input
        type="text" inputMode="numeric" name={`focus-${label.toLowerCase()}-minutes`} autoComplete="off" maxLength={3} value={draft ?? String(value)}
        onFocus={(e) => { setDraft(String(value)); e.target.select(); }}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
        onBlur={() => { onCommit(clampMinutes(draft ?? "", max, value)); setDraft(null); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        className={NUMBER}
      />
      min
    </label>
  );
}

function FocusWidget() {
  const log = useAppStore((s) => s.focusLog);
  const refreshFocusLog = useAppStore((s) => s.refreshFocusLog);
  const loaded = useAppStore((s) => s.loaded);
  const dataEpoch = useAppStore((s) => s.dataEpoch);
  const { timer, focusMin, breakMin, autoMini, sound, setLengths, setAutoMini, setSound, pause, resume, stop } = useFocusStore();

  const today = useLocalToday();
  useEffect(() => { refreshFocusLog().catch((err) => console.error("Loading the log failed:", err)); }, [refreshFocusLog, today, loaded, dataEpoch]);
  const total = useMemo(() => focusToday(log, today), [log, today]);

  const { phase, running } = timer;
  const chimeName = CHIMES.find((c) => c.id === sound)?.name;

  const [status, tone] =
    phase === "idle" ? ["Ready", "text-white/60"]
    : phase === "break" ? ["Break", "text-emerald-300"]
    : running ? ["Focusing", "text-indigo-300"]
    : ["Paused", "text-amber-300"];
  const left = phase === "idle" ? focusMin * 60_000 : timer.remainingMs;
  const done = phase === "idle" ? 0 : 1 - timer.remainingMs / timer.durationMs;

  return (
    <WidgetFrame name="focus" title="Focus" minWidth={280} minHeight={260} fallback={DEFAULT}
      headerExtra={
        <>
          {phase !== "idle" && <IconButton icon={PictureInPicture2} name="Shrink to pill" small onClick={shrinkToPill} />}
          {/* The dropdown lies invisible over the icon, so it opens, reads and works like any other. */}
          <label title={`Sound: ${chimeName}`} className="relative w-6 h-6 flex items-center justify-center rounded-lg text-white/60 hover:text-white/90 hover:bg-white/10 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-400">
            {sound === "off" ? <VolumeX size={14} strokeWidth={1.75} /> : <Volume2 size={14} strokeWidth={1.75} />}
            <select aria-label="Sound when a session or break ends" value={sound}
              onChange={(e) => { const next = e.target.value as ChimeId; setSound(next); playChime("focus-done", next); }}
              className="absolute inset-0 opacity-0 cursor-pointer text-xs [&>option]:bg-zinc-900 [&>option]:text-white in-data-[theme=light]:[&>option]:bg-white in-data-[theme=light]:[&>option]:text-gray-900">
              {CHIMES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </>
      }>

        <div className="flex-1 overflow-y-auto px-4 pt-2 pb-3">
          {/* In a wide window the controls stay with the time. */}
          <div className="min-h-full w-full max-w-80 mx-auto flex flex-col">
            <div className="my-auto text-center">
              <p className={`text-xs font-medium ${tone}`} role="status">{status}</p>
              <p className="text-5xl font-semibold tabular-nums text-white/90 leading-none pb-1" role="timer">{formatClock(left)}</p>
              {phase !== "idle" && (
                <>
                  <div className="h-1 mt-3 rounded-full bg-white/10 overflow-hidden" aria-hidden="true">
                    <div className={`h-full rounded-full ${phase === "break" ? "bg-emerald-400" : running ? "bg-indigo-400" : "bg-amber-400"}`} style={{ width: `${done * 100}%` }} />
                  </div>
                  {timer.task && <p className="mt-3 text-[13px] text-white/80 truncate" title={timer.task.title}>{timer.task.title}</p>}
                  {timer.pausedByGap && <p className="mt-1 text-[11px] text-white/60 text-balance">Vellum was closed or the PC slept. That time isn't counted.</p>}
                </>
              )}
            </div>

            {phase === "idle" && (
              <div className="mt-2 space-y-1.5">
                <div className="flex items-center justify-between">
                  <MinutesInput label="Focus" value={focusMin} max={MAX_FOCUS_MIN} onCommit={(v) => setLengths(v, breakMin)} />
                  <MinutesInput label="Break" value={breakMin} max={MAX_BREAK_MIN} onCommit={(v) => setLengths(focusMin, v)} />
                </div>
                <Switch on={autoMini} onChange={setAutoMini} row>Shrink on Start</Switch>
              </div>
            )}

            <div className="flex gap-2 mt-2.5">
              {phase === "idle" && (
                <button className={`${MAIN} ${LARGE} flex-1`} onClick={() => startSession(null)}>
                  <Play size={14} strokeWidth={1.75} />Start focus
                </button>
              )}
              {phase === "focus" && (
                <>
                  {running
                    ? <button className={`${MAIN} ${LARGE} flex-1`} onClick={pause}><Pause size={14} strokeWidth={1.75} />Pause</button>
                    : <button className={`${MAIN} ${LARGE} flex-1`} onClick={resume}><Play size={14} strokeWidth={1.75} />Resume</button>}
                  <button className={`${QUIET} ${LARGE}`} onClick={stop}><Square size={13} strokeWidth={1.75} />Stop</button>
                </>
              )}
              {phase === "break" && (
                <button className={`${QUIET} ${LARGE} flex-1`} onClick={stop}><SkipForward size={14} strokeWidth={1.75} />Skip break</button>
              )}
            </div>
            {total.sessions > 0 && (
              <p className="mt-2 text-center text-[11px] tabular-nums text-white/60">
                {`Today: ${total.sessions} ${total.sessions === 1 ? "session" : "sessions"}, ${formatTotal(total.minutes)}`}
              </p>
            )}
          </div>
        </div>
    </WidgetFrame>
  );
}

export default FocusWidget;

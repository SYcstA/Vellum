import { useEffect, useRef, useState } from "react";
import { MAX_FOCUS_MIN, useFocusStore } from "../store/useFocusStore";
import { useAppStore } from "../store/useAppStore";
import type { FocusTask } from "../utils/focusTimer";
import { startSession } from "../utils/useMiniSync";
import { MinutesInput } from "./FocusWidget";
import { Dialog } from "./Overlay";
import { Box, LARGE, MAIN, PLAIN, Switch } from "./ui";

/** The press on a task's timer: starts at once if the user does not want to be asked. False when the dialog has to come:
 *  a session under way is never ended without it. */
export function startFromTask(task: FocusTask): boolean {
  const { askFirst, timer } = useFocusStore.getState();
  if (askFirst || timer.phase !== "idle") return false;
  useAppStore.getState().openFocus();
  startSession(task);
  return true;
}

/** Asks how to focus on a task. Nothing is saved or started before "Start focus". `by`: the button that opened it. */
function FocusDialog({ task, by, onClose }: { task: FocusTask; by: HTMLElement; onClose: () => void }) {
  const { timer, focusMin, breakMin, autoMini, askFirst, setLengths, setAutoMini, setAskFirst } = useFocusStore();
  const [minutes, setMinutes] = useState(focusMin);
  const [shrink, setShrink] = useState(autoMini);
  const [ask, setAsk] = useState(askFirst);
  const go = useRef<HTMLButtonElement>(null);
  const cancel = () => { onClose(); by.focus(); };
  const start = () => {
    setLengths(minutes, breakMin);
    setAutoMini(shrink);
    setAskFirst(ask);
    onClose();
    useAppStore.getState().openFocus();
    startSession(task, true);
  };

  const escape = useRef(cancel);
  escape.current = cancel;
  useEffect(() => {
    const focus = setTimeout(() => go.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") escape.current(); };
    document.addEventListener("keydown", onKey);
    return () => { clearTimeout(focus); document.removeEventListener("keydown", onKey); };
  }, []);

  return (
    <Dialog title="Focus on this task" actions={<>
      <button onClick={cancel} className={`${PLAIN} ${LARGE}`}>Cancel</button>
      <button ref={go} onClick={start} className={`${MAIN} ${LARGE}`}>Start focus</button>
    </>}>
      <p className="shrink-0 line-clamp-2 [@media(max-height:340px)]:line-clamp-1 text-[13px] leading-5 text-white/90" title={task.title}>{task.title}</p>
      {timer.phase !== "idle" && (
        <p className="warn shrink-0 line-clamp-3 [@media(max-height:340px)]:line-clamp-2 mt-1.5 text-xs" title={timer.task?.title}>
          {timer.phase === "break" ? "A break is running and will end."
            : `${timer.task ? `“${timer.task.title}”` : "A session"} is ${timer.running ? "still running" : "paused"} and will be stopped.`}
        </p>
      )}
      <div className="shrink-0 mt-4 space-y-1.5">
        {/* One row in the least window, so that everything is in sight with a session under way too. */}
        <div className="space-y-1.5 [@media(max-height:340px)]:flex [@media(max-height:340px)]:items-center [@media(max-height:340px)]:gap-5 [@media(max-height:340px)]:space-y-0">
          {/* Enter goes on to the button; it does not press it. */}
          <div className="shrink-0" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); go.current!.focus(); } }}>
            <MinutesInput label="Focus" value={minutes} max={MAX_FOCUS_MIN} onCommit={setMinutes} />
          </div>
          <Switch on={shrink} onChange={setShrink} row>Shrink on Start</Switch>
        </div>
        <label className="flex items-center gap-2 py-1 w-fit text-xs text-white/90 cursor-pointer">
          <Box look="strong" checked={ask} onChange={(e) => setAsk(e.target.checked)} />Ask every time
        </label>
      </div>
    </Dialog>
  );
}

export default FocusDialog;

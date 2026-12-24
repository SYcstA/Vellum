import { useEffect, useState } from "react";
import { emitTo, listen } from "@tauri-apps/api/event";
import { PhysicalPosition, availableMonitors, getCurrentWindow, primaryMonitor } from "@tauri-apps/api/window";
import { Maximize2, Pause, Play, SkipForward } from "lucide-react";
import { formatClock, remainingAt } from "../utils/focusTimer";
import { pillStyle } from "../utils/glass";
import { pillPosition, type Area, type MiniCommand, type MiniView, type Point } from "../utils/miniWindow";

const POS_KEY = "vellum_mini_pos";

function savedPosition(): Point | null {
  try { return JSON.parse(localStorage.getItem(POS_KEY) ?? "null"); } catch { return null; }
}

/** Place the pill, show it, and tell the dashboard it may hide. */
async function placeAndShow(): Promise<void> {
  const primary = await primaryMonitor();
  const all = await availableMonitors();
  const ordered = primary ? [primary, ...all.filter((m) => m.name !== primary.name)] : all;
  const areas: Area[] = ordered.map((m) => ({
    x: m.workArea.position.x, y: m.workArea.position.y,
    width: m.workArea.size.width, height: m.workArea.size.height, scale: m.scaleFactor,
  }));
  const at = pillPosition(savedPosition(), areas);
  const pill = getCurrentWindow();
  if (at) await pill.setPosition(new PhysicalPosition(at.x, at.y));
  await pill.show();
  await emitTo("main", "mini-shown");
}

const send = (command: MiniCommand) => {
  emitTo("main", "mini-command", command).catch((err) => console.error("Pill command failed:", err));
};

/** The whole UI of the "mini" window. Uses no store: see miniWindow.ts. */
function FocusPill() {
  const [view, setView] = useState<MiniView | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const unView = listen<MiniView>("mini-view", (e) => {
      document.documentElement.dataset.theme = e.payload.theme === "light" ? "light" : "dark";
      setNow(Date.now());
      setView(e.payload);
    });
    void unView.then(() => emitTo("main", "mini-ready"));
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const unMoved = getCurrentWindow().onMoved(({ payload }) => {
      clearTimeout(debounce);
      debounce = setTimeout(() => {
        try { localStorage.setItem(POS_KEY, JSON.stringify({ x: payload.x, y: payload.y })); } catch { /* best-effort */ }
      }, 300);
    });
    return () => { clearTimeout(debounce); void unView.then((un) => un()); void unMoved.then((un) => un()); };
  }, []);

  const ready = view !== null;
  useEffect(() => {
    if (ready) placeAndShow().catch((err) => console.error("Showing the pill failed:", err));
  }, [ready]);

  const running = view?.timer.running ?? false;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running]);

  if (!view) return null;
  const { timer, theme, floating } = view;
  const expand = floating ? "Show Focus" : "Show dashboard";
  const { phase } = timer;
  const [status, tone] =
    phase === "idle" ? ["Break over", "text-white/60"]
    : phase === "break" ? ["Break", "text-emerald-300"]
    : running ? ["Focusing", "text-indigo-300"]
    : ["Paused", "text-amber-300"];
  const action: { label: string; command: MiniCommand; Icon: typeof Play } =
    phase === "break" ? { label: "Skip break", command: "skip", Icon: SkipForward }
    : phase === "idle" ? { label: "Start next session", command: "start", Icon: Play }
    : running ? { label: "Pause", command: "pause", Icon: Pause }
    : { label: "Resume", command: "resume", Icon: Play };
  const button = "flex items-center justify-center w-8 h-8 rounded-lg shrink-0 text-white/70 hover:text-white hover:bg-white/10 outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";

  return (
    <div
      className="relative glass-noise w-screen h-screen rounded-2xl flex items-center gap-3 pl-4 pr-2 cursor-move select-none"
      style={pillStyle(theme)}
      onMouseDown={(e) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
        getCurrentWindow().startDragging().catch((err) => console.error("Dragging the pill failed:", err));
      }}
    >
      <span className="text-xl font-mono font-semibold text-white/90 shrink-0" role="timer">
        {formatClock(phase === "idle" ? 0 : remainingAt(timer, now))}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium text-white/90 truncate" title={timer.task?.title}>{timer.task?.title ?? "Focus session"}</p>
        <p className={`text-[11px] ${tone}`} role="status">{status}</p>
      </div>
      <div className="flex items-center">
        <button className={button} onClick={() => send(action.command)} aria-label={action.label} title={action.label}>
          <action.Icon size={16} strokeWidth={1.75} />
        </button>
        <button className={button} onClick={() => send("expand")} aria-label={expand} title={expand}>
          <Maximize2 size={15} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}

export default FocusPill;

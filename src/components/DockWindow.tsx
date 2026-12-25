import { Fragment, useEffect, useState } from "react";
import { LayoutDashboard, Pin } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { pillStyle } from "../utils/glass";
import { setPin } from "./floatingActions";
import { DockButton, DockButtons } from "./MasterDock";
import { quitApp } from "./QuitModal";
import { dragWindow } from "./WidgetFrame";
import { ghostLine } from "./WindowControls";

const ANSWER = "text-xs font-medium transition-colors px-4 py-1.5 rounded-lg cursor-pointer";

/** The dock of Floating mode, in a small window of its own. */
export default function DockWindow() {
  const theme = useAppStore((s) => s.widgetThemeColor);
  const setDisplayMode = useAppStore((s) => s.setDisplayMode);
  const pinned = useAppStore((s) => s.floatPositions.dock?.pin ?? false);
  const ghost = useAppStore((s) => s.ghost);
  const ghostShortcut = useAppStore((s) => s.ghostShortcut);
  // The window is too small for QuitModal, so the question replaces the buttons.
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (!asking) return;
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setAsking(false); };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [asking]);

  return (
    <div data-widget="dock" onMouseDown={dragWindow} style={pillStyle(theme)}
      className="relative glass-noise w-screen h-screen rounded-2xl overflow-hidden flex items-center justify-center gap-0.5 px-2 py-1.5 select-none cursor-move [&_button]:outline-none [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-indigo-400">
      {ghost ? (
        <span className="text-xs font-mono text-sky-300">{ghostLine(ghostShortcut)}</span>
      ) : asking ? (
        <>
          <span className={`text-[13px] font-semibold mr-2 ${theme === "light" ? "text-gray-900" : "text-white/90"}`}>Quit?</span>
          <button autoFocus aria-label="Yes, quit Vellum" onClick={quitApp} className={`${ANSWER} text-white ${theme === "light" ? "bg-red-600 hover:bg-red-700" : "bg-red-500/70 hover:bg-red-500/90"}`}>Yes</button>
          <button onClick={() => setAsking(false)} className={`${ANSWER} text-white/60 hover:text-white bg-white/5 hover:bg-white/10`}>No</button>
        </>
      ) : (
        <Fragment key="buttons">
          <DockButtons onQuit={() => setAsking(true)}
            mode={<DockButton icon={LayoutDashboard} name="Dashboard" title="Back to Dashboard" onClick={() => setDisplayMode("dashboard")} />} />
          <button aria-label="Pin" title="Always on top" aria-pressed={pinned} onClick={() => setPin("dock", !pinned)}
            className={`absolute top-1 right-1 flex items-center justify-center w-6 h-6 rounded-lg transition-colors cursor-pointer hover:bg-white/10 ${pinned ? "text-indigo-300" : "text-white/60 hover:text-white/90"}`}>
            <Pin size={12} strokeWidth={1.75} fill={pinned ? "currentColor" : "none"} />
          </button>
        </Fragment>
      )}
    </div>
  );
}

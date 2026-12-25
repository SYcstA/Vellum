import { Fragment, useEffect, useState } from "react";
import { LayoutDashboard, Pin } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { pillStyle } from "../utils/glass";
import { setPin } from "./floatingActions";
import { DockButton, DockButtons } from "./MasterDock";
import { quitApp } from "./QuitModal";
import { dragWindow } from "./WidgetFrame";
import { DANGER, IconButton, QUIET } from "./ui";
import { ghostLine } from "./WindowControls";

const ANSWER = "text-xs px-4 py-1.5 rounded-lg";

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
      className="relative glass-noise w-screen h-screen rounded-2xl overflow-hidden flex items-center justify-center gap-0.5 px-2 py-1.5 select-none cursor-move">
      {ghost ? (
        <span className="text-xs font-medium tabular-nums text-sky-300">{ghostLine(ghostShortcut)}</span>
      ) : asking ? (
        <>
          <span className="text-[13px] font-semibold mr-2 text-white/90">Quit?</span>
          <button autoFocus aria-label="Yes, quit Vellum" onClick={quitApp} className={`${DANGER} ${ANSWER}`}>Yes</button>
          <button onClick={() => setAsking(false)} className={`${QUIET} ${ANSWER}`}>No</button>
        </>
      ) : (
        <Fragment key="buttons">
          <DockButtons onQuit={() => setAsking(true)}
            mode={<DockButton icon={LayoutDashboard} name="Dashboard" title="Back to Dashboard" onClick={() => setDisplayMode("dashboard")} />} />
          <IconButton icon={Pin} name="Pin" title="Always on top" small size={12} aria-pressed={pinned} onClick={() => setPin("dock", !pinned)}
            className="absolute top-1 right-1" tone={pinned ? "text-indigo-300" : undefined} fill={pinned ? "currentColor" : undefined} />
        </Fragment>
      )}
    </div>
  );
}

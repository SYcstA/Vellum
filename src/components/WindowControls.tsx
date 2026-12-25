import { useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { useAppStore } from "../store/useAppStore";
import { glassStyle } from "../utils/glass";
import { fakeMaximize, restoreWindow, isFakeMaximized } from "../utils/window";
import { useSheet } from "./Overlay";
import QuitModal from "./QuitModal";
import { prettyShortcut } from "../utils/shortcut";
import { IconButton } from "./ui";
import { Ghost, Minus, Square, Copy, X } from "lucide-react";

export const ghostLine = (shortcut: string) => `Ghost Mode ON · press ${prettyShortcut(shortcut)} or use tray to exit`;

function WindowControls() {
  const widgetThemeColor = useAppStore((s) => s.widgetThemeColor);
  const widgetOpacity = useAppStore((s) => s.widgetOpacity);
  const sheet = useSheet();
  const ghostShortcut = useAppStore((s) => s.ghostShortcut);
  const [showQuitModal, setShowQuitModal] = useState(false);
  const [isMaximized, setIsMaximized] = useState(isFakeMaximized());
  const ghost = useAppStore((s) => s.ghost);

  const handleHide = async () => {
    try {
      await invoke("update_tray_text", { text: "Show Dashboard" });
      await getCurrentWindow().hide();
    } catch {}
  };

  const handleMaximize = async () => {
    try {
      if (isFakeMaximized()) {
        await restoreWindow();
        setIsMaximized(false);
      } else {
        await fakeMaximize();
        setIsMaximized(true);
      }
    } catch (err) {
      console.error("maximize toggle failed:", err);
    }
  };

  const handleGhost = async () => {
    try {
      await invoke("set_ghost_mode", { enabled: true });
    } catch (err) {
      console.error("ghost mode toggle failed:", err);
    }
  };

  return (
    <>
      <div className="fixed top-3 right-3 z-[9999]">
        <div
          className="relative glass-noise flex items-center gap-0.5 px-1.5 py-1 rounded-xl"
          style={glassStyle(widgetThemeColor, widgetOpacity)}
        >
          <div className="relative group">
            <IconButton icon={Ghost} name="Ghost Mode" title={`Ghost Mode — make the window click-through (Press ${prettyShortcut(ghostShortcut)} to exit)`} onClick={handleGhost} tone={ghost ? "text-sky-300" : undefined} />
            <div className="absolute top-full right-0 mt-1.5 pointer-events-none opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 transition-opacity duration-150 whitespace-nowrap">
              <div className="glass-noise relative rounded-md px-2 py-1 text-[11px] text-white/80" style={sheet}>
                Ghost Mode · {prettyShortcut(ghostShortcut)} to exit
              </div>
            </div>
          </div>
          <IconButton icon={Minus} name="Hide to tray" onClick={handleHide} />
          <IconButton icon={isMaximized ? Copy : Square} name={isMaximized ? "Restore" : "Maximize"} size={13} onClick={handleMaximize} />
          <IconButton icon={X} name="Quit" onClick={() => setShowQuitModal(true)} tone="text-white/60 hover:text-red-400" />
        </div>
      </div>
      {/* Ghost Mode indicator: a click-through window can't take clicks, so show
          a non-interactive badge with the exit hint (tray menu also exits). */}
      {ghost && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9999] pointer-events-none select-none">
          <div className="glass-noise relative rounded-full px-4 py-2 text-xs font-medium tabular-nums text-sky-300" style={sheet}>
            {ghostLine(ghostShortcut)}
          </div>
        </div>
      )}
      <QuitModal open={showQuitModal} onCancel={() => setShowQuitModal(false)} />
    </>
  );
}

export default WindowControls;

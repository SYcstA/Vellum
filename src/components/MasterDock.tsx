import { useState, type ReactNode } from "react";
import { useAppStore } from "../store/useAppStore";
import { glassStyle } from "../utils/glass";
import QuitModal from "./QuitModal";
import { ghostLine } from "./WindowControls";
import { useSheet } from "./Overlay";
import { ListTodo, CalendarDays, NotebookPen, Settings, Power, Minimize2, AppWindow, Timer, Music, type LucideIcon } from "lucide-react";

/** By how often they are used. */
const dockItems = [
  { icon: ListTodo, name: "To-Do" as const },
  { icon: Timer, name: "Focus" as const },
  { icon: CalendarDays, name: "Calendar" as const },
  { icon: NotebookPen, name: "Notes" as const },
  { icon: Music, name: "Sound" as const },
];

const UTILITY = "text-white/60 hover:text-white";

/** `on`: its widget is open. Undefined for what is not a widget. */
export function DockButton({ icon: Icon, name, title = name, tone = UTILITY, on, onClick }: {
  icon: LucideIcon; name: string; title?: string; tone?: string; on?: boolean; onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`dock-button ${on ? "text-white/90 hover:text-white" : tone}`}
      title={title}
    >
      <Icon size={20} strokeWidth={1.75} />
      <span className="text-[11px] font-medium leading-tight tracking-tight whitespace-nowrap">{name}</span>
    </button>
  );
}

/** What both docks hold: the Dashboard's bar and the floating dock window. */
export function DockButtons({ onQuit, mode }: { onQuit: () => void; mode: ReactNode }) {
  const toggleToDo = useAppStore((s) => s.toggleToDo);
  const toggleCalendar = useAppStore((s) => s.toggleCalendar);
  const toggleNotes = useAppStore((s) => s.toggleNotes);
  const toggleFocus = useAppStore((s) => s.toggleFocus);
  const toggleSound = useAppStore((s) => s.toggleSound);
  const toggleSettings = useAppStore((s) => s.toggleSettings);
  const hideWindow = useAppStore((s) => s.hideWindow);

  const opened: Record<string, boolean> = {
    "To-Do": useAppStore((s) => s.isToDoOpen),
    Calendar: useAppStore((s) => s.isCalendarOpen),
    Notes: useAppStore((s) => s.isNotesOpen),
    Focus: useAppStore((s) => s.isFocusOpen),
    Sound: useAppStore((s) => s.isSoundOpen),
  };
  const settingsOpen = useAppStore((s) => s.isSettingsOpen);

  const toggleMap: Record<string, () => void> = {
    "To-Do": toggleToDo,
    Calendar: toggleCalendar,
    Notes: toggleNotes,
    Focus: toggleFocus,
    Sound: toggleSound,
  };

  return (
    <>
      {dockItems.map((item) => (
        <DockButton key={item.name} icon={item.icon} name={item.name} on={opened[item.name]} tone="text-white/80 hover:text-white" onClick={toggleMap[item.name]} />
      ))}
      <div className="shrink-0 w-px h-8 bg-white/10 mx-1.5" />
      <DockButton icon={Settings} name="Settings" on={settingsOpen} onClick={toggleSettings} />
      {mode}
      <DockButton icon={Minimize2} name="Hide" title="Hide to tray" onClick={hideWindow} />
      <DockButton icon={Power} name="Quit" tone="text-white/60 hover:text-red-400" onClick={onQuit} />
    </>
  );
}

function MasterDock() {
  const widgetThemeColor = useAppStore((s) => s.widgetThemeColor);
  const widgetOpacity = useAppStore((s) => s.widgetOpacity);
  const setDisplayMode = useAppStore((s) => s.setDisplayMode);
  const ghost = useAppStore((s) => s.ghost);
  const ghostShortcut = useAppStore((s) => s.ghostShortcut);
  const sheet = useSheet();
  const [showQuitModal, setShowQuitModal] = useState(false);

  return (
    <>
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50">
        {/* A narrow Dashboard gets icons only, with their names as tooltips. */}
        <div data-widget="dock" className="relative glass-noise flex items-center gap-0.5 px-2 py-1.5 rounded-2xl max-[700px]:gap-0 max-[700px]:px-1.5 max-[700px]:[&_button_span]:hidden" style={ghost ? sheet : glassStyle(widgetThemeColor, widgetOpacity)}>
          {/* Click-through: the buttons would take nothing, so the way out stands in their place. */}
          {ghost ? (
            <span className="h-[52px] px-3 flex items-center whitespace-nowrap text-xs font-medium tabular-nums text-sky-300">{ghostLine(ghostShortcut)}</span>
          ) : (
            <DockButtons onQuit={() => setShowQuitModal(true)}
              mode={<DockButton icon={AppWindow} name="Floating" title="Every widget in its own window" onClick={() => setDisplayMode("floating")} />} />
          )}
        </div>
      </div>
      <QuitModal open={showQuitModal} onCancel={() => setShowQuitModal(false)} />
    </>
  );
}

export default MasterDock;

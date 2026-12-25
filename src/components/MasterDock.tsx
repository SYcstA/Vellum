import { useState, type ReactNode } from "react";
import { useAppStore } from "../store/useAppStore";
import { glassStyle } from "../utils/glass";
import QuitModal from "./QuitModal";
import { ListTodo, CalendarDays, NotebookPen, ScrollText, Settings, Power, Minimize2, AppWindow, Timer, Music, type LucideIcon } from "lucide-react";

const dockItems = [
  { icon: ListTodo, name: "To-Do" as const },
  { icon: CalendarDays, name: "Calendar" as const },
  { icon: NotebookPen, name: "Notes" as const },
  { icon: ScrollText, name: "Log" as const },
  { icon: Timer, name: "Focus" as const },
  { icon: Music, name: "Sound" as const },
];

const UTILITY = "text-white/60 hover:text-white";

export function DockButton({ icon: Icon, name, title = name, tone = UTILITY, pressed, onClick }: {
  icon: LucideIcon; name: string; title?: string; tone?: string; pressed?: boolean; onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={pressed}
      className={`flex flex-col items-center gap-1 px-3 py-1.5 ${tone} hover:bg-white/10 rounded-lg transition-all duration-150 cursor-pointer min-w-14`}
      title={title}
    >
      <Icon size={19} strokeWidth={1.75} fill={pressed ? "currentColor" : "none"} />
      <span className="text-[10px] font-medium tracking-tight">{name}</span>
    </button>
  );
}

/** What both docks hold: the Dashboard's bar and the floating dock window. */
export function DockButtons({ onQuit, extra }: { onQuit: () => void; extra?: ReactNode }) {
  const toggleToDo = useAppStore((s) => s.toggleToDo);
  const toggleCalendar = useAppStore((s) => s.toggleCalendar);
  const toggleNotes = useAppStore((s) => s.toggleNotes);
  const toggleLog = useAppStore((s) => s.toggleLog);
  const toggleFocus = useAppStore((s) => s.toggleFocus);
  const toggleSound = useAppStore((s) => s.toggleSound);
  const toggleSettings = useAppStore((s) => s.toggleSettings);
  const hideWindow = useAppStore((s) => s.hideWindow);

  const toggleMap: Record<string, () => void> = {
    "To-Do": toggleToDo,
    Calendar: toggleCalendar,
    Notes: toggleNotes,
    Log: toggleLog,
    Focus: toggleFocus,
    Sound: toggleSound,
  };

  return (
    <>
      {dockItems.map((item) => (
        <DockButton key={item.name} icon={item.icon} name={item.name} tone="text-white/80 hover:text-white" onClick={toggleMap[item.name]} />
      ))}
      <div className="w-px h-8 bg-white/10 mx-1" />
      <DockButton icon={Minimize2} name="Hide" title="Hide to tray" onClick={hideWindow} />
      <DockButton icon={Settings} name="Settings" onClick={toggleSettings} />
      {extra}
      <DockButton icon={Power} name="Quit" tone="text-white/60 hover:text-red-400" onClick={onQuit} />
    </>
  );
}

function MasterDock() {
  const widgetThemeColor = useAppStore((s) => s.widgetThemeColor);
  const widgetOpacity = useAppStore((s) => s.widgetOpacity);
  const setDisplayMode = useAppStore((s) => s.setDisplayMode);
  const [showQuitModal, setShowQuitModal] = useState(false);

  return (
    <>
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50">
        {/* A narrow Dashboard gets icons only, with their names as tooltips. */}
        <div className="relative glass-noise flex items-center gap-1 px-3 py-2 rounded-2xl max-[700px]:gap-0 max-[700px]:px-1.5 max-[700px]:[&_button]:min-w-0 max-[700px]:[&_button]:px-2 max-[700px]:[&_button_span]:hidden max-[400px]:[&_button]:px-1" style={glassStyle(widgetThemeColor, widgetOpacity)}>
          <DockButtons onQuit={() => setShowQuitModal(true)}
            extra={<DockButton icon={AppWindow} name="Floating" title="Every widget in its own window" onClick={() => setDisplayMode("floating")} />} />
        </div>
      </div>
      <QuitModal open={showQuitModal} onCancel={() => setShowQuitModal(false)} />
    </>
  );
}

export default MasterDock;

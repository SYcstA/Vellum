import { lazy, useEffect, type ComponentType } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { floating, type WidgetName } from "./store/shared";
import { useAppStore } from "./store/useAppStore";

const CONTENT: Record<WidgetName, ComponentType> = {
  todo: lazy(() => import("./components/ToDoWidget")),
  calendar: lazy(() => import("./components/CalendarWidget")),
  notes: lazy(() => import("./components/NotesWidget")),
  log: lazy(() => import("./components/LogWidget")),
  focus: lazy(() => import("./components/FocusWidget")),
  sound: lazy(() => import("./components/SoundWidget")),
  settings: lazy(() => import("./components/SettingsWidget")),
  dock: lazy(() => import("./components/MasterDock")),
};

/** Root of a widget window. Timers, reminders and audio stay in App, in the main window. */
export default function FloatingWidget() {
  const theme = useAppStore((s) => s.widgetThemeColor);
  useEffect(() => { document.documentElement.dataset.theme = theme === "light" ? "light" : "dark"; }, [theme]);

  // Effects wait for the lazy content, so the window never shows empty.
  useEffect(() => { getCurrentWindow().show().catch((err) => console.error("Showing the widget failed:", err)); }, []);

  // The stores here belong to the main window's page and die with it (reload).
  useEffect(() => {
    const main = window.opener as Window;
    const close = () => void getCurrentWindow().destroy();
    main.addEventListener("pagehide", close);
    return () => main.removeEventListener("pagehide", close);
  }, []);

  const Content = CONTENT[floating!];
  return <Content />;
}

import { lazy, useEffect, useState, type ComponentType } from "react";
import { flushSync } from "react-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { floating, type WidgetName } from "./store/shared";
import { useAppStore } from "./store/useAppStore";
import { widgetReady } from "./utils/floatWindows";
import { useNoteHotkeys } from "./utils/useNoteHotkeys";

const CONTENT: Record<WidgetName, ComponentType> = {
  todo: lazy(() => import("./components/ToDoWidget")),
  calendar: lazy(() => import("./components/CalendarWidget")),
  notes: lazy(() => import("./components/NotesWidget")),
  log: lazy(() => import("./components/LogWidget")),
  focus: lazy(() => import("./components/FocusWidget")),
  sound: lazy(() => import("./components/SoundWidget")),
  settings: lazy(() => import("./components/SettingsWidget")),
  dock: lazy(() => import("./components/DockWindow")),
};

/** Root of a widget window. Timers, reminders and audio stay in App, in the main window. */
export default function FloatingWidget() {
  const theme = useAppStore((s) => s.widgetThemeColor);
  useEffect(() => { document.documentElement.dataset.theme = theme === "light" ? "light" : "dark"; }, [theme]);

  useEffect(() => {
    void getCurrentWindow().title().then((title) => { document.title = title; });
    // The backdrop of a dialog fills the window, which is square.
    document.body.style.clipPath = "inset(0 round 1rem)";
  }, []);

  // Effects wait for the lazy content, so the window never shows empty.
  useEffect(() => { void widgetReady(floating!); }, []);

  useNoteHotkeys();

  // Closing a window runs no cleanup of its page, and Notes saves what is typed there.
  // Neither does it blur, on which titles and numbers being edited are saved.
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    const leave = () => {
      (document.activeElement as HTMLElement | null)?.blur();
      flushSync(() => setClosing(true));
    };
    window.addEventListener("vellum-close", leave);
    return () => window.removeEventListener("vellum-close", leave);
  }, []);

  // The stores here belong to the main window's page and die with it (reload).
  // `closing`: a listener left there would keep the page of a closed window in memory.
  useEffect(() => {
    if (closing) return;
    const main = window.opener as Window;
    const close = () => void getCurrentWindow().destroy();
    main.addEventListener("pagehide", close);
    return () => main.removeEventListener("pagehide", close);
  }, [closing]);

  const Content = CONTENT[floating!];
  return closing ? null : <Content />;
}

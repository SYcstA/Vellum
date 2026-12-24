import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useAppStore } from "../store/useAppStore";
import { startDisplayMode } from "./floatWindows";

const NOTICE_MS = 6000;

/** Mounted once, in the main window. `dashboard`: draw it; in Floating mode the main window is hidden. */
export function useDisplayMode(): { dashboard: boolean; notice: string } {
  const [dashboard, setDashboard] = useState(() => useAppStore.getState().displayMode !== "floating");
  const [notice, setNotice] = useState("");
  // Sync, so the dashboard's Notes has saved its draft before the Notes window loads it.
  useEffect(() => startDisplayMode((on) => flushSync(() => setDashboard(on)), setNotice), []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice]);
  return { dashboard, notice };
}

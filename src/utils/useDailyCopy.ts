import { useEffect } from "react";
import { dailyCopy } from "../store/backupIO";
import { useAppStore } from "../store/useAppStore";

/** One copy of all data on every day Vellum runs. Main window only. */
export function useDailyCopy(): void {
  const loaded = useAppStore((s) => s.loaded);
  useEffect(() => {
    if (!loaded) return;
    const copy = () => void dailyCopy().catch((err) => console.error("The daily copy failed:", err));
    // Not while Vellum starts; and it can stay in the tray for days.
    const first = setTimeout(copy, 10_000), next = setInterval(copy, 3_600_000);
    return () => { clearTimeout(first); clearInterval(next); };
  }, [loaded]);
}

import { useEffect } from "react";
import { useAppStore } from "../store/useAppStore";
import { lookForUpdate } from "../store/useUpdateStore";
import { localDateStr } from "./date";
import { notify } from "./notify";

/** Looks for a new version after the start and once a day, unless the user does not want to be told. Main window only.
 *  UpdateCard shows it in the Dashboard; in Floating mode there is none, so Windows tells it. */
export function useUpdateReminder(): void {
  const loaded = useAppStore((s) => s.loaded);
  const on = useAppStore((s) => s.tellUpdates);
  useEffect(() => {
    if (!loaded || !on) return;
    let asked = "";
    const look = async () => {
      const today = localDateStr(), { updatesQuietUntil } = useAppStore.getState();
      if (asked === today || today < updatesQuietUntil) return;
      try {
        const found = await lookForUpdate();
        asked = today;
        const { displayMode, updateTold } = useAppStore.getState();
        if (!found || displayMode !== "floating" || updateTold === today) return;
        useAppStore.setState({ updateTold: today });
        await notify(`Vellum ${found.version} is available`, "Update, or choose when to be reminded, in Settings → General.");
      } catch (err) {
        console.debug("No answer about a new version:", err); // again in an hour
      }
    };
    // Not while Vellum starts; and it can stay in the tray for days.
    const first = setTimeout(look, 30_000), next = setInterval(look, 3_600_000);
    return () => { clearTimeout(first); clearInterval(next); };
  }, [loaded, on]);
}

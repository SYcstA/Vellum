import { useEffect } from "react";
import { useAlbumStore } from "../store/useAlbumStore";
import { useFocusStore } from "../store/useFocusStore";
import { useSoundStore } from "../store/useSoundStore";

/** Finds the albums at start and tells the player when a session runs. Mounted once, in the main window. */
export function useSoundSync(): void {
  useEffect(() => { void useSoundStore.getState().refresh().then(() => useAlbumStore.getState().load()); }, []);
  const focusing = useFocusStore((s) => s.timer.phase === "focus" && s.timer.running);
  useEffect(() => useSoundStore.getState().setFocusing(focusing), [focusing]);
}

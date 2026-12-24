import { fromMain } from "../store/shared";
import { duck, soundFile } from "./soundEngine";

export type ChimeKind = "focus-done" | "break-done";

export const CHIMES = [
  { id: "bell", name: "Bell" },
  { id: "marimba", name: "Marimba" },
  { id: "musicbox", name: "Music box" },
  { id: "digital", name: "Digital" },
  { id: "gong", name: "Gong" },
  { id: "off", name: "Off" },
] as const;
export type ChimeId = (typeof CHIMES)[number]["id"];

const VOLUME = 0.7;

/** Rings for the end of a step. Comes from Vellum itself, so Do Not Disturb doesn't mute it.
 *  Always in the main window: the music it turns down plays there. */
export const playChime = fromMain("playChime", () => (kind: ChimeKind, sound: ChimeId): void => {
  if (sound === "off") return;
  const audio = new Audio(soundFile(`${sound}-${kind === "focus-done" ? "focus" : "break"}`));
  audio.volume = VOLUME;
  audio.onplaying = () => duck(audio.duration);
  audio.play().catch((err) => console.error("Chime failed:", err));
});

import { getCurrentWindow } from "@tauri-apps/api/window";
import { useAppStore } from "../store/useAppStore";
import { closeWidget } from "../utils/floatWindows";
import type { WidgetName } from "../utils/layout";

/* What the two extra header buttons of a floating widget window do. */

export function setPin(name: WidgetName, on: boolean): void {
  useAppStore.getState().setFloatPosition(name, { pin: on });
  getCurrentWindow().setAlwaysOnTop(on).catch((err) => console.error("Pinning failed:", err));
}

/** The main window sees the flag change and closes the window. */
export const close = (name: WidgetName): void => closeWidget(name);

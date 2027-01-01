import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "../store/useAppStore";
import DockWindow from "./DockWindow";
import MasterDock from "./MasterDock";
import WindowControls from "./WindowControls";
import SettingsWidget from "./SettingsWidget";
import LogWidget from "./LogWidget";

const invoke = vi.hoisted(() => vi.fn(async (_cmd: string) => null));
vi.mock("@tauri-apps/api/core", () => ({ invoke, convertFileSrc: (p: string) => p }));
const startDragging = vi.hoisted(() => vi.fn(async () => {}));
const setAlwaysOnTop = vi.hoisted(() => vi.fn(async (_on: boolean) => {}));
vi.mock("@tauri-apps/api/window", async (original) => ({
  ...(await original<object>()),
  getCurrentWindow: () => ({ startDragging, setAlwaysOnTop }),
}));
vi.mock("@tauri-apps/plugin-window-state", () => ({ saveWindowState: vi.fn(async () => {}), StateFlags: { SIZE: 1, POSITION: 2 } }));
vi.mock("@tauri-apps/plugin-autostart", () => ({ enable: vi.fn(), disable: vi.fn(), isEnabled: async () => false }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const render = (component: ComponentType) => act(() => root.render(createElement(component)));
const labels = () => [...host.querySelectorAll("button")].map((b) => b.textContent);
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === text)!;
const click = (text: string) => act(() => button(text).click());
const toggleToDo = vi.fn();
const setDisplayMode = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ ghost: false });
  useAppStore.setState({ toggleToDo, setDisplayMode, displayMode: "dashboard" } as never);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("DockWindow", () => {
  it("has the Dashboard dock's buttons, what is used most first, plus the way back", () => {
    render(MasterDock);
    expect(labels()).toEqual(["To-Do", "Focus", "Calendar", "Notes", "Sound", "Settings", "Floating", "Hide", "Quit"]);
    click("Floating");
    expect(setDisplayMode).toHaveBeenLastCalledWith("floating");
    render(DockWindow);
    // The pin is only an icon in the corner.
    expect(labels()).toEqual(["To-Do", "Focus", "Calendar", "Notes", "Sound", "Settings", "Dashboard", "Hide", "Quit", ""]);
    click("To-Do");
    expect(toggleToDo).toHaveBeenCalledTimes(1);
    click("Dashboard");
    expect(setDisplayMode).toHaveBeenCalledWith("dashboard");
  });

  it("in Ghost Mode the Dashboard dock says how to get out, in place of its buttons", () => {
    render(MasterDock);
    act(() => useAppStore.setState({ ghost: true }));
    expect(labels()).toEqual([]);
    expect(host.querySelector("[data-widget=dock]")!.textContent).toBe("Ghost Mode ON · press Ctrl + Alt + G or use tray to exit");
    // The window controls no longer put a second line over the dock.
    render(WindowControls);
    expect(host.textContent).not.toContain("Ghost Mode ON");
    act(() => useAppStore.setState({ ghost: false }));
    render(MasterDock);
    expect(labels()).toContain("To-Do");
  });

  it("shows which widgets are open, on both docks", () => {
    useAppStore.setState({ isToDoOpen: true, isNotesOpen: false, isSettingsOpen: true });
    for (const dock of [MasterDock, DockWindow]) {
      render(dock);
      expect(["To-Do", "Notes", "Settings"].map((n) => button(n).getAttribute("aria-pressed"))).toEqual(["true", "false", "true"]);
      expect(button("Hide").hasAttribute("aria-pressed")).toBe(false);
    }
    act(() => useAppStore.setState({ isToDoOpen: false, isNotesOpen: true }));
    expect(["To-Do", "Notes"].map((n) => button(n).getAttribute("aria-pressed"))).toEqual(["false", "true"]);
  });

  it("moves its window by the background, not by a button", () => {
    render(DockWindow);
    const down = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail: 1 })); });
    down(button("Notes"));
    expect(startDragging).not.toHaveBeenCalled();
    down(host.firstElementChild!);
    expect(startDragging).toHaveBeenCalledTimes(1);
  });

  it("can be pinned like the widgets", () => {
    useAppStore.setState({ floatPositions: { dock: { x: 5 } } });
    render(DockWindow);
    const pin = host.querySelector<HTMLButtonElement>("[aria-label=Pin]")!;
    expect(pin.getAttribute("aria-pressed")).toBe("false");
    act(() => pin.click());
    expect(pin.getAttribute("aria-pressed")).toBe("true");
    expect(setAlwaysOnTop).toHaveBeenLastCalledWith(true);
    expect(useAppStore.getState().floatPositions.dock).toEqual({ x: 5, pin: true });
    expect(button("Quit").hasAttribute("aria-pressed")).toBe(false);
  });

  it("says that Ghost Mode is on instead of offering buttons that take no clicks", () => {
    useAppStore.setState({ ghost: true });
    render(DockWindow);
    expect(labels()).toEqual([]);
    expect(host.textContent).toBe("Ghost Mode ON · press Ctrl + Alt + G or use tray to exit");
    // Fading makes it too faint to read in Light.
    expect(host.querySelector(".animate-pulse")).toBeNull();
    act(() => useAppStore.setState({ ghost: false }));
    expect(labels()).toContain("To-Do");
  });

  it("asks to quit inside the dock, not in a full-screen modal", async () => {
    render(DockWindow);
    click("Quit");
    expect(host.textContent).toBe("Quit?YesNo");
    expect(host.querySelector(".fixed")).toBeNull();
    expect(document.activeElement).toBe(button("Yes"));
    expect(button("Yes").getAttribute("aria-label")).toBe("Yes, quit Vellum");
    click("No");
    expect(labels()).toContain("Dashboard");
    click("Quit");
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(labels()).toContain("Dashboard");
    expect(invoke).not.toHaveBeenCalled();
    click("Quit");
    await act(async () => button("Yes").click());
    expect(invoke).toHaveBeenCalledWith("kill_app");
  });
});

describe("Activity Log", () => {
  it("opens and closes from Settings", () => {
    useAppStore.setState({ isLogOpen: false });
    render(SettingsWidget);
    expect(button("Activity Log").getAttribute("aria-pressed")).toBe("false");
    click("Activity Log");
    expect(useAppStore.getState().isLogOpen).toBe(true);
    expect(button("Activity Log").getAttribute("aria-pressed")).toBe("true");
  });

  it("has a Close button on the Dashboard, as the dock no longer shows it", () => {
    useAppStore.setState({ isLogOpen: true, refreshLogs: async () => {} } as never);
    render(LogWidget);
    act(() => host.querySelector<HTMLButtonElement>("[aria-label=Close]")!.click());
    expect(useAppStore.getState().isLogOpen).toBe(false);
  });
});

describe("Display setting", () => {
  it("switches the mode", () => {
    render(SettingsWidget);
    expect(button("Dashboard").getAttribute("aria-pressed")).toBe("true");
    expect(button("Floating").getAttribute("aria-pressed")).toBe("false");
    expect(host.textContent).toContain("Wallpaper");
    expect(host.textContent).toContain("Tidy up widgets");
    expect(host.textContent).toContain("Widget Opacity");
    click("Floating");
    expect(setDisplayMode).toHaveBeenCalledWith("floating");
  });

  it("drops wallpaper and opacity in Floating", () => {
    useAppStore.setState({ displayMode: "floating" } as never);
    render(SettingsWidget);
    expect(button("Floating").getAttribute("aria-pressed")).toBe("true");
    expect(host.textContent).not.toContain("Wallpaper");
    expect(host.textContent).toContain("Tidy up widgets");
    expect(host.textContent).not.toContain("Widget Opacity");
  });
});

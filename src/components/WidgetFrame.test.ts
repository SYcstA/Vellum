import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "../store/useAppStore";
import { pillStyle } from "../utils/glass";
import SettingsWidget from "./SettingsWidget";
import WidgetFrame, { isFloating } from "./WidgetFrame";

const startDragging = vi.hoisted(() => vi.fn(async () => {}));
const setAlwaysOnTop = vi.hoisted(() => vi.fn(async (_on: boolean) => {}));
vi.mock("@tauri-apps/api/window", async (original) => ({
  ...(await original<object>()),
  getCurrentWindow: () => ({ startDragging, setAlwaysOnTop }),
}));
const tidyFloating = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("../utils/floatWindows", async (original) => ({ ...(await original<object>()), tidyFloating }));
vi.mock("@tauri-apps/plugin-autostart", () => ({ enable: vi.fn(), disable: vi.fn(), isEnabled: async () => false }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function render(url: string) {
  window.history.replaceState(null, "", url);
  act(() => root.render(createElement(WidgetFrame, {
    name: "todo", title: "To-Do", minWidth: 320, minHeight: 280,
    headerExtra: createElement("button", { id: "extra" }, "New"),
    children: createElement("p", { id: "body" }, "rows"),
  })));
}
const q = (selector: string) => host.querySelector<HTMLElement>(selector)!;
const header = () => q(".drag-header");
const mouseDown = (target: Element, detail = 1) =>
  act(() => { target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail })); });
const click = (target: HTMLElement) => act(() => target.click());
const saved = () => useAppStore.getState().widgetPositions.todo;
/** Bigger than the jsdom window allows, so the Dashboard clamp has to move it. */
const OFF_SCREEN = { x: 5000, y: 5000, width: 420, height: 400 };

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.getState().setWidgetPosition("todo", { x: 40, y: 60, width: 420, height: 400 });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("WidgetFrame in the Dashboard", () => {
  it("is a draggable box with the title, the extra control and the body", () => {
    render("/");
    expect(isFloating()).toBe(false);
    expect(q(".react-draggable")).not.toBeNull();
    expect(header()?.textContent).toBe("To-DoNew");
    expect(q(".react-draggable #body")).not.toBeNull();
    expect(q("[aria-label=Pin]")).toBeNull();
    expect(q("[aria-label=Close]")).toBeNull();
    mouseDown(header());
    expect(startDragging).not.toHaveBeenCalled();
  });

  it("shows a widget whose place is off screen inside, and keeps the place", () => {
    useAppStore.getState().setWidgetPosition("todo", { ...OFF_SCREEN, x: window.innerWidth - 420, y: window.innerHeight - 400 });
    render("/");
    const { transform } = q(".react-draggable").style;
    act(() => root.unmount());
    root = createRoot(host);
    useAppStore.getState().setWidgetPosition("todo", OFF_SCREEN);
    render("/");
    expect(q(".react-draggable").style.transform).toBe(transform);
    for (const type of ["mousedown", "mouseup"]) act(() => { header().dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 9, clientY: 9 })); });
    expect(saved()).toEqual(OFF_SCREEN);
  });
});

describe("a Dashboard widget taller than the window", () => {
  const TALL = { x: 40, y: 0, width: 420, height: 2000 };
  const mouse = (target: EventTarget, type: string, clientX: number) => act(() => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY: 9 })); });
  const drag = (target: Element) => { mouse(target, "mousedown", 100); mouse(document, "mousemove", 130); mouse(document, "mouseup", 130); };
  beforeEach(() => { useAppStore.getState().setWidgetPosition("todo", TALL); render("/"); });

  it("is drawn as high as the window", () => {
    expect(q(".react-draggable").style.height).toBe(`${window.innerHeight}px`);
    expect(saved()).toEqual(TALL);
  });
  it("keeps its own height when it is dragged", () => {
    drag(header());
    expect(saved()).toEqual({ ...TALL, x: 70 });
  });
  it("keeps its own height when only its width is changed", () => {
    // jsdom measures nothing.
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(420);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(window.innerHeight);
    drag([...host.querySelectorAll<HTMLElement>("*")].find((e) => e.style.cursor === "col-resize" && e.style.right === "-5px")!);
    expect(saved()).toMatchObject({ width: 450, height: 2000 });
    vi.restoreAllMocks();
  });
});

describe("WidgetFrame in its own window", () => {
  it("fills the window with the nearly solid surface instead of a draggable box", () => {
    render("/?w=todo");
    expect(isFloating()).toBe(true);
    expect(q(".react-draggable")).toBeNull();
    const surface = host.firstElementChild as HTMLElement;
    expect(surface?.style.width).toBe("100vw");
    expect(surface?.style.height).toBe("100vh");
    const expected = document.createElement("div");
    expected.style.backgroundColor = pillStyle(useAppStore.getState().widgetThemeColor).backgroundColor as string;
    expect(surface?.style.backgroundColor).toBe(expected.style.backgroundColor);
    expect(q("#body")).not.toBeNull();
  });

  it("leaves the Dashboard position alone, however small the window is", () => {
    useAppStore.getState().setWidgetPosition("todo", OFF_SCREEN);
    render("/?w=todo");
    expect(q("#body")).not.toBeNull();
    expect(saved()).toEqual(OFF_SCREEN);
  });

  it("drags the window by the header, not by its controls, and never on a double click", () => {
    render("/?w=todo");
    mouseDown(header().querySelector("span")!);
    expect(startDragging).toHaveBeenCalledTimes(1);
    mouseDown(q("#extra"));
    mouseDown(q("[aria-label=Close] svg"));
    mouseDown(header(), 2);
    mouseDown(q("#body"));
    expect(startDragging).toHaveBeenCalledTimes(1);
    expect(q("[data-tauri-drag-region]")).toBeNull();
  });

  it("pins, unpins and closes", () => {
    useAppStore.setState({ isToDoOpen: true, floatPositions: {} });
    render("/?w=todo");
    const pin = q("[aria-label=Pin]");
    expect(pin?.getAttribute("aria-pressed")).toBe("false");
    click(pin);
    expect(pin.getAttribute("aria-pressed")).toBe("true");
    expect(setAlwaysOnTop).toHaveBeenLastCalledWith(true);
    expect(useAppStore.getState().floatPositions.todo).toEqual({ pin: true });
    click(pin);
    expect(setAlwaysOnTop).toHaveBeenLastCalledWith(false);
    expect(useAppStore.getState().floatPositions.todo).toEqual({ pin: false });
    click(q("[aria-label=Close]"));
    expect(useAppStore.getState().isToDoOpen).toBe(false);
  });

  it("knows it was pinned the last time", () => {
    useAppStore.setState({ floatPositions: { todo: { pin: true } } });
    render("/?w=todo");
    expect(q("[aria-label=Pin]")?.getAttribute("aria-pressed")).toBe("true");
  });
});

describe("Settings widget", () => {
  const buttons = () => [...host.querySelectorAll("button")].map((b) => b.getAttribute("title") ?? b.textContent);
  const show = async (url: string) => {
    window.history.replaceState(null, "", url);
    await act(async () => root.render(createElement(SettingsWidget)));
  };

  it("keeps Tidy up and its Close button in the Dashboard", async () => {
    await show("/");
    expect(buttons()).toContain("Tidy up widgets");
    expect(buttons().filter((b) => b === "Close")).toHaveLength(1);
  });

  it("has one Close in its own window, and Tidy up for the windows", async () => {
    useAppStore.setState({ displayMode: "floating" });
    await show("/?w=settings");
    expect(buttons().filter((b) => b === "Close")).toHaveLength(1);
    click([...host.querySelectorAll("button")].find((b) => b.textContent === "Tidy up widgets")!);
    expect(tidyFloating).toHaveBeenCalledTimes(1);
    useAppStore.setState({ displayMode: "dashboard" });
  });

  it.each(["/", "/?w=settings"])("offers the sizes in both modes (%s)", async (url) => {
    useAppStore.setState({ uiSize: 1 });
    await show(url);
    const sizes = () => [...q("[aria-label=Size]").querySelectorAll("button")];
    expect(sizes().map((b) => b.textContent)).toEqual(["0.5x", "0.75x", "1x", "1.25x", "1.5x", "2x"]);
    expect(sizes().filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent)).toEqual(["1x"]);
    click(sizes()[4]);
    expect(useAppStore.getState().uiSize).toBe(1.5);
    expect(sizes()[4].getAttribute("aria-pressed")).toBe("true");
    const fit = [...host.querySelectorAll<HTMLElement>("[role=switch]")].find((b) => b.textContent === "Fit to screen")!;
    expect(fit.getAttribute("aria-checked")).toBe("true");
    click(fit);
    expect(useAppStore.getState().fitToScreen).toBe(false);
    expect(fit.getAttribute("aria-checked")).toBe("false");
    click(fit);
  });
});

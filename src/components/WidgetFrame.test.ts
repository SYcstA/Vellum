import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "../store/useAppStore";
import { pillStyle } from "../utils/glass";
import { useSoundStore } from "../store/useSoundStore";
import { BAR } from "../utils/layout";
import SettingsWidget from "./SettingsWidget";
import SoundWidget from "./SoundWidget";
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

describe("the header of a Dashboard widget with the keyboard", () => {
  const press = (key: string, more = {}, target: HTMLElement = header()) => {
    const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
    act(() => { target.dispatchEvent(e); });
    return e.defaultPrevented;
  };
  const shift = { shiftKey: true };
  const place = (x: number, y: number, width = 420, height = 400) => ({ x, y, width, height });

  it("moves the widget with the arrows", () => {
    render("/");
    expect([header().tabIndex, header().getAttribute("aria-label")]).toEqual([0, "To-Do: arrows move, Shift and arrows resize"]);
    expect([press("ArrowRight"), press("ArrowDown"), press("ArrowDown")]).toEqual([true, true, true]);
    expect(saved()).toEqual(place(50, 80));
    press("ArrowLeft"); press("ArrowUp");
    expect(saved()).toEqual(place(40, 70));
  });

  it("stops at the edges of the window", () => {
    render("/");
    for (let i = 0; i < 6; i++) { press("ArrowLeft"); press("ArrowUp"); }
    press("ArrowUp");
    expect(saved()).toEqual(place(0, 0));
    for (let i = 0; i < 90; i++) { press("ArrowRight"); press("ArrowDown"); }
    expect(saved()).toEqual(place(innerWidth - 420, innerHeight - 400));
  });

  it("resizes it with Shift, from its least size to the edge of the window", () => {
    render("/");
    press("ArrowRight", shift); press("ArrowUp", shift);
    expect(saved()).toEqual(place(40, 60, 430, 390));
    for (let i = 0; i < 20; i++) { press("ArrowLeft", shift); press("ArrowUp", shift); }
    expect(saved()).toEqual(place(40, 60, 320, 280));
    for (let i = 0; i < 90; i++) { press("ArrowRight", shift); press("ArrowDown", shift); }
    expect(saved()).toEqual(place(40, 60, innerWidth - 40, innerHeight - 60));
  });

  it("leaves alone: other keys, keys on its buttons, a place that is only pulled in, and a floating window", () => {
    render("/");
    expect([press("ArrowRight", { ctrlKey: true }), press("a"), press("ArrowRight", {}, q("#extra"))]).toEqual([false, false, false]);
    expect(saved()).toEqual(place(40, 60));
    act(() => useAppStore.getState().setWidgetPosition("todo", OFF_SCREEN));
    press("ArrowRight"); press("ArrowRight", shift);
    expect(saved()).toEqual(OFF_SCREEN);
    render("/?w=todo");
    expect(header().hasAttribute("tabindex")).toBe(false);
    press("ArrowLeft");
    expect(saved()).toEqual(OFF_SCREEN);
  });
});

describe("Sound's bar in the Dashboard with the keyboard", () => {
  const draw = (url: string) => {
    window.history.replaceState(null, "", url);
    act(() => root.render(createElement(SoundWidget)));
  };
  const press = (key: string, shiftKey = false, target: Element = header()) => act(() => { target.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true })); });
  const bar = () => useAppStore.getState().widgetPositions.soundBar;
  beforeEach(() => {
    act(() => useSoundStore.setState({ form: "bar", listOpen: false }));
    useAppStore.getState().setWidgetPosition("soundBar", { x: 40, y: 60, width: 420, height: BAR });
  });

  it("moves, and changes only its width", () => {
    draw("/");
    expect([header().tabIndex, header().getAttribute("role"), header().getAttribute("aria-label")]).toEqual([0, "group", "Sound: arrows move, Shift and arrows resize"]);
    press("ArrowRight"); press("ArrowDown");
    expect(bar()).toEqual({ x: 50, y: 70, width: 420, height: BAR });
    press("ArrowRight", true); press("ArrowDown", true); press("ArrowUp", true);
    expect(bar()).toEqual({ x: 50, y: 70, width: 430, height: BAR });
  });

  it("stays where it is for keys on its buttons, and in a window of its own", () => {
    draw("/");
    press("ArrowRight", false, q("[aria-label='Songs and albums']"));
    expect(bar()).toEqual({ x: 40, y: 60, width: 420, height: BAR });
    draw("/?w=sound");
    expect(header().hasAttribute("tabindex")).toBe(false);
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
  it("keeps its own height when the keyboard moves it or changes its width", () => {
    for (const shiftKey of [false, true]) act(() => { header().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, shiftKey })); });
    expect(saved()).toEqual({ ...TALL, x: 50, width: 430 });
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

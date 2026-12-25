import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const maximized = vi.hoisted(() => ({ on: false }));
vi.mock("./window", async (original) => ({ ...(await original<object>()), isFakeMaximized: () => maximized.on }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => null }));

import WidgetFrame from "../components/WidgetFrame";
import { useAppStore } from "../store/useAppStore";
import { useSoundStore } from "../store/useSoundStore";
import { BAR, tidyLayout, type Rect } from "./layout";
import { openWidgets, tidyDashboard, useDashboardWidgets } from "./widgets";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const store = () => useAppStore.getState();
const CLOSED = { isToDoOpen: false, isCalendarOpen: false, isNotesOpen: false, isLogOpen: false, isFocusOpen: false, isSoundOpen: false, isSettingsOpen: false };
const TODO = { x: 100, y: 100, width: 400, height: 400 };
const hit = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

let host: HTMLDivElement;
let root: Root;
let mounts = 0;
/** What App.tsx does with these: all seven in a fixed order. */
function Dashboard({ on = true }: { on?: boolean }) {
  useDashboardWidgets(on);
  const open = useAppStore((s) => openWidgets(s).join());
  if (!on) return null;
  return (["todo", "calendar", "notes", "sound"] as const).filter((n) => open.split(",").includes(n)).map((n) =>
    createElement(WidgetFrame, { key: n, name: n, title: n, minWidth: 280, minHeight: 260, children: createElement("p", { ref: (el: unknown) => { if (el) mounts++; } }, n) }));
}
const boxes = () => [...host.querySelectorAll<HTMLElement>(".react-draggable")];
const box = (name: string) => boxes().find((b) => b.querySelector("p")!.textContent === name)!;
/** From the back to the front. */
const order = () => boxes().sort((a, b) => Number(a.style.zIndex) - Number(b.style.zIndex)).map((b) => b.querySelector("p")!.textContent);
const press = (el: Element) => act(() => { el.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
const show = (on = true) => act(() => root.render(createElement(Dashboard, { on })));

beforeEach(() => {
  Object.assign(window, { innerWidth: 1824, innerHeight: 980 });
  maximized.on = false;
  mounts = 0;
  useAppStore.setState({ ...CLOSED, isToDoOpen: true, isNotesOpen: true, raised: null, stack: [], zoomed: {}, uiSize: 1, displayMode: "dashboard", dashboardPlace: null,
    widgetPositions: { todo: TODO, notes: { x: 600, y: 100, width: 600, height: 500 }, calendar: { ...TODO, x: 110 }, sound: { x: 1300, y: 100, width: 300, height: 300 } } });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the order of the widgets in the Dashboard", () => {
  it("brings a pressed widget to the front, without mounting anything again, below the dock", () => {
    show();
    press(box("todo").querySelector("p")!);
    expect(order()).toEqual(["notes", "todo"]);
    press(box("notes").querySelector(".drag-header")!);
    expect(order()).toEqual(["todo", "notes"]);
    expect(mounts).toBe(2);
    for (const b of boxes()) expect(Number(b.style.zIndex)).toBeLessThan(40);
  });

  it("brings a widget to the front when the keyboard focus goes into it", () => {
    show();
    expect(order()).toEqual(["todo", "notes"]);
    const text = box("todo").querySelector("p")!;
    text.tabIndex = 0;
    act(() => text.focus());
    expect(order()).toEqual(["notes", "todo"]);
  });

  it("puts a widget in front that was just opened or asked for", () => {
    show();
    act(() => store().toggleSound());
    expect(order().pop()).toBe("sound");
    act(() => store().openNotesWithHighlight("n1"));
    expect(order().pop()).toBe("notes");
    act(() => store().toggleSound());
    act(() => store().toggleSound());
    expect(order().pop()).toBe("sound");
  });

  it("remembers the order", () => {
    show();
    press(box("todo"));
    expect(JSON.parse(localStorage.getItem("productivity-app-storage")!).state.stack).toEqual(["todo"]);
  });
});

describe("opening a widget", () => {
  it("does not put it on top of another one if there is room", () => {
    show();
    act(() => store().toggleCalendar());
    const at = store().widgetPositions.calendar!;
    expect(at).toMatchObject({ width: 400, height: 400 });
    expect([hit(at, TODO), hit(at, store().widgetPositions.notes!)]).toEqual([false, false]);
  });

  it("keeps its own place when that is free, and at the start", () => {
    const before = store().widgetPositions;
    useAppStore.setState({ isCalendarOpen: true });
    show();
    act(() => store().toggleSound());
    expect(store().widgetPositions).toEqual(before);
  });

  it("looks after a widget that was opened in Floating, once the Dashboard is back", () => {
    show();
    show(false);
    act(() => store().toggleCalendar());
    expect(store().widgetPositions.calendar).toMatchObject({ x: 110 });
    show();
    expect(hit(store().widgetPositions.calendar!, TODO)).toBe(false);
  });
});

describe("the two forms of Sound", () => {
  afterEach(() => useSoundStore.setState({ form: "panel" }));
  it("each have a place of their own; the bar starts flat in a corner, free of the others", () => {
    show();
    act(() => store().toggleSound());
    const { sound } = store().widgetPositions;
    act(() => useSoundStore.getState().setForm("bar"));
    const { soundBar, todo, notes } = store().widgetPositions;
    expect(soundBar).toMatchObject({ height: BAR });
    expect(soundBar!.y).toBeGreaterThan(980 / 2);
    expect([hit(soundBar!, todo!), hit(soundBar!, notes!)]).toEqual([false, false]);
    act(() => store().setWidgetPosition("soundBar", { ...soundBar!, x: 20 }));
    act(() => useSoundStore.getState().setForm("panel"));
    expect(store().widgetPositions).toMatchObject({ sound, soundBar: { x: 20 } });
  });
  it.each([1, 1.5])("at %dx the bar gets its corner in the Dashboard, also when it was only ever open in Floating", (uiSize) => {
    useAppStore.setState({ isSoundOpen: true, uiSize });
    useSoundStore.setState({ form: "bar" });
    show(false);
    show();
    const { soundBar, todo, notes } = { ...store().widgetPositions, ...store().zoomed.dashboard?.places };
    expect(soundBar).toMatchObject({ height: BAR });
    expect(soundBar!.y).toBeGreaterThan(980 / 2);
    expect([hit(soundBar!, todo!), hit(soundBar!, notes!)]).toEqual([false, false]);
    act(() => store().toFront("todo"));
    act(() => store().toggleCalendar());
    expect(order().slice(-2)).toEqual(["todo", "calendar"]);
  });
  it("the bar is in its corner at a Size where it has no place yet, and once the window has that size", () => {
    const bar = createElement(WidgetFrame, { name: "sound", place: "soundBar", bar: true, title: "Sound", minWidth: 360, minHeight: BAR, children: createElement("p", null, "sound") });
    act(() => store().setWidgetPosition("soundBar", { x: 0, y: 0, width: 440, height: BAR })); // without a layout, the drag library adds where it was first drawn
    act(() => root.render(bar));
    act(() => useAppStore.setState({ widgetPositions: {} }));
    for (const [innerWidth, innerHeight] of [[1216, 653], [1824, 980]]) {
      act(() => { Object.assign(window, { innerWidth, innerHeight }); window.dispatchEvent(new Event("resize")); });
      const { x, y } = tidyLayout(innerWidth, innerHeight, ["soundBar"]).soundBar!;
      expect(box("sound").style.transform).toBe(`translate(${x}px,${y}px)`);
    }
  });
  it("Tidy up follows the form", () => {
    act(() => { store().toggleSound(); useSoundStore.getState().setForm("bar"); tidyDashboard(); });
    expect(store().widgetPositions.soundBar).toEqual(tidyLayout(1824, 980, ["todo", "notes", "soundBar"]).soundBar);
    expect(store().widgetPositions.sound).toMatchObject({ x: 1300 });
  });
});

describe("opening a widget in a window that is smaller than its place was made for", () => {
  /** Where it is drawn, as opposed to where it is saved. */
  const drawn = (name: string): Rect => {
    const { transform, width, height } = box(name).style;
    const [x, y] = transform.match(/-?[\d.]+/g)!.map(Number);
    return { x, y, width: parseInt(width), height: parseInt(height) };
  };
  const PLACES = { notes: { x: 800, y: 80, width: 600, height: 460 }, sound: { x: 1487, y: 100, width: 320, height: 400 } };
  beforeEach(() => useAppStore.setState({ isToDoOpen: false, widgetPositions: PLACES, dashboardPlace: { x: 48, y: 26, width: 1824, height: 980 } }));

  it.each([[1.5, 1216, 653], [1, 1300, 700]])("at %dx in %ix%i it is not drawn on top of another one", (uiSize, innerWidth, innerHeight) => {
    useAppStore.setState({ uiSize });
    Object.assign(window, { innerWidth, innerHeight });
    show();
    act(() => store().toggleSound());
    expect(hit(drawn("sound"), drawn("notes"))).toBe(false);
    expect(drawn("sound")).toMatchObject({ width: 320, height: 400 });
  });

  it("leaves its place at 1x alone when it is moved at another Size", () => {
    useAppStore.setState({ uiSize: 1.5 });
    Object.assign(window, { innerWidth: 1216, innerHeight: 653 });
    show();
    act(() => store().toggleSound());
    expect(store().zoomed.dashboard!.places.sound).toBeDefined();
    expect(store().widgetPositions).toEqual(PLACES);
  });
});

describe("tidyDashboard", () => {
  it("places the open widgets only", () => {
    const { calendar, sound } = store().widgetPositions;
    tidyDashboard();
    expect(store().widgetPositions).toEqual({ ...tidyLayout(1824, 980, ["todo", "notes"]), calendar, sound });
  });

  it.each([[2, 960, 516, false], [2, 960, 516, true], [0.5, 3840, 2064, true]])("at %dx it is tidy there, and as large as ever back at 1x", (uiSize, innerWidth, innerHeight, max) => {
    maximized.on = max;
    const at1 = tidyLayout(max ? 1920 : 1824, max ? 1032 : 980, ["todo", "notes"]);
    useAppStore.setState({ uiSize, dashboardPlace: { x: 48, y: 26, width: 1824, height: 980 } });
    Object.assign(window, { innerWidth, innerHeight });
    show();
    act(() => tidyDashboard());
    const there = tidyLayout(innerWidth, innerHeight, ["todo", "notes"]);
    expect(store().widgetPositions).toMatchObject(at1);
    expect(box("notes").style.width).toBe(`${there.notes!.width}px`);
    // Changed there, it stays as it was at 1x.
    act(() => store().setWidgetPosition("notes", { ...there.notes!, width: 481 }));
    expect(box("notes").style.width).toBe("481px");
    expect(store().widgetPositions).toMatchObject(at1);
    Object.assign(window, { innerWidth: max ? 1920 : 1824, innerHeight: max ? 1032 : 980 });
    act(() => store().setUiSize(1));
    expect(box("notes").style.width).toBe(`${at1.notes!.width}px`);
  });

  it("keeps the place of a closed widget at another Size", () => {
    useAppStore.setState({ uiSize: 2, dashboardPlace: { x: 48, y: 26, width: 1824, height: 980 } });
    Object.assign(window, { innerWidth: 912, innerHeight: 490 });
    tidyDashboard();
    const { notes } = store().zoomed.dashboard!.places;
    useAppStore.setState({ isNotesOpen: false, isCalendarOpen: true });
    tidyDashboard();
    expect(store().zoomed.dashboard!.places).toEqual({ ...tidyLayout(912, 490, ["todo", "calendar"]), notes });
  });

  it("is the same at 0.5x as at 1x while the window shrinks along", () => {
    useAppStore.setState({ uiSize: 0.5, dashboardPlace: { x: 48, y: 26, width: 1824, height: 980 } });
    tidyDashboard();
    expect(store().widgetPositions).toMatchObject(tidyLayout(1824, 980, ["todo", "notes"]));
    expect(store().zoomed.dashboard).toBeUndefined();
  });
});

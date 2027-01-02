import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore, type Task } from "../store/useAppStore";
import CalendarWidget from "./CalendarWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const day = (n: number) => [...host.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === String(n))!;
const card = () => host.querySelector("[role='dialog']");
const chosen = () => host.querySelector("[aria-pressed='true']")?.textContent;
const down = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
const click = (el: Element, detail = 1) => act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, detail })); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 15, 12));
  useAppStore.setState({ tasks: [], activeDateFilter: "" });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root.render(createElement(CalendarWidget)));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

/* The weeks share the height with the card of a day, so they move when it opens or closes. */
it("keeps its card while another day is pressed, or that day would move away under the pointer", async () => {
  await click(day(10));
  expect(card()).not.toBeNull();
  down(day(20));
  expect(card()).not.toBeNull();
  await click(day(20));
  expect(chosen()).toBe("20");
  down(host.querySelector(".drag-header")!);
  expect(card()).toBeNull();
});

it("a double click chooses the day it began on", async () => {
  await click(day(10));
  await click(day(20), 2);
  expect(chosen()).toBe("10");
});

const task = (over: Partial<Task>): Task => ({ id: "t1", text: "Water the plants", completed: false, tags: [], ...over }) as Task;

it("the card follows what happens to the tasks while it is open", async () => {
  act(() => useAppStore.setState({ tasks: [task({ deadlineDate: "2026-12-18" })] }));
  await click(day(18));
  expect(card()!.textContent).toContain("Water the plants");
  act(() => useAppStore.setState({ tasks: [task({ deadlineDate: "2026-12-18", completed: true, completionDate: "2026-12-15" })] }));
  expect(card()!.textContent).not.toContain("Water the plants");
});

it("the card names its day and the day a late task was due, as every window does", async () => {
  act(() => useAppStore.setState({ tasks: [task({ deadlineDate: "2026-12-11", completed: true, completionDate: "2026-12-15" })] }));
  await click(day(15));
  expect(card()!.querySelector("span[title]")?.textContent).toBe("Today");
  expect(card()!.querySelector("span[title]")?.getAttribute("title")).toBe("Tue 15 Dec 2026");
  expect(card()!.textContent).toContain("Water the plants · due Fri 11 Dec");
});

const press = (el: Element, key: string) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  act(() => { el.dispatchEvent(event); });
  return event;
};

it("Escape closes the card of a day, from the card or from the days, and returns to the day", async () => {
  await click(day(10));
  const close = card()!.querySelector<HTMLElement>("[aria-label='Close']")!;
  close.focus();
  expect(press(close, "Escape").defaultPrevented).toBe(true);
  expect(card()).toBeNull();
  expect(document.activeElement).toBe(day(10));
  await click(day(10));
  press(day(20), "Escape");
  expect(card()).toBeNull();
  expect(document.activeElement).toBe(day(10));
});

it("the x of the card gives the keyboard back to the day", async () => {
  await click(day(10));
  act(() => { card()!.querySelector<HTMLElement>("[aria-label='Close']")!.click(); });
  expect(document.activeElement).toBe(day(10));
});

it("a day opened by keyboard moves into its card", async () => {
  await click(day(10), 0);
  expect(card()!.contains(document.activeElement)).toBe(true);
});

it("one day is a Tab stop, and the arrows and page keys reach the others, also in another month", async () => {
  const stops = () => [...host.querySelectorAll<HTMLElement>("[data-day]")].filter((b) => b.tabIndex === 0).map((b) => b.dataset.day);
  const on = (key: string) => { press(document.activeElement!, key); return (document.activeElement as HTMLElement).dataset.day; };
  expect(stops()).toEqual(["2026-12-15"]);
  act(() => day(15).focus());
  expect(on("ArrowRight")).toBe("2026-12-16");
  expect(on("ArrowDown")).toBe("2026-12-23");
  expect(on("ArrowLeft")).toBe("2026-12-22");
  expect(on("ArrowUp")).toBe("2026-12-15");
  expect(stops()).toEqual(["2026-12-15"]);
  on("ArrowDown"); on("ArrowDown");
  expect(on("ArrowDown")).toBe("2027-01-05");
  expect(stops()).toEqual(["2027-01-05"]);
  expect(on("PageUp")).toBe("2026-12-05");
  expect(stops()).toEqual(["2026-12-05"]);
  expect(press(document.activeElement!, "a").defaultPrevented).toBe(false);
});

const button = (text: string) => [...host.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === text);
const header = () => host.querySelector<HTMLSelectElement>("[aria-label='Month']")!.value;

it("offers Today only while another month is open, and goes back to it", async () => {
  expect(button("Today")).toBeUndefined();
  await click(host.querySelector("[aria-label='Next month']")!);
  expect(header()).toBe("0");
  await click(button("Today")!);
  expect(header()).toBe("11");
  expect(button("Today")).toBeUndefined();
  expect(document.activeElement).toBe(day(15));
});

it("a task in the card opens in To-Do", async () => {
  const openTask = vi.fn();
  act(() => useAppStore.setState({ tasks: [task({ deadlineDate: "2026-12-18" })], openTask }));
  await click(day(18), 0);
  const row = button("Water the plants")!;
  expect(document.activeElement).toBe(row);
  await click(row);
  expect(openTask).toHaveBeenLastCalledWith("t1", false);
  await click(row, 0);
  expect(openTask).toHaveBeenLastCalledWith("t1", true);
});

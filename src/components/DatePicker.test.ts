import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import DatePicker from "./DatePicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const picked = vi.fn<(date: string) => void>();
const show = (value: string, minDate?: string) => act(() => root.render(createElement(DatePicker, { value, minDate, onChange: picked })));
const field = () => host.querySelector("button")!;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 15, 12));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  picked.mockReset();
  vi.useRealTimers();
});

it("the field names the day as every window does, with the full date in its tooltip", () => {
  show("2026-12-18");
  expect(field().textContent).toBe("Fri 18 Dec");
  expect(field().title).toBe("Fri 18 Dec 2026");
  show("2026-12-16");
  expect(field().textContent).toBe("Tomorrow");
});

const panel = () => document.querySelector<HTMLElement>("[data-popup]");
const focused = () => document.activeElement as HTMLElement;
const press = (key: string, shiftKey = false) => {
  const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  act(() => { focused().dispatchEvent(event); });
  return event;
};
const open = () => act(() => { field().focus(); field().click(); });

it("opens with the keyboard on the chosen day, else on today", () => {
  show("2026-11-20");
  open();
  expect(focused().getAttribute("aria-label")).toBe("Fri 20 Nov 2026");
  press("Escape");
  show("");
  open();
  expect(focused().getAttribute("aria-label")).toBe("Tue 15 Dec 2026");
  expect(focused().getAttribute("aria-current")).toBe("date");
});

it("arrows go by day and week, PageUp and PageDown by month, into other months too", () => {
  show("2026-12-31");
  open();
  const on = (key: string) => { press(key); return focused().getAttribute("aria-label"); };
  expect(on("ArrowRight")).toBe("Fri 1 Jan 2027");
  expect(on("ArrowLeft")).toBe("Thu 31 Dec 2026");
  expect(on("ArrowUp")).toBe("Thu 24 Dec 2026");
  expect(on("ArrowDown")).toBe("Thu 31 Dec 2026");
  expect(on("PageDown")).toBe("Sun 31 Jan 2027");
  expect(on("PageDown")).toBe("Sun 28 Feb 2027");
  expect(on("PageUp")).toBe("Thu 28 Jan 2027");
});

it("only one day of the month is a Tab stop, also after another month is chosen", () => {
  show("2026-12-18");
  open();
  const stops = () => [...panel()!.querySelectorAll<HTMLElement>("[data-day]")].filter((b) => b.tabIndex === 0).map((b) => b.dataset.day);
  expect(stops()).toEqual(["2026-12-18"]);
  act(() => { panel()!.querySelector<HTMLElement>("[aria-label='Next month']")!.click(); });
  expect(stops()).toEqual(["2027-01-01"]);
});

it("keeps the keyboard off days that have passed", () => {
  show("", "2026-12-15");
  open();
  press("ArrowLeft");
  press("PageUp");
  expect(focused().getAttribute("aria-label")).toBe("Tue 15 Dec 2026");
});

it("Escape closes only the picker and returns to its field", () => {
  const outside = vi.fn();
  document.addEventListener("keydown", outside);
  show("2026-12-18");
  open();
  const event = press("Escape");
  document.removeEventListener("keydown", outside);
  expect(panel()).toBeNull();
  expect(focused()).toBe(field());
  expect(event.defaultPrevented).toBe(true);
  expect(outside).not.toHaveBeenCalled();
});

it("Tab past either end closes it", () => {
  show("2026-12-18");
  open();
  expect(press("Tab").defaultPrevented).toBe(false);
  expect(panel()).not.toBeNull();
  const all = [...panel()!.querySelectorAll<HTMLElement>("button:not([tabindex='-1']):not(:disabled), select")];
  act(() => all[all.length - 1].focus());
  press("Tab");
  expect(panel()).toBeNull();
  expect(focused()).toBe(field());
  open();
  act(() => panel()!.querySelector<HTMLElement>("[aria-label='Previous month']")!.focus());
  expect(press("Tab", true).defaultPrevented).toBe(true);
  expect(panel()).toBeNull();
  expect(focused()).toBe(field());
});

it("a chosen day gives the keyboard back to the field", () => {
  show("");
  open();
  act(() => focused().click());
  expect(picked).toHaveBeenCalledWith("2026-12-15");
  expect(focused()).toBe(field());
});

const under = (text: string) => [...panel()!.querySelectorAll("button")].find((b) => b.textContent === text)!;

it("Today and Tomorrow are one press under the days", () => {
  show("2027-03-04");
  open();
  act(() => under("Today").click());
  expect(picked).toHaveBeenLastCalledWith("2026-12-15");
  expect(focused()).toBe(field());
  open();
  act(() => under("Tomorrow").click());
  expect(picked).toHaveBeenLastCalledWith("2026-12-16");
  expect(panel()).toBeNull();
});

it("a day that has passed for this field is not offered by its word", () => {
  show("", "2026-12-16");
  open();
  expect(under("Today").disabled).toBe(true);
  expect(under("Tomorrow").disabled).toBe(false);
});

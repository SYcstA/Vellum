import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../store/useAppStore";
import CalendarWidget from "./CalendarWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("../store/db", async (load) => ({ ...(await load<object>()), fetchTaskTitlesByDate: async () => [] }));

let host: HTMLDivElement;
let root: Root;
const day = (n: number) => [...host.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === String(n))!;
const card = () => host.querySelector("[role='dialog']");
const chosen = () => host.querySelector("[aria-pressed='true']")?.textContent;
const down = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
const click = (el: Element, detail = 1) => act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, detail })); });

beforeEach(() => {
  useAppStore.setState({ tasks: [], activeDateFilter: "" });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root.render(createElement(CalendarWidget)));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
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

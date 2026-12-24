import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useAppStore } from "../store/useAppStore";
import ToDoWidget from "./ToDoWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const q = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === text || b.title === text)!;
const click = (text: string) => act(() => button(text).click());
const press = (el: Element, key: string, shiftKey = false) => {
  const e = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  act(() => { el.dispatchEvent(e); });
  return e;
};
const task = (text: string) => ({ id: "t1", text, tags: ["Work"], completed: false });

beforeEach(() => {
  useAppStore.setState({ tasks: [task("Old task")], tags: ["Work"], isToDoOpen: true });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root.render(createElement(ToDoWidget)));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it("closes a dialog about a task whose ID went to another one", () => {
  click("Delete task");
  expect(document.body.textContent).toContain('delete: "Old task"');
  act(() => useAppStore.setState((s) => ({ tasks: [task("Imported task")], dataEpoch: s.dataEpoch + 1 })));
  expect(document.body.textContent).toContain("Imported task");
  expect(document.body.textContent).not.toContain("Old task");
});

describe("category list", () => {
  const search = () => q<HTMLInputElement>("[title='Search or create category']");
  const trigger = () => button("Filter by category");
  beforeEach(() => { click("Filter by category"); act(() => search().focus()); });

  it.each([["Escape", false], ["Tab", true]] as const)("%s closes it and goes back to its button", (key, shift) => {
    expect(press(search(), key, shift).defaultPrevented).toBe(true);
    expect(search()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("Tab on its last button goes on from its own button", () => {
    const last = button("Delete category");
    expect(press(search(), "Tab").defaultPrevented).toBe(false);
    expect(search()).not.toBeNull();
    act(() => last.focus());
    // Left to the browser, which moves on from the button.
    expect(press(last, "Tab").defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(trigger());
    expect(search()).toBeNull();
  });

  it("Escape while renaming only stops renaming", () => {
    click("Rename category");
    press(q("[placeholder='Rename category']"), "Escape");
    expect(q("[placeholder='Rename category']")).toBeNull();
    expect(search()).not.toBeNull();
  });
});

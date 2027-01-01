import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pill = vi.hoisted(() => ({ enterMini: vi.fn(async () => true) }));
vi.mock("../utils/miniWindow", async (original) => ({ ...(await original<object>()), ...pill }));
vi.mock("../store/db", async (original) => ({ ...(await original<object>()), logAction: async () => {}, getLogs: async () => [] }));

import { useAppStore } from "../store/useAppStore";
import { useFocusStore } from "../store/useFocusStore";
import ToDoWidget from "./ToDoWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const focus = () => useFocusStore.getState();
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const name = (e: Element) => (e.getAttribute("aria-label") || e.textContent || (e as HTMLInputElement).labels?.[0]?.textContent || "").trim();
const find = (label: string) => [...document.querySelectorAll<HTMLElement>("button, input")].find((e) => name(e) === label)!;
const press = (label: string) => act(async () => { find(label).focus(); find(label).click(); });
const type = (value: string) => act(async () => {
  const field = dialog()!.querySelector<HTMLInputElement>("input[type=text]")!;
  field.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const key = (k: string) => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); });

beforeEach(() => {
  pill.enterMini.mockClear();
  focus().reset();
  useFocusStore.setState({ focusMin: 25, breakMin: 5, autoMini: true, askFirst: true });
  const task = (id: string, text: string) => ({ id, text, tags: [], completed: false });
  useAppStore.setState({ tasks: [task("t1", "Essay"), task("t2", "Laundry")], notes: [], noteTaskLinks: [], isToDoOpen: true, isFocusOpen: false, taskDraft: null, displayMode: "dashboard" });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root.render(createElement(ToDoWidget)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("Focus on this task", () => {
  it("asks first, and starts with what was chosen there", async () => {
    await press("Focus on Essay");
    expect([focus().timer.phase, useAppStore.getState().isFocusOpen, pill.enterMini.mock.calls.length]).toEqual(["idle", false, 0]);
    expect(dialog()!.textContent).toContain("Focus on this taskEssay");
    expect(find("Ask every time")).toMatchObject({ checked: true });
    await type("40");
    await press("Shrink on Start");
    await press("Start focus");
    expect(dialog()).toBeNull();
    expect(focus()).toMatchObject({ focusMin: 40, breakMin: 5, autoMini: false, askFirst: true, timer: { phase: "focus", durationMs: 40 * 60_000, task: { id: "t1", title: "Essay" } } });
    expect([useAppStore.getState().isFocusOpen, pill.enterMini.mock.calls.length]).toEqual([true, 0]);
  });

  it.each(["Cancel", "Escape"])("%s changes nothing and goes back to the button", async (way) => {
    await press("Focus on Essay");
    await type("40");
    await press("Shrink on Start");
    await press("Ask every time");
    await (way === "Escape" ? key("Escape") : press("Cancel"));
    expect([dialog(), name(document.activeElement!)]).toEqual([null, "Focus on Essay"]);
    expect(focus()).toMatchObject({ focusMin: 25, autoMini: true, askFirst: true, timer: { phase: "idle" } });
    expect(useAppStore.getState().isFocusOpen).toBe(false);
  });

  it("Enter in the minutes goes on to Start focus and starts nothing", async () => {
    await press("Focus on Essay");
    await type("40");
    await key("Enter");
    expect([focus().timer.phase, name(document.activeElement!)]).toEqual(["idle", "Start focus"]);
  });

  it("To-Do gets the keyboard back before Focus opens, so that Focus ends on top", async () => {
    await press("Focus on Essay");
    const open: boolean[] = [];
    find("Focus on Essay").addEventListener("focus", () => open.push(useAppStore.getState().isFocusOpen));
    await press("Start focus");
    expect([open, useAppStore.getState().isFocusOpen]).toEqual([[false], true]);
  });

  it("without Ask every time the next press starts at once", async () => {
    await press("Focus on Essay");
    await press("Ask every time");
    await press("Start focus");
    act(() => focus().stop());
    pill.enterMini.mockClear();
    await press("Focus on Laundry");
    expect(dialog()).toBeNull();
    expect(focus().timer).toMatchObject({ phase: "focus", task: { id: "t2" } });
    expect(pill.enterMini).toHaveBeenCalledTimes(1);
  });

  it("a running session is named and only replaced by Start focus, also when it does not ask", async () => {
    act(() => { focus().begin({ id: "t1", title: "Essay" }); useFocusStore.setState({ askFirst: false }); });
    await press("Focus on Laundry");
    expect(dialog()!.textContent).toContain("“Essay” is still running and will be stopped.");
    await press("Cancel");
    expect(focus().timer.task!.id).toBe("t1");
    await press("Focus on Laundry");
    await press("Start focus");
    expect(focus().timer).toMatchObject({ phase: "focus", running: true, remainingMs: 25 * 60_000, task: { id: "t2" } });
  });
});

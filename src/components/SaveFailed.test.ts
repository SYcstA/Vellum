import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-sql", async () => (await import("../store/testSqlite")).pluginSql);
vi.mock("@tauri-apps/api/core", async () => (await import("../store/testSqlite")).tauriCore);

import { initSchema } from "../store/db";
import { all, failWhen, freshSqlite } from "../store/testSqlite";
import { useAppStore } from "../store/useAppStore";
import NotesWidget from "./NotesWidget";
import ToDoWidget from "./ToDoWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }); // not in jsdom
Element.prototype.scrollIntoView ??= () => {}; // nor this
let host: HTMLDivElement;
let root: Root;
const s = () => useAppStore.getState();
const show = (widget: ComponentType) => act(async () => root.render(createElement(widget)));
const field = (placeholder: string, of: ParentNode = document) => of.querySelector<HTMLInputElement>(`[placeholder^="${placeholder}"]`)!;
const press = (name: string) => act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === name || b.title === name)!.click());
const type = (el: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
const message = (of: ParentNode = host) => of.querySelector("[role=alert]")?.textContent;
const names = () => all("SELECT Title FROM Tasks").map((t) => t.Title);

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  freshSqlite();
  await initSchema();
  await s().resetAllData();
  await s().addTask("Report", ["Work"]);
  useAppStore.setState({ taskDraft: null });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  failWhen(null);
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

it("a new task that is not saved stays in the form, and is told until it is", async () => {
  await show(ToDoWidget);
  await press("New");
  type(field("Task title"), "Buy milk");
  type(field("Tags"), "Home");
  failWhen(/INSERT/);
  await press("+ Add Task");
  expect(message()).toBe("Could not save.");
  expect([field("Task title").value, field("Tags").value, names()]).toEqual(["Buy milk", "Home", ["Report"]]);
  failWhen(null);
  await press("+ Add Task");
  expect([message(), field("Task title"), names()]).toEqual([undefined, null, ["Report", "Buy milk"]]);
});

it("an edit that is not saved stays in its dialog, which tells it", async () => {
  await show(ToDoWidget);
  await press("Edit task details");
  const dialog = () => document.querySelector<HTMLElement>("[role=dialog]")!;
  type(field("Task title", dialog()), "Better report");
  expect(message(dialog())).toBeUndefined();
  failWhen(/UPDATE/);
  await press("Save");
  expect([message(dialog()), field("Task title", dialog()).value]).toEqual(["Could not save.", "Better report"]);
  failWhen(null);
  await press("Save");
  expect([dialog(), message(), names()]).toEqual([null, undefined, ["Better report"]]);
});

it("an old failure does not greet who opens the edit dialog", async () => {
  await show(ToDoWidget);
  failWhen(/UPDATE/);
  await act(async () => { await s().editTaskTitle(1, "x"); });
  await press("Edit task details");
  expect(message(document.querySelector("[role=dialog]")!)).toBeUndefined();
});

it("a name typed in the list stays there if it is not saved", async () => {
  await show(ToDoWidget);
  await act(async () => { host.querySelector(".task-title")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); });
  type(field("Edit task"), "Better report");
  failWhen(/UPDATE/);
  await act(async () => field("Edit task").blur());
  expect([message(), field("Edit task").value]).toEqual(["Could not save.", "Better report"]);
  failWhen(null);
  await act(async () => field("Edit task").focus());
  await act(async () => field("Edit task").blur());
  expect([message(), field("Edit task"), names()]).toEqual([undefined, null, ["Better report"]]);
});

it("is told in Notes for Notes, and not in To-Do", async () => {
  failWhen(/INSERT/);
  await s().addNote("New", "x");
  await show(NotesWidget);
  expect(message()).toBe("Could not save.");
  await show(ToDoWidget);
  expect(message()).toBeUndefined();
});

it("a link made in To-Do that is not saved is told in To-Do", async () => {
  await s().addNote("Ideas", "x");
  await show(ToDoWidget);
  await press("Link notes");
  failWhen(/INSERT/);
  await act(async () => document.querySelector<HTMLInputElement>("[role=dialog] input[type=checkbox]")!.click());
  expect(message()).toBe("Could not save.");
});

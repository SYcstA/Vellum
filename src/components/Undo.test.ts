import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-sql", async () => (await import("../store/testSqlite")).pluginSql);
vi.mock("@tauri-apps/api/core", async () => (await import("../store/testSqlite")).tauriCore);

import { initSchema } from "../store/db";
import { all, freshSqlite } from "../store/testSqlite";
import { useAppStore } from "../store/useAppStore";
import NotesWidget from "./NotesWidget";
import ToDoWidget from "./ToDoWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }); // not in jsdom
let host: HTMLDivElement;
let root: Root;
const s = () => useAppStore.getState();
const show = (widget: ComponentType) => act(async () => root.render(createElement(widget)));
const press = (name: string) => act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === name || b.title === name || b.getAttribute("aria-label") === name)!.click());
const message = () => host.querySelector("[role=status]")?.textContent;

beforeEach(async () => {
  freshSqlite();
  await initSchema();
  await s().resetAllData();
  await s().addTask("Report", ["Work"]);
  await s().addTask("Call", ["Work"]);
  await s().addNote("Ideas", "x");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it.each([["Task", ToDoWidget, "Report", "Tasks"], ["Note", NotesWidget, "Ideas", "Notes"]])("%s: deleted, and then Undo in its own window", async (what, widget, name, table) => {
  await show(widget);
  await press(`Delete ${name}`);
  if (what === "Task") await press("Delete");
  expect(document.querySelector("[role=dialog]")).toBeNull();
  expect(message()).toBe(`${what} deleted`);
  await show(what === "Task" ? NotesWidget : ToDoWidget);
  expect(message()).toBeUndefined();
  await show(widget); // closed and opened again
  await press("Undo");
  expect(message()).toBeUndefined();
  expect(all(`SELECT Title FROM ${table}`).map((r) => r.Title)).toContain(name);
});

it("counts what comes back together", async () => {
  await show(ToDoWidget);
  await s().deleteTaskById("t1");
  await act(() => s().deleteTaskById("t2"));
  expect(message()).toBe("2 tasks deleted");
});

it("says that a tag was deleted, and how many tasks went with it", async () => {
  await show(ToDoWidget);
  await act(() => s().addTask("Both", ["Work", "Home"]));
  await act(() => s().deleteCategoryAction("Home"));
  expect(message()).toBe("Tag deleted");
  await press("Undo");
  await act(() => s().deleteCategoryAction("Work"));
  expect(message()).toBe("Tag and 2 tasks deleted");
});

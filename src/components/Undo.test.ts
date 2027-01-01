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

const key = async (on: Element, k: string, more = {}) => {
  const e = new KeyboardEvent("keydown", { key: k, ctrlKey: true, bubbles: true, cancelable: true, ...more });
  await act(async () => { on.dispatchEvent(e); await new Promise((r) => setTimeout(r, 20)); });
  return e.defaultPrevented;
};
const rowOf = (name: string) => [...host.querySelectorAll<HTMLElement>("[data-note] [role=button]")].find((e) => e.textContent === name);

it("Ctrl+Z in the window brings the note back, but not from a text field or the editor, nor in another window", async () => {
  await s().addNote("Plans", "y");
  await s().addNote("More", "z");
  await show(NotesWidget);
  await press("Delete Ideas");
  await act(() => new Promise((r) => setTimeout(r)));
  expect(document.activeElement).toBe(rowOf("Plans"));
  const search = host.querySelector("input[placeholder^='Search notes']")!;
  const editor = rowOf("Plans")!.parentElement!.appendChild(document.createElement("div"));
  editor.className = "tox";
  expect([await key(search, "z"), await key(editor, "z"), await key(document.body, "z"), await key(rowOf("Plans")!, "z", { shiftKey: true })]).toEqual([false, false, false, false]);
  editor.remove();
  expect(message()).toBe("Note deleted");
  expect(await key(rowOf("Plans")!, "z")).toBe(true);
  expect([message(), !!rowOf("Ideas"), document.activeElement === rowOf("Plans")]).toEqual([undefined, true, true]);
  expect(await key(rowOf("Plans")!, "z")).toBe(false);
});

it("Undo gives the keyboard to the row that came back", async () => {
  await show(NotesWidget);
  await press("Delete Ideas");
  act(() => [...document.querySelectorAll("button")].find((b) => b.textContent === "Undo")!.focus());
  await press("Undo");
  await act(() => new Promise((r) => setTimeout(r, 20)));
  expect(document.activeElement).toBe(rowOf("Ideas"));
});

it("the time waits while Undo has the keyboard or its line the pointer", async () => {
  const holdUndo = vi.fn(), real = s().holdUndo;
  useAppStore.setState({ holdUndo });
  await show(NotesWidget);
  await press("Delete Ideas");
  const undo = [...document.querySelectorAll("button")].find((b) => b.textContent === "Undo")!;
  act(() => undo.focus());
  expect(holdUndo.mock.calls).toEqual([["notes", true]]);
  act(() => { undo.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
  act(() => undo.blur());
  expect(holdUndo).toHaveBeenCalledTimes(1);
  act(() => { undo.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })); });
  expect(holdUndo.mock.calls).toEqual([["notes", true], ["notes", false]]);
  act(() => undo.focus());
  await act(async () => root.render(null));
  expect(holdUndo.mock.lastCall).toEqual(["notes", false]);
  useAppStore.setState({ holdUndo: real });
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

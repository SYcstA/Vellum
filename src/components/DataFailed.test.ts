import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-sql", async () => (await import("../store/testSqlite")).pluginSql);
vi.mock("@tauri-apps/api/core", async () => (await import("../store/testSqlite")).tauriCore);

import { initSchema } from "../store/db";
import { exec, failWhen, freshSqlite } from "../store/testSqlite";
import { useAppStore } from "../store/useAppStore";
import CalendarWidget from "./CalendarWidget";
import LogWidget from "./LogWidget";
import NotesWidget from "./NotesWidget";
import ToDoWidget from "./ToDoWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const show = (widget: ComponentType) => act(async () => root.render(createElement(widget)));
beforeEach(async () => {
  freshSqlite();
  await initSchema();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const WINDOWS: [string, ComponentType, string][] = [["To-Do", ToDoWidget, "No tasks yet."], ["Notes", NotesWidget, "No notes."], ["Calendar", CalendarWidget, "Completed"], ["Activity Log", LogWidget, "No activity yet."]];

it.each(WINDOWS)("%s says that the data could not be opened instead of looking empty, and tries again", async (_name, widget, empty) => {
  const openData = vi.fn(async () => { useAppStore.setState({ loaded: true, loadFailed: false }); });
  useAppStore.setState({ loaded: false, loadFailed: true, openData, tasks: [], notes: [], logs: [] });
  await show(widget);
  expect(host.querySelector("[role=alert]")!.textContent).toBe("Your data could not be opened. Nothing was deleted.");
  expect(host.textContent).not.toContain(empty);
  await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Try again")!.click());
  expect(openData).toHaveBeenCalledOnce();
  expect(host.querySelector("[role=alert]")).toBeNull();
  expect(host.textContent).toContain(empty);
});

it.each(WINDOWS.slice(0, 2))("%s is not called empty while the data is still being opened", async (_name, widget, empty) => {
  useAppStore.setState({ loaded: false, loadFailed: false, tasks: [], notes: [] });
  await show(widget);
  expect(host.textContent).not.toContain(empty);
  expect(host.querySelector("[role=alert]")).toBeNull();
});

it("says why, as a database that is full or in use can be helped", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  useAppStore.setState({ ...useAppStore.getInitialState(), loaded: false, loadFailed: false });
  exec("ALTER TABLE Notes DROP COLUMN Archived");
  failWhen(/ALTER TABLE Notes/);
  await useAppStore.getState().openData();
  await show(ToDoWidget);
  expect(host.querySelector("[role=alert]")!.textContent).toBe("Your data could not be opened. Nothing was deleted.");
  expect(host.textContent).toContain("Reason: disk full");
  failWhen(null);
  await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Try again")!.click());
  expect(useAppStore.getState()).toMatchObject({ loaded: true, loadFailed: false, loadError: null });
  error.mockRestore();
});

it("tells when the data is from a newer Vellum, where trying again does not help", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  useAppStore.setState({ ...useAppStore.getInitialState(), loaded: false, loadFailed: false });
  exec("PRAGMA user_version = 2");
  await useAppStore.getState().openData();
  await show(ToDoWidget);
  expect(host.querySelector("[role=alert]")!.textContent).toBe("This data is from a newer Vellum. Install the newest version to open it. Nothing was changed.");
  expect([...host.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("Try again");
  error.mockRestore();
});

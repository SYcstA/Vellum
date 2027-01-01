import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-sql", async () => (await import("../store/testSqlite")).pluginSql);
vi.mock("@tauri-apps/api/core", async () => (await import("../store/testSqlite")).tauriCore);

import { initSchema } from "../store/db";
import { exec, failWhen, freshSqlite } from "../store/testSqlite";
import { useAppStore } from "../store/useAppStore";
import FocusWidget from "./FocusWidget";
import LogWidget from "./LogWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const s = () => useAppStore.getState();
let host: HTMLDivElement;
let root: Root;
const show = (widget: () => React.JSX.Element) => act(async () => root.render(createElement(widget)));
const rows = () => [...host.querySelectorAll("li")];
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === name);
beforeEach(async () => {
  freshSqlite();
  await initSchema();
  useAppStore.setState({ ...useAppStore.getInitialState(), isLogOpen: true });
  await s().loadData();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { failWhen(null); act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

it("a new entry leaves the rows of that day in place, so a list scrolled down does not jump", async () => {
  const entry = (id: number) => ({ id, actionType: "NOTE_EDITED", detail: `Edited ${id}`, timestamp: `2026-12-17 09:0${id}:00` });
  useAppStore.setState({ logs: [entry(2), entry(1)], refreshLogs: async () => {} });
  await show(LogWidget);
  const row = () => rows().find((li) => li.textContent!.includes("Edited 1"));
  const before = row();
  act(() => useAppStore.setState({ logs: [entry(3), entry(2), entry(1)] }));
  expect(rows()).toHaveLength(3);
  expect(row()).toBe(before);
  // Also when the oldest one is no longer read.
  const second = rows()[1];
  act(() => useAppStore.setState({ logs: [entry(4), entry(3), entry(2)] }));
  expect(rows()[2]).toBe(second);
});

it("shows the newest 300 lines, and 300 more on request", async () => {
  exec("WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < 500) INSERT INTO Logs (Action_Type, Detail) SELECT 'TASK_EDITED', 'Line ' || i FROM c");
  await show(LogWidget);
  expect(rows()).toHaveLength(300);
  await act(async () => button("Show older")!.click());
  expect(rows()).toHaveLength(500);
  expect(button("Show older")).toBeUndefined();
});

it("is read once when a note is saved", async () => {
  const id = await s().addNote("Ideas", "a");
  const read = vi.fn(s().refreshLogs);
  useAppStore.setState({ refreshLogs: read });
  await show(LogWidget);
  read.mockClear();
  await act(() => s().saveNoteContent(Number(String(id).slice(1)), "abc"));
  expect(rows()[0].textContent).toContain('Edited note: "Ideas"');
  expect(read).toHaveBeenCalledTimes(1);
});

it("shows at once what was added, and a log that cannot be read is not called empty", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await show(LogWidget);
  expect(host.textContent).toContain("No activity yet.");
  await act(async () => { await s().addTask("New", ["Work"]); });
  expect(rows()[0].textContent).toContain('Created task: "New"');
  act(() => root.unmount());
  useAppStore.setState({ logs: [] });
  failWhen(/FROM Logs/);
  root = createRoot(host);
  await show(LogWidget);
  expect(host.textContent).not.toContain("No activity yet.");
  expect(host.textContent).toContain("The log could not be read.");
});

it("Focus counts today's sessions without the log being read", async () => {
  useAppStore.setState({ isLogOpen: false });
  exec("INSERT INTO Logs (Action_Type, Detail) VALUES ('FOCUS_COMPLETED', 'Focused 25 min'), ('FOCUS_COMPLETED', 'Focused 50 min')");
  await show(FocusWidget);
  expect(host.textContent).toContain("Today: 2 sessions, 1h 15m");
  expect(s().logs).toEqual([]);
});

it("names the days as every other window does, with the full date as a tooltip", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T10:00:00") });
  useAppStore.setState({
    refreshLogs: async () => {},
    logs: ["2026-12-24", "2026-12-23", "2026-12-15", "2025-12-15"].map((day, i) => ({ id: 9 - i, actionType: "TASK_EDITED", detail: "x", timestamp: `${day} 09:00:00` })),
  });
  await show(LogWidget);
  const days = [...host.querySelectorAll("h3")];
  expect(days.map((h) => h.textContent)).toEqual(["Today", "Yesterday", "Tue 15 Dec", "Mon 15 Dec 2025"]);
  expect(days[0].title).toBe("Thu 24 Dec 2026");
  vi.useRealTimers();
});

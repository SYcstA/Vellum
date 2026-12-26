import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { all, exec, failWhen, freshSqlite, tauriCore } from "../store/testSqlite";
import { initSchema } from "../store/db";
import { useAppStore } from "../store/useAppStore";
import { useDeadlineReminders } from "./useDeadlineReminders";

const tauri = vi.hoisted(() => ({ off: false, hidden: false, calls: [] as string[], tasks: [] as unknown[] }));
const toasts = vi.hoisted(() => [] as string[]);
vi.mock("@tauri-apps/plugin-sql", async () => (await import("../store/testSqlite")).pluginSql);
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: unknown) => {
    tauri.calls.push(cmd);
    if (cmd === "set_reminder_task") tauri.tasks.push(args);
    return cmd === "notifications_off" ? tauri.off : cmd === "launched_for_reminder" ? tauri.hidden : tauriCore.invoke(cmd, args);
  },
  convertFileSrc: (path: string) => path,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/plugin-notification", () => ({
  isPermissionGranted: async () => true, requestPermission: async () => "granted", sendNotification: ({ body }: { body: string }) => { toasts.push(body); },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const s = () => useAppStore.getState();
let root: Root;
/** Vellum starts, with what is in the database. */
const start = async () => {
  useAppStore.setState({ loaded: false, tasks: [] });
  await s().openData();
  root = createRoot(document.createElement("div"));
  const Main = () => { useDeadlineReminders(); return null; };
  await act(async () => root.render(createElement(Main)));
  await wait(0);
};
const quit = () => act(() => root.unmount());
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const at = (time: string) => vi.setSystemTime(new Date(`${time}:00`));
const MINUTE = 60_000;

beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  toasts.length = 0;
  Object.assign(tauri, { off: false, hidden: false, calls: [], tasks: [] });
  at("2026-12-24T08:58");
  freshSqlite();
  await initSchema();
  await s().resetAllData();
  useAppStore.setState({ remindersEnabled: false, reminderWhenClosed: false, reminderTime: "09:00", reminderLeadDays: 0 });
  await s().addTask("Call the bank", ["Home"], undefined, "2026-12-24");
});
afterEach(() => { failWhen(null); quit(); vi.useRealTimers(); });

it("a task's own reminder comes on its day at the reminder time with the daily summary off, and once", async () => {
  await s().addTask("Due today", ["Home"], "2026-12-24");
  await s().addTask("Another day", ["Home"], undefined, "2026-12-25");
  await start();
  expect(toasts).toEqual([]);
  await wait(3 * MINUTE);
  expect(toasts).toEqual(["Reminder: Call the bank"]);
  await wait(60 * MINUTE);
  quit();
  await start();
  expect(toasts).toHaveLength(1);
});

it("a day that passed is caught up at the next start, whatever the time is, and once", async () => {
  at("2026-12-26T07:00");
  await start();
  expect(toasts).toEqual(["Reminder: Call the bank (was for 2026-12-24)"]);
  await wait(48 * 60 * MINUTE);
  quit();
  await start();
  expect(toasts).toHaveLength(1);
});

it("another day brings one more, on that day, and not the old one again", async () => {
  at("2026-12-24T09:00");
  await start();
  await s().editTaskFully(1, "Call the bank", ["Home"], undefined, "2026-12-26");
  await wait(10 * MINUTE);
  expect(toasts).toHaveLength(1);
  at("2026-12-26T09:00");
  await wait(MINUTE);
  expect(toasts).toEqual(["Reminder: Call the bank", "Reminder: Call the bank"]);
  await s().editTaskFully(1, "Call the bank now", ["Home"], undefined, "2026-12-26");
  await wait(10 * MINUTE);
  quit();
  await start();
  expect(toasts).toHaveLength(2);
});

it("not for a finished task, and not before the time", async () => {
  await s().toggleTask(1, false);
  await s().addTask("Later", ["Home"], undefined, "2026-12-24");
  s().setReminderTime("15:00");
  await start();
  await wait(5 * 60 * MINUTE);
  expect(toasts).toEqual([]);
  await wait(2 * 60 * MINUTE);
  expect(toasts).toEqual(["Reminder: Later"]);
});

it("many at once are all named", async () => {
  for (const name of ["b", "c", "d"]) await s().addTask(name, ["Home"], undefined, "2026-12-24");
  at("2026-12-24T10:00");
  await start();
  expect(toasts).toEqual(["Reminder: Call the bank, b, c", "Reminder: d"]);
});

it("the daily summary stands for the reminders it names; what it has no room for comes by itself", async () => {
  useAppStore.setState({ remindersEnabled: true });
  at("2026-12-24T09:00");
  await start();
  expect(toasts).toEqual(["1 reminder: Call the bank"]);
  for (const name of ["x", "y", "z"]) await s().addTask(name, ["Home"], "2026-12-20");
  await s().addTask("Pay rent", ["Home"], undefined, "2026-12-25");
  at("2026-12-25T09:00");
  await wait(MINUTE);
  expect(toasts.slice(1)).toEqual(["3 overdue, 1 reminder: x, y, z +1 more", "Reminder: Pay rent"]);
  await wait(60 * MINUTE);
  expect(toasts).toHaveLength(3);
});

it("while Windows shows no notifications a reminder waits", async () => {
  tauri.off = true;
  at("2026-12-24T09:00");
  await start();
  expect(toasts).toEqual([]);
  tauri.off = false;
  await wait(MINUTE);
  expect(toasts).toEqual(["Reminder: Call the bank"]);
});

it("does not come every minute when it cannot be stored that it came", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  at("2026-12-24T09:00");
  failWhen(/SET Reminded_Date = \?2/);
  await start();
  await wait(5 * MINUTE);
  expect(toasts).toHaveLength(1);
  vi.restoreAllMocks();
});

it("comes before Vellum quits again, when the Windows task started it", async () => {
  tauri.hidden = true;
  at("2026-12-24T09:00");
  await start();
  expect(toasts).toEqual(["Reminder: Call the bank"]);
  await wait(5000);
  expect(tauri.calls).toContain("reminder_exit");
});

it("the next one of a repeating task does not come for a day that was over when it was added", async () => {
  await s().addTask("Water the plants", ["Home"], "2026-12-24", "2026-12-23", "daily");
  exec("UPDATE Tasks SET Reminded_Date = Reminder_Date");
  at("2026-12-24T10:00");
  await start();
  await s().toggleTask(2, false); // the next one is due on the 25th, its reminder was for this morning
  await wait(5 * MINUTE);
  expect([toasts, all("SELECT Reminder_Date FROM Tasks WHERE ID = 3")]).toEqual([[], [{ Reminder_Date: "2026-12-24" }]]);
  at("2026-12-25T08:00");
  await wait(701);
  await s().toggleTask(3, false); // due on the 26th, its reminder is still ahead
  at("2026-12-25T09:00");
  await wait(MINUTE);
  expect(toasts).toEqual(["Reminder: Water the plants"]);
});

it("the Windows task for a closed Vellum is there without the daily summary, and moves with the time", async () => {
  useAppStore.setState({ reminderWhenClosed: true });
  await start();
  await act(async () => useAppStore.setState({ reminderTime: "10:30" }));
  await act(async () => useAppStore.setState({ remindersEnabled: true }));
  await act(async () => useAppStore.setState({ remindersEnabled: false }));
  expect(tauri.tasks).toEqual([{ enabled: true, time: "09:00" }, { enabled: true, time: "10:30" }]);
});

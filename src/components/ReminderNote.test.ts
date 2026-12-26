import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { localDateStr, addDays } from "../utils/date";
import { useAppStore } from "../store/useAppStore";
import ToDoWidget from "./ToDoWidget";

const tauri = vi.hoisted(() => ({ off: false }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string) => cmd === "notifications_off" && tauri.off }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const press = (name: string) => act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === name || b.title === name)!.click());
const note = () => document.querySelector("[data-reminder-note]")?.textContent ?? null;
const RUNNING = "Comes at 09:00 while Vellum is running (the tray counts), or when it starts next.";
const tomorrow = addDays(localDateStr(), 1);

beforeEach(async () => {
  tauri.off = false;
  useAppStore.setState({
    tasks: [{ id: "t1", text: "Old task", tags: ["Work"], completed: false, reminderDate: tomorrow }], tags: ["Work"], isToDoOpen: true,
    taskDraft: null, remindersEnabled: false, reminderWhenClosed: false, reminderTime: "09:00",
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(createElement(ToDoWidget)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it("the new task form says when a reminder comes, once a day is picked", async () => {
  await press("New");
  expect(note()).toBeNull();
  await press("Remind me on… (optional)");
  await press("Next month");
  await press("15");
  expect(note()).toBe(RUNNING);
});

it("the edit dialog says it too, not for a day that has passed, and not without a day", async () => {
  await press("Edit task details");
  expect(note()).toBe(RUNNING);
  await press("Clear reminder");
  expect(note()).toBeNull();
  await press("Cancel");
  act(() => useAppStore.setState((s) => ({ tasks: [{ ...s.tasks[0], reminderDate: "2026-01-02" }] })));
  await press("Edit task details");
  expect(note()).toBeNull();
});

it("says nothing when the Windows task is there to wake Vellum, which only the daily summary has", async () => {
  act(() => useAppStore.setState({ reminderWhenClosed: true }));
  await press("Edit task details");
  expect(note()).toBe(RUNNING);
  act(() => useAppStore.setState({ remindersEnabled: true }));
  expect(note()).toBeNull();
});

it("tells that Windows shows no notifications of Vellum", async () => {
  tauri.off = true;
  act(() => useAppStore.setState({ remindersEnabled: true, reminderWhenClosed: true }));
  await press("Edit task details");
  expect(note()).toBe("Windows shows no notifications from Vellum. Turn them on in Windows Settings → System → Notifications.");
});

it("promises nothing for today once today's time is over", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const today = localDateStr();
  act(() => useAppStore.setState((s) => ({ tasks: [{ ...s.tasks[0], reminderDate: today }] })));
  vi.setSystemTime(new Date(`${today}T08:59:00`));
  await press("Edit task details");
  expect(note()).toBe(RUNNING);
  await press("Cancel");
  vi.setSystemTime(new Date(`${today}T09:00:00`));
  await press("Edit task details");
  expect(note()).toBeNull();
  vi.useRealTimers();
});

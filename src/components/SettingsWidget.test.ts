import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { freshSqlite } from "../store/testSqlite";
import { initSchema } from "../store/db";
import { useAppStore } from "../store/useAppStore";
import SettingsWidget from "./SettingsWidget";

const calls = vi.hoisted(() => [] as string[]);
vi.mock("@tauri-apps/plugin-sql", async () => (await import("../store/testSqlite")).pluginSql);
vi.mock("@tauri-apps/plugin-autostart", () => ({ isEnabled: async () => false }));
vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCore } = await import("../store/testSqlite");
  return { ...tauriCore, invoke: async (cmd: string, args: unknown) => { calls.push(cmd); return tauriCore.invoke(cmd, args); } };
});
const io = vi.hoisted(() => ({ pickBackup: vi.fn(), importBackup: vi.fn() }));
vi.mock("../store/backupIO", async (original) => ({ ...(await original<object>()), ...io }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const press = (name: string) => act(async () => { [...document.querySelectorAll("button")].find((b) => b.textContent!.includes(name))!.click(); });

it("says that a failed import has changed nothing", async () => {
  io.pickBackup.mockResolvedValue({ path: "", backup: { tasks: [], notes: [], categories: [], logs: [], exportedAt: "2026-12-26" } });
  io.importBackup.mockRejectedValue("disk full");
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  await press("Import…");
  await press("Replace data");
  expect(host.querySelector("[role=alert]")!.textContent).toBe("Import failed, nothing was changed: disk full");
  act(() => root.unmount());
  host.remove();
});

it("says what happens to a note when its linked tasks are done", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  const choices = [...(host.querySelector("[aria-label='When linked tasks are done']")?.querySelectorAll("button") ?? [])];
  expect(choices.map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([["Ask", "true"], ["Archive", "false"], ["Keep", "false"]]);
  await act(async () => choices[1].click());
  expect(useAppStore.getState().notesDone).toBe("archive");
  act(() => root.unmount());
  host.remove();
});

it("Factory Reset also deletes the images chosen for albums", async () => {
  freshSqlite();
  await initSchema();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  await press("Factory Reset");
  expect(calls).not.toContain("forget_music");
  await press("Delete Everything");
  expect(calls).toContain("forget_music");
  act(() => root.unmount());
});

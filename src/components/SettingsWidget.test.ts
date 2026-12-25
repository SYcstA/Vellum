import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { freshSqlite } from "../store/testSqlite";
import { initSchema } from "../store/db";
import SettingsWidget from "./SettingsWidget";

const calls = vi.hoisted(() => [] as string[]);
vi.mock("@tauri-apps/plugin-sql", async () => (await import("../store/testSqlite")).pluginSql);
vi.mock("@tauri-apps/plugin-autostart", () => ({ isEnabled: async () => false }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string) => { calls.push(cmd); }, convertFileSrc: (s: string) => s }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("Factory Reset also deletes the images chosen for albums", async () => {
  freshSqlite();
  await initSchema();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  const press = (name: string) => act(async () => { [...document.querySelectorAll("button")].find((b) => b.textContent!.includes(name))!.click(); });
  await press("Factory Reset");
  expect(calls).not.toContain("forget_music");
  await press("Delete Everything");
  expect(calls).toContain("forget_music");
  act(() => root.unmount());
});

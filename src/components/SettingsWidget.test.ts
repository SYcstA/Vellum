import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshSqlite } from "../store/testSqlite";
import { initSchema } from "../store/db";
import { useAppStore } from "../store/useAppStore";
import { useUpdateStore } from "../store/useUpdateStore";
import { addDays, localDateStr } from "../utils/date";
import SettingsWidget from "./SettingsWidget";

const calls = vi.hoisted(() => [] as string[]);
const blocked = vi.hoisted(() => ({ on: false }));
const sent = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-notification", () => ({ isPermissionGranted: async () => true, requestPermission: async () => "granted", sendNotification: sent }));
vi.mock("@tauri-apps/plugin-sql", async () => (await import("../store/testSqlite")).pluginSql);
const autostart = vi.hoisted(() => ({ on: false, refused: false, ignored: false }));
vi.mock("@tauri-apps/plugin-autostart", () => {
  const set = (on: boolean) => async () => { if (autostart.refused) throw "Access is denied."; if (!autostart.ignored) autostart.on = on; };
  return { isEnabled: async () => autostart.on, enable: set(true), disable: set(false) };
});
vi.mock("@tauri-apps/api/core", async () => {
  const { tauriCore } = await import("../store/testSqlite");
  return { ...tauriCore, invoke: async (cmd: string, args: unknown) => { calls.push(cmd); if (cmd === "notifications_off") return blocked.on; return tauriCore.invoke(cmd, args); } };
});
const io = vi.hoisted(() => ({ exportBackup: vi.fn(), pickBackup: vi.fn(), importBackup: vi.fn(), resetEverything: vi.fn(), lastDailyCopy: vi.fn(), dailyCopy: vi.fn(async () => {}), showBackups: vi.fn() }));
vi.mock("../store/backupIO", async (original) => {
  const real = await original<typeof import("../store/backupIO")>();
  io.resetEverything.mockImplementation(real.resetEverything);
  io.lastDailyCopy.mockResolvedValue(null);
  io.showBackups.mockResolvedValue(undefined);
  return { ...real, ...io };
});
vi.mock("@tauri-apps/plugin-fs", () => ({ BaseDirectory: {}, mkdir: async () => {}, readDir: async () => [], remove: async () => {}, writeTextFile: async () => {}, rename: async () => {} }));
const openUrl = vi.hoisted(() => vi.fn(async (_url: string) => {}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.5.3" }));
vi.mock("@tauri-apps/api/path", () => ({ appDataDir: async () => "app", join: async (...parts: string[]) => parts.join("/") }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const press = (name: string) => act(async () => { [...document.querySelectorAll("button")].find((b) => b.textContent!.includes(name))!.click(); });
/** Settings has pages: this one first. */
const openPage = (name: string) => act(async () => { [...document.querySelectorAll<HTMLButtonElement>("[aria-label='Settings pages'] button")].find((b) => b.textContent === name)!.click(); });

it("has its settings on four pages, and keeps the open one while the app runs", async () => {
  useAppStore.setState({ displayMode: "dashboard" });
  let host = document.body.appendChild(document.createElement("div"));
  let root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  const pages = () => [...host.querySelectorAll("[aria-label='Settings pages'] button")].map((b) => [b.textContent, b.getAttribute("aria-pressed")]);
  const shows = async (name: string) => {
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>("[aria-label='Settings pages'] button")].find((b) => b.textContent === name)!.click());
    return [...host.querySelectorAll("h3")].map((h) => h.textContent);
  };
  expect(pages()).toEqual([["Look", "true"], ["General", "false"], ["Reminders", "false"], ["Data", "false"]]);
  expect(await shows("Look")).toEqual(["Display", "Size", "Widget Theme", "Widget Opacity", "Wallpaper"]);
  // Tidying up and the Log are about the windows on the screen.
  const display = host.querySelector("section")!;
  expect(display.textContent).toContain("Tidy up widgets");
  expect(display.textContent).toContain("Activity Log");
  expect(await shows("General")).toEqual(["Vellum 0.5.3", "Startup", "Focus", "Notes", "Shortcuts"]);
  expect(await shows("Reminders")).toEqual(["Deadline Reminder"]);
  expect(await shows("Data")).toEqual(["Backup", "Danger Zone"]);
  act(() => root.unmount());
  host.remove();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  expect(pages().filter(([, on]) => on === "true")).toEqual([["Data", "true"]]);
  await shows("Look");
  act(() => root.unmount());
  host.remove();
});

it("says that a failed import has changed nothing", async () => {
  io.pickBackup.mockResolvedValue({ path: "", backup: { tasks: [], notes: [], categories: [], logs: [], exportedAt: "2026-12-26" } });
  io.importBackup.mockRejectedValue("disk full");
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  await openPage("Data");
  await press("Import…");
  await press("Replace data");
  expect(host.querySelector("[role=alert]")!.textContent).toBe("Import failed, nothing was changed: disk full");
  act(() => root.unmount());
  host.remove();
});

it("replaces the data only after Replace data, not when the file is picked or the question is cancelled", async () => {
  io.pickBackup.mockResolvedValue({ path: "", backup: { tasks: [], notes: [], categories: [], logs: [], exportedAt: "2026-12-26" } });
  io.importBackup.mockReset().mockResolvedValue("safety.json");
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  await openPage("Data");
  await press("Import…");
  expect(document.querySelector("[role=dialog]")).not.toBeNull();
  expect(io.importBackup).not.toHaveBeenCalled();
  await press("Cancel");
  expect(document.querySelector("[role=dialog]")).toBeNull();
  expect(io.importBackup).not.toHaveBeenCalled();
  await press("Import…");
  await press("Replace data");
  expect(io.importBackup).toHaveBeenCalledOnce();
  act(() => root.unmount());
  host.remove();
});

it("says what to do when the export fails, and keeps the cause", async () => {
  io.exportBackup.mockRejectedValue("Access is denied. (os error 5)");
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  await openPage("Data");
  await press("Export…");
  expect(host.querySelector("[role=alert]")!.textContent).toBe("Could not export. Choose another folder and try again. (Access is denied. (os error 5))");
  act(() => root.unmount());
  host.remove();
});

it("offers a second folder for the daily copy under Backup", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  await openPage("Data");
  expect([...host.querySelectorAll("button")].map((b) => b.textContent)).toContain("Choose folder…");
  act(() => root.unmount());
  host.remove();
});

it("says what happens to a note when its linked tasks are done", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  await openPage("General");
  const choices = [...(host.querySelector("[aria-label='When linked tasks are done']")?.querySelectorAll("button") ?? [])];
  expect(choices.map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([["Ask", "true"], ["Archive", "false"], ["Keep", "false"]]);
  await act(async () => choices[1].click());
  expect(useAppStore.getState().notesDone).toBe("archive");
  act(() => root.unmount());
  host.remove();
});

it("the reminder time can be set without the daily summary: tasks with a day of their own use it", async () => {
  useAppStore.setState({ remindersEnabled: false, reminderWhenClosed: true });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  await openPage("Reminders");
  expect(host.querySelector<HTMLInputElement>("[aria-label=Hour]")!.disabled).toBe(false);
  expect(host.textContent).toContain('Tasks with a "Remind on" day come at this time too, also without the summary.');
  // So do these, with the summary off.
  expect(host.textContent).toContain("A Windows scheduled task wakes Vellum");
  const names = [...host.querySelectorAll("[role=switch]")].map((b) => b.textContent);
  expect(names).toEqual(expect.arrayContaining(["Also remind when Vellum is closed", "Play sound in Do Not Disturb"]));
  expect(host.textContent).toContain("Send test");
  await press("Also remind when Vellum is closed");
  expect(host.textContent).toContain("Works while Vellum is running");
  act(() => root.unmount());
  host.remove();
});

it("says that Launch on System Startup could not be switched, until it can", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  await openPage("General");
  const state = () => [[...host.querySelectorAll("[role=switch]")].find((b) => b.textContent === "Launch on System Startup")!.getAttribute("aria-checked"), host.querySelector("[role=alert]")?.textContent];
  autostart.refused = true;
  await press("Launch on System Startup");
  expect(state()).toEqual(["false", "Could not be changed: Access is denied."]);
  Object.assign(autostart, { refused: false, ignored: true });
  await press("Launch on System Startup");
  expect(state()).toEqual(["false", "Could not be changed: Windows did not take it."]);
  autostart.ignored = false;
  await press("Launch on System Startup");
  expect(state()).toEqual(["true", undefined]);
  act(() => root.unmount());
  host.remove();
  vi.mocked(console.error).mockRestore();
});

it("Factory Reset also deletes the images chosen for albums", async () => {
  freshSqlite();
  await initSchema();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(SettingsWidget)));
  await openPage("Data");
  await press("Factory Reset");
  expect(calls).not.toContain("forget_music");
  await press("Delete Everything");
  expect(calls).toContain("forget_music");
  act(() => root.unmount());
});

describe("copies", () => {
  let host: HTMLDivElement;
  let root: Root;
  const show = async () => {
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () => root.render(createElement(SettingsWidget)));
    await openPage("Data");
  };
  afterEach(() => { act(() => root.unmount()); host.remove(); });

  it("tells when the last one was made, and shows the folder", async () => {
    await show();
    expect(host.textContent).toContain("Last automatic copy: none yet");
    act(() => root.unmount());
    host.remove();
    io.lastDailyCopy.mockResolvedValue(`${new Date().toLocaleDateString("sv")} 09:05`);
    await show();
    expect(host.textContent).toContain("Last automatic copy: Today, 09:05");
    io.lastDailyCopy.mockResolvedValue(`${new Date().toLocaleDateString("sv")} 10:30`);
    await act(async () => useAppStore.setState((s) => ({ copiesMade: s.copiesMade + 1 })));
    expect(host.textContent).toContain("Last automatic copy: Today, 10:30");
    await press("Open folder");
    expect(io.showBackups).toHaveBeenCalledOnce();
  });

  it("a reset without a copy needs a second yes", async () => {
    await show();
    io.resetEverything.mockReset().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await press("Factory Reset");
    await press("Delete Everything");
    expect(io.resetEverything.mock.calls).toEqual([[false]]);
    expect(document.querySelector("[role=dialog]")!.textContent).toContain("could not be saved");
    await press("Delete without a copy");
    expect(io.resetEverything.mock.calls).toEqual([[false], [true]]);
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("says that a failed reset has deleted nothing", async () => {
    await show();
    io.resetEverything.mockReset().mockRejectedValue("disk full");
    await press("Factory Reset");
    await press("Delete Everything");
    expect(host.querySelector("[role=alert]")!.textContent).toBe("Factory Reset failed, nothing was deleted: disk full");
  });
});

describe("updates", () => {
  let host: HTMLDivElement;
  let root: Root;
  const fetched = vi.fn();
  beforeEach(async () => {
    vi.stubGlobal("fetch", fetched.mockReset());
    useUpdateStore.setState({ found: null, done: null, ready: false, failed: "" });
    useAppStore.getState().setTellUpdates(true);
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () => root.render(createElement(SettingsWidget)));
    await openPage("General");
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const latest = (tag_name: string) => fetched.mockResolvedValue({ ok: true, json: async () => ({ tag_name }) });
  const offer = () => host.querySelector("[data-update]");

  it("shows the version first, and asks nobody by itself", () => {
    expect(host.querySelector("h3")!.textContent).toBe("Vellum 0.5.3");
    expect(fetched).not.toHaveBeenCalled();
  });

  it("says that this is the latest version", async () => {
    latest("v0.5.3");
    await press("Check for updates");
    expect(host.querySelector("[role=status]")?.textContent).toBe("You have the latest version.");
    expect(fetched).toHaveBeenCalledOnce();
    expect(offer()).toBeNull();
  });

  it("offers a newer version, also while nothing is told by itself", async () => {
    act(() => useAppStore.getState().setTellUpdates(false));
    latest("v0.10.0");
    await press("Check for updates");
    expect(host.querySelector("[role=status]")?.textContent).toBe("Version 0.10.0 is available.");
    expect(offer()!.textContent).not.toContain("Remind me");
    await act(async () => host.querySelector<HTMLElement>("[role=switch]")!.click());
    expect(useAppStore.getState().tellUpdates).toBe(true);
    expect(offer()!.textContent).toContain("Remind me");
  });

  it("a check that fails leaves the offer where it is", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    latest("v0.10.0");
    await press("Check for updates");
    fetched.mockRejectedValue(new TypeError("Failed to fetch"));
    await press("Check for updates");
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Could not check for updates. Try again later.");
    expect(offer()!.textContent).toContain("Version 0.10.0 is available.");
    vi.mocked(console.error).mockRestore();
  });

  it("says until when it is quiet", async () => {
    expect(host.textContent).not.toContain("No reminder until");
    act(() => useAppStore.setState({ updatesQuietUntil: addDays(localDateStr(), 1) }));
    expect(host.textContent).toContain("No reminder until Tomorrow.");
  });

  it("says when it could not be checked, until it can", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetched.mockRejectedValue(new TypeError("Failed to fetch"));
    await press("Check for updates");
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Could not check for updates. Try again later.");
    expect(host.textContent).not.toContain("latest version");
    latest("v0.5.3");
    await press("Check for updates");
    expect(host.querySelector("[role=alert]")).toBeNull();
    expect(host.querySelector("[role=status]")?.textContent).toBe("You have the latest version.");
    vi.mocked(console.error).mockRestore();
  });
});

describe("notifications that Windows does not show", () => {
  const BLOCKED = "Windows shows no notifications from Vellum. Turn them on in Windows Settings → System → Notifications.";
  let host: HTMLDivElement, root: Root;
  const alert = () => host.querySelector("[role=alert]")?.textContent;
  const open = async (state: object) => {
    useAppStore.setState({ remindersEnabled: false, copyFailed: undefined, ...state });
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () => root.render(createElement(SettingsWidget)));
    await openPage("Reminders");
  };
  beforeEach(() => { blocked.on = true; sent.mockClear(); });
  afterEach(() => { blocked.on = false; act(() => root.unmount()); host.remove(); });

  it("the test is not sent, and says why", async () => {
    await open({ remindersEnabled: true });
    await press("Send test");
    expect(alert()).toBe(BLOCKED);
    expect(sent).not.toHaveBeenCalled();
    blocked.on = false;
    await press("Send test");
    expect(alert()).toBeUndefined();
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it("the daily summary is not switched on, and says why", async () => {
    await open({});
    await press("Daily summary");
    expect([alert(), useAppStore.getState().remindersEnabled]).toEqual([BLOCKED, false]);
  });

  it("a summary that is on already says it too, until they are turned on in Windows", async () => {
    await open({ remindersEnabled: true });
    expect(alert()).toBe(BLOCKED);
    blocked.on = false;
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(alert()).toBeUndefined();
  });

  it("a daily copy that failed can be tried again", async () => {
    blocked.on = false;
    await open({ copyFailed: "disk full" });
    await openPage("Data");
    expect(alert()).toBe("Today's copy could not be saved: disk full");
    await press("Try again");
    expect(io.dailyCopy).toHaveBeenCalledTimes(1);
  });
});

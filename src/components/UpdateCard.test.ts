import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn(async (_name: string, _args?: unknown): Promise<unknown> => undefined));
const on = vi.hoisted(() => ({ progress: null as ((e: { payload: number }) => void) | null, off: vi.fn() }));
const notify = vi.hoisted(() => vi.fn(async () => {}));
const openUrl = vi.hoisted(() => vi.fn(async () => {}));
const beforeQuit = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@tauri-apps/api/core", async (original) => ({ ...(await original<object>()), invoke }));
vi.mock("@tauri-apps/api/event", async (original) => ({ ...(await original<object>()), listen: async (_name: string, run: typeof on.progress) => { on.progress = run; return on.off; } }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.6.1" }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));
vi.mock("../utils/notify", async (original) => ({ ...(await original<object>()), notify }));
vi.mock("../utils/quit", () => ({ beforeQuit }));

import { useAppStore } from "../store/useAppStore";
import { useUpdateStore } from "../store/useUpdateStore";
import { useUpdateReminder } from "../utils/useUpdateReminder";
import UpdateCard from "./UpdateCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sha = "ab".repeat(32);
const release = (version: string) => ({ ok: true, json: async () => ({ tag_name: `v${version}`, assets: [{ name: `Vellum_${version}_x64-setup.exe`, size: 1000, digest: `sha256:${sha}` }] }) });
const fetched = vi.fn();
let host: HTMLDivElement;
let root: Root;
const Main = () => { useUpdateReminder(); return createElement(UpdateCard); };
const start = () => act(async () => root.render(createElement(Main)));
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const press = (name: string) => act(async () => { [...host.querySelectorAll("button")].find((b) => b.textContent === name)!.click(); });
const DAY = 86_400_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-02T10:00:00"));
  vi.stubGlobal("fetch", fetched.mockReset().mockResolvedValue(release("0.7.0")));
  for (const f of [invoke, notify, openUrl, beforeQuit, on.off]) f.mockClear();
  invoke.mockImplementation(async () => undefined);
  useUpdateStore.setState({ found: null, done: null, failed: "" });
  useAppStore.setState({ loaded: true, displayMode: "dashboard", tellUpdates: true, updatesQuietUntil: "", updateTold: "" });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("looking for a new version", () => {
  it("happens a while after the start and once a day, and tells what it found", async () => {
    await start();
    expect(fetched).not.toHaveBeenCalled();
    await later(30_000);
    expect(fetched).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("Version 0.7.0 is available.");
    expect(host.textContent).toContain("Settings → General");
    await later(DAY);
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it("says nothing without a new version or without internet, and looks again: after an hour, the next day", async () => {
    const log = vi.spyOn(console, "debug").mockImplementation(() => {});
    fetched.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(release("0.6.1"));
    await start();
    await later(30_000);
    expect(host.textContent).toBe("");
    await later(3_600_000);
    expect([host.textContent, fetched.mock.calls.length]).toEqual(["", 2]);
    await later(DAY);
    expect(host.textContent).toContain("0.7.0");
    log.mockRestore();
  });

  it("never happens while it is turned off", async () => {
    useAppStore.setState({ tellUpdates: false });
    await start();
    await later(3 * DAY);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("tells it with a notification in Floating mode, once a day, as no Dashboard is there", async () => {
    useAppStore.setState({ displayMode: "floating" });
    await start();
    await later(30_000);
    expect(notify.mock.calls).toEqual([["Vellum 0.7.0 is available", "Update, or choose when to be reminded, in Settings → General."]]);
    act(() => root.unmount());
    root = createRoot(host);
    await start();
    await later(30_000);
    expect(notify).toHaveBeenCalledOnce();
    await later(DAY);
    expect(notify).toHaveBeenCalledTimes(2);
  });
});

describe("the choices", () => {
  const shown = async () => { await start(); await later(30_000); };

  it("later: quiet for that many days, then it asks again", async () => {
    for (const [name, days, until] of [["Tomorrow", 1, "2027-01-03"], ["In 3 days", 3, "2027-01-05"], ["In a week", 7, "2027-01-09"]] as const) {
      vi.setSystemTime(new Date("2027-01-02T10:00:00"));
      useAppStore.setState({ updatesQuietUntil: "" });
      await shown();
      await press(name);
      expect(useAppStore.getState()).toMatchObject({ updatesQuietUntil: until, tellUpdates: true });
      expect(host.textContent).toBe("");
      fetched.mockClear();
      await later((days - 1) * DAY + 3_600_000);
      expect([host.textContent, fetched.mock.calls.length]).toEqual(["", 0]);
      await later(DAY);
      expect(host.textContent).toContain("0.7.0");
      act(() => root.unmount());
      root = createRoot(host);
      useUpdateStore.setState({ found: null });
    }
  });

  it("never: turns it off, and turning it on again in Settings ends every pause", async () => {
    await shown();
    await press("Don't remind me");
    expect(useAppStore.getState().tellUpdates).toBe(false);
    expect(host.textContent).toBe("");
    useAppStore.setState({ updatesQuietUntil: "2027-02-01" });
    act(() => useAppStore.getState().setTellUpdates(true));
    expect(useAppStore.getState()).toMatchObject({ tellUpdates: true, updatesQuietUntil: "" });
  });

  it("now: downloads what GitHub announced, saves what is open, and only then starts the installer", async () => {
    let finish = () => {};
    invoke.mockImplementation((name) => name === "download_update" ? new Promise<void>((done) => { finish = done; }) : Promise.resolve());
    await shown();
    await press("Update now");
    expect(invoke.mock.calls).toEqual([["download_update", { version: "0.7.0", bytes: 1000, sha256: sha }]]);
    act(() => on.progress!({ payload: 420 }));
    expect(host.querySelector("[role=status]")!.textContent).toBe("Downloading version 0.7.0… 42%");
    expect([...host.querySelectorAll("button")]).toHaveLength(0);
    expect(beforeQuit).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(invoke).toHaveBeenLastCalledWith("run_update");
    expect(beforeQuit.mock.invocationCallOrder[0]).toBeLessThan(invoke.mock.invocationCallOrder[1]);
    expect(on.off).toHaveBeenCalledOnce();
  });

  it("a failed download is told, can be tried again, and offers the page", async () => {
    invoke.mockRejectedValueOnce("No connection");
    await shown();
    await press("Update now");
    expect(host.querySelector("[role=alert]")!.textContent).toBe("Could not update: No connection");
    expect(beforeQuit).not.toHaveBeenCalled();
    await press("Open download page");
    expect(openUrl).toHaveBeenCalledWith("https://github.com/SYcstA/Vellum/releases/latest");
    await press("Try again");
    expect(invoke.mock.calls.map((c) => c[0])).toEqual(["download_update", "download_update", "run_update"]);
  });

  it("a release that cannot be checked only offers its page", async () => {
    fetched.mockResolvedValue({ ok: true, json: async () => ({ tag_name: "v0.7.0", assets: [] }) });
    await shown();
    expect([...host.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("Update now");
    await press("Open download page");
    expect(openUrl).toHaveBeenCalledOnce();
  });
});

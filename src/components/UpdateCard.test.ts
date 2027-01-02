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

const visible = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@tauri-apps/api/window", async (original) => ({ ...(await original<object>()), getCurrentWindow: () => ({ isVisible: visible }) }));

import { useAppStore } from "../store/useAppStore";
import { lookForUpdate, useUpdateStore } from "../store/useUpdateStore";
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
  useUpdateStore.setState({ found: null, done: null, ready: false, failed: "" });
  visible.mockResolvedValue(true);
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
    expect(notify).not.toHaveBeenCalled();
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

  it("tells it with a notification while the Dashboard is in the tray", async () => {
    visible.mockResolvedValue(false);
    await start();
    await later(30_000);
    expect(notify.mock.calls).toEqual([["Vellum 0.7.0 is available", "Open Vellum to update it, or to be reminded later."]]);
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

  const downloading = () => {
    let finish = () => {}, fail = (_why: string) => {};
    invoke.mockImplementation((name) => name === "download_update" ? new Promise<void>((done, no) => { finish = done; fail = no; }) : Promise.resolve());
    return { finish: () => act(async () => finish()), fail: (why: string) => act(async () => fail(why)) };
  };
  const buttons = () => [...host.querySelectorAll("button")].map((b) => b.textContent);

  it("now: downloads what GitHub announced, and closes Vellum only when the user says so", async () => {
    const { finish } = downloading();
    await shown();
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Update now")!.focus();
    await press("Update now");
    expect(invoke.mock.calls).toEqual([["download_update", { version: "0.7.0", bytes: 1000, sha256: sha }]]);
    expect(host.contains(document.activeElement)).toBe(true);
    act(() => on.progress!({ payload: 420 }));
    expect(host.querySelector("[role=status]")!.textContent).toBe("Downloading version 0.7.0…");
    expect(host.querySelector("[role=progressbar]")!.getAttribute("aria-valuenow")).toBe("42");
    expect(buttons()).toEqual(["Cancel"]);
    await finish();
    expect(on.off).toHaveBeenCalledOnce();
    expect(host.querySelector("[role=status]")!.textContent).toBe("Version 0.7.0 is ready.");
    expect([invoke.mock.calls.length, beforeQuit.mock.calls.length]).toEqual([1, 0]);
    await press("Restart now");
    expect(invoke).toHaveBeenLastCalledWith("run_update");
    expect(beforeQuit.mock.invocationCallOrder[0]).toBeLessThan(invoke.mock.invocationCallOrder[1]);
  });

  it("a ready one can wait until tomorrow", async () => {
    const { finish } = downloading();
    await shown();
    await press("Update now");
    await finish();
    await press("Later");
    expect(host.textContent).toBe("");
    expect(useAppStore.getState().updatesQuietUntil).toBe("2027-01-03");
  });

  it("Cancel stops the download without a complaint", async () => {
    const { fail } = downloading();
    await shown();
    await press("Update now");
    await press("Cancel");
    expect(invoke).toHaveBeenLastCalledWith("cancel_update");
    await fail("Cancelled");
    expect(host.querySelector("[role=alert]")).toBeNull();
    expect(buttons()).toContain("Update now");
  });

  it("another look at GitHub leaves a running download and a ready update alone", async () => {
    const { finish } = downloading();
    await shown();
    await press("Update now");
    fetched.mockResolvedValue(release("0.6.1"));
    await act(async () => { await lookForUpdate(); });
    expect(host.textContent).toContain("Downloading version 0.7.0");
    await finish();
    await act(async () => { await lookForUpdate(); });
    expect(host.textContent).toContain("Version 0.7.0 is ready.");
  });

  it("a failure is shown although nothing is told by itself, and can be closed", async () => {
    const { fail } = downloading();
    await shown();
    await press("Update now");
    act(() => useAppStore.getState().setTellUpdates(false));
    await fail("No connection");
    expect(host.querySelector("[role=alert]")!.textContent).toBe("Could not update: No connection");
    await press("Close");
    expect(host.textContent).toBe("");
  });

  it("in Floating mode Windows tells how the download ended, as Settings may be closed", async () => {
    useAppStore.setState({ displayMode: "floating" });
    const { finish } = downloading();
    await shown();
    await press("Update now");
    notify.mockClear();
    await finish();
    expect(notify.mock.calls).toEqual([["Vellum 0.7.0 is ready", "Restart Vellum in Settings → General."]]);
    act(() => useUpdateStore.setState({ ready: false }));
    const again = downloading();
    await press("Update now");
    await again.fail("No connection");
    expect(notify).toHaveBeenLastCalledWith("Vellum could not be updated", "No connection. Try again in Settings → General.");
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
    expect(invoke.mock.calls.map((c) => c[0])).toEqual(["download_update", "download_update"]);
  });

  it("a release that cannot be checked only offers its page", async () => {
    fetched.mockResolvedValue({ ok: true, json: async () => ({ tag_name: "v0.7.0", assets: [] }) });
    await shown();
    expect([...host.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("Update now");
    await press("Open download page");
    expect(openUrl).toHaveBeenCalledOnce();
  });
});

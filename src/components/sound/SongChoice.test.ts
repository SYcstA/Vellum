import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../assets/albums.json", () => ({
  default: [["a", "Alpha", 3], ["b", "Beta", 2]].map(([id, name, n]) => ({
    id, name, artist: "Someone",
    tracks: Array.from({ length: Number(n) }, (_, i) => ({ title: `${name} ${i + 1}`, artist: name === "Alpha" && i === 1 ? "Someone; composer Franz Liszt" : "Someone", file: "", bytes: 2e6, sha256: "", licence: "CC0", source: "" })),
  })),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => null }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({}) }));

import { useAlbumStore } from "../../store/useAlbumStore";
import { useAppStore } from "../../store/useAppStore";
import SongChoice from "./SongChoice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const download = vi.fn();
let host: HTMLDivElement;
let root: Root;
const nameOf = (e: Element) => (e.getAttribute("aria-label") ?? e.textContent ?? "").trim();
const find = (name: string) => [...host.querySelectorAll<HTMLElement>("button, input")].find((e) => nameOf(e) === name) as HTMLInputElement;
const press = (name: string) => act(() => find(name).click());

beforeEach(() => {
  download.mockClear();
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  useAlbumStore.setState({ songChoice: "open", download });
  useAppStore.setState({ isSoundOpen: false, raised: null, displayMode: "dashboard" });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root.render(createElement(SongChoice)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("the first question of a new install", () => {
  const mode = () => useAppStore.getState().displayMode;
  it("comes before the music, and names both ways and where to change it", () => {
    expect(host.querySelector("h2")!.textContent).toBe("How do you want to use Vellum?");
    expect([...host.querySelectorAll("button")].map(nameOf)).toEqual(["DashboardAll widgets in one window", "FloatingEach widget in its own window"]);
    expect(host.textContent).toContain("Switch anytime from the Dock");
  });

  it("Dashboard goes on to the music and stays", () => {
    press("DashboardAll widgets in one window");
    expect(host.querySelector("h2")!.textContent).toBe("Choose your music");
    press("Skip");
    expect([mode(), host.querySelector("dialog")]).toEqual(["dashboard", null]);
  });

  it.each([["Skip", false], ["Download 10 MB", true]])("Floating goes on to the music and opens after %s", (way, sound) => {
    press("FloatingEach widget in its own window");
    expect([host.querySelector("h2")!.textContent, mode()]).toEqual(["Choose your music", "dashboard"]);
    press(way);
    expect([mode(), useAppStore.getState().isSoundOpen, useAlbumStore.getState().songChoice, download.mock.calls.length]).toEqual(["floating", sound, "done", sound ? 2 : 0]);
  });

  it("Escape goes on in the Dashboard", () => {
    act(() => { host.querySelector("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true })); });
    expect([host.querySelector("h2")!.textContent, mode()]).toEqual(["Choose your music", "dashboard"]);
  });
});

describe("the first-start screen", () => {
  beforeEach(() => press("DashboardAll widgets in one window"));

  it("starts with all albums; Download fetches them, closes and shows Sound with the progress", () => {
    expect([find("Alpha").checked, find("Beta").checked]).toEqual([true, true]);
    press("Download 10 MB");
    expect(download.mock.calls).toEqual([["a", undefined], ["b", undefined]]);
    expect(useAlbumStore.getState().songChoice).toBe("done");
    expect(useAppStore.getState()).toMatchObject({ isSoundOpen: true, raised: { name: "sound" } });
    expect(host.querySelector("dialog")).toBeNull();
  });

  it("an album opens to leave out single songs", () => {
    press("Beta");
    expect(find("Download 6 MB")).toBeDefined();
    press("Open Alpha");
    expect(host.textContent).not.toContain("Someone");
    press("Liszt: Alpha 2");
    expect(find("Download 4 MB")).toBeDefined();
    press("Back");
    expect([find("Alpha").checked, find("Alpha").indeterminate]).toEqual([false, true]);
    press("Download 4 MB");
    expect(download.mock.calls).toEqual([["a", ["Alpha 1", "Alpha 3"]]]);
  });

  it("All and None choose everything, or the songs of the open album", () => {
    const count = () => host.querySelector("[role=group] span")!.textContent;
    expect(count()).toBe("5 of 5");
    press("None");
    expect([count(), find("Alpha").checked, find("Download 0 MB").disabled]).toEqual(["0 of 5", false, true]);
    press("Open Alpha");
    press("All");
    expect([count(), find("Download 6 MB") !== undefined]).toEqual(["3 of 3", true]);
    press("Back");
    expect([count(), find("Beta").checked]).toEqual(["3 of 5", false]);
    press("All");
    press("Open Beta");
    press("None");
    expect([count(), find("Download 6 MB") !== undefined]).toEqual(["0 of 2", true]);
  });

  it("nothing chosen can only be skipped, and Skip downloads nothing", () => {
    press("Alpha"); press("Beta");
    expect(find("Download 0 MB").disabled).toBe(true);
    press("Skip");
    expect([download.mock.calls.length, useAlbumStore.getState().songChoice, useAppStore.getState().isSoundOpen]).toEqual([0, "done", false]);
  });

  it("Escape skips, but in an album it goes back", () => {
    const escape = () => act(() => { host.querySelector("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true })); });
    press("Open Alpha");
    escape();
    expect(find("Open Alpha")).toBeDefined();
    escape();
    expect(useAlbumStore.getState().songChoice).toBe("done");
  });
});

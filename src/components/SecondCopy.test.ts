import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({ chooseCopyFolder: vi.fn(), lastSecondCopy: vi.fn(), dailyCopy: vi.fn() }));
vi.mock("../store/backupIO", () => io);
const open = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-dialog", () => ({ open }));

import { useAppStore } from "../store/useAppStore";
import SecondCopy from "./SecondCopy";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const show = () => act(async () => root.render(createElement(SecondCopy)));
const buttons = () => [...host.querySelectorAll("button")].map((b) => b.textContent);
const press = (name: string) => act(async () => { [...host.querySelectorAll("button")].find((b) => b.textContent === name)!.click(); });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-02T10:00:00") });
  io.chooseCopyFolder.mockReset().mockImplementation(async (copyFolder: string | null) => { useAppStore.setState({ copyFolder }); });
  io.lastSecondCopy.mockReset().mockResolvedValue(null);
  io.dailyCopy.mockReset().mockResolvedValue(undefined);
  open.mockReset();
  useAppStore.setState({ copyFolder: null, secondCopyFailed: undefined });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

it("is off until a folder is chosen, shows that folder and its last copy, and is switched off again", async () => {
  await show();
  expect(buttons()).toEqual(["Choose folder…"]);
  open.mockResolvedValueOnce(null);
  await press("Choose folder…");
  expect(io.chooseCopyFolder).not.toHaveBeenCalled();
  open.mockResolvedValueOnce("E:\\Vellum");
  io.lastSecondCopy.mockResolvedValue({ day: "2027-01-02", time: "09:05" });
  await press("Choose folder…");
  expect(open).toHaveBeenCalledWith({ directory: true });
  expect(io.chooseCopyFolder).toHaveBeenCalledWith("E:\\Vellum");
  expect(host.textContent).toContain("E:\\Vellum");
  expect(host.textContent).toContain("Last copy there: Today, 09:05");
  // The next one is made while Settings is open.
  io.lastSecondCopy.mockResolvedValue({ day: "2027-01-02", time: "10:30" });
  await act(async () => useAppStore.setState((s) => ({ copiesMade: s.copiesMade + 1 })));
  expect(host.textContent).toContain("Last copy there: Today, 10:30");
  expect(buttons()).toEqual(["Change…", "Turn off"]);
  await press("Turn off");
  expect(io.chooseCopyFolder).toHaveBeenLastCalledWith(null);
  expect(buttons()).toEqual(["Choose folder…"]);
});

it("says in one line when the folder is not there, and when a copy failed offers to try again", async () => {
  useAppStore.setState({ copyFolder: "E:\\Vellum", secondCopyFailed: { missing: true, text: "missing" } });
  await show();
  expect(host.textContent).toContain("Folder not found. Copied once it is back.");
  expect(host.querySelector("[role=alert]")).toBeNull();
  await act(async () => useAppStore.setState({ secondCopyFailed: { missing: false, text: "disk full" } }));
  expect(host.querySelector("[role=alert]")!.textContent).toBe("No copy could be saved there: disk full");
  await press("Try again");
  expect(io.dailyCopy).toHaveBeenCalledOnce();
});

it("tells why a folder is refused", async () => {
  await show();
  open.mockResolvedValueOnce("C:\\data\\backups");
  io.chooseCopyFolder.mockReset().mockRejectedValueOnce(new Error("Vellum keeps its copies there already. Choose another folder."));
  await press("Choose folder…");
  expect(host.querySelector("[role=alert]")!.textContent).toBe("Vellum keeps its copies there already. Choose another folder.");
});

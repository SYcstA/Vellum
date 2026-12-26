import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useAppStore } from "../store/useAppStore";
import { useDailyCopy } from "./useDailyCopy";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const dailyCopy = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("../store/backupIO", () => ({ dailyCopy }));

it("copies the data some time after the start, and looks again every hour, as Vellum can run for days", () => {
  vi.useFakeTimers();
  const root = createRoot(document.createElement("div"));
  const Main = () => { useDailyCopy(); return null; };
  useAppStore.setState({ loaded: false });
  act(() => root.render(createElement(Main)));
  vi.advanceTimersByTime(7_200_000);
  expect(dailyCopy).not.toHaveBeenCalled(); // not read: there is nothing to copy
  act(() => useAppStore.setState({ loaded: true }));
  vi.advanceTimersByTime(9_999);
  expect(dailyCopy).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(dailyCopy).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(3_600_000);
  expect(dailyCopy).toHaveBeenCalledTimes(2);
  act(() => root.unmount());
  vi.advanceTimersByTime(7_200_000);
  expect(dailyCopy).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});

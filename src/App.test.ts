import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string) => cmd === "launched_for_reminder", convertFileSrc: (p: string) => p }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ show: async () => { calls.push("show"); }, setFocus: async () => {} }) }));
vi.mock("./store/db", async (original) => ({ ...(await original<object>()), initSchema: async () => {}, markSeeded: async () => {} }));
vi.mock("./utils/window", () => ({ placeDashboard: async () => { calls.push("place"); }, settleDashboard: async () => {}, useWindowBoundaryGuard: () => {} }));
vi.mock("./utils/useDisplayMode", () => ({ useDisplayMode: () => ({ dashboard: false, notice: "" }) }));
vi.mock("./utils/useDeadlineReminders", () => ({ useDeadlineReminders: () => {} }));
vi.mock("./utils/useFocusTimer", () => ({ useFocusTimer: () => {} }));
vi.mock("./utils/useMiniSync", () => ({ useMiniSync: () => {} }));
vi.mock("./utils/useNoteHotkeys", () => ({ useNoteHotkeys: () => {} }));
vi.mock("./utils/useSoundSync", () => ({ useSoundSync: () => {} }));

import App from "./App";
import { useAppStore } from "./store/useAppStore";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("has the Dashboard in place, but hidden, when the reminder task started it: a second launch only shows it", async () => {
  localStorage.setItem("vellum_first_open", "false");
  useAppStore.setState({ loadData: async () => {} });
  const root = createRoot(document.createElement("div"));
  await act(async () => { root.render(createElement(App)); });
  await vi.waitFor(() => expect(calls).toEqual(["place"]), 5000);
  await new Promise((r) => setTimeout(r, 50));
  expect(calls).toEqual(["place"]);
  act(() => root.unmount());
});

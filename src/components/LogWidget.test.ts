import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { useAppStore } from "../store/useAppStore";
import LogWidget from "./LogWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("a new entry leaves the rows of that day in place, so a list scrolled down does not jump", () => {
  const entry = (id: number) => ({ id, actionType: "NOTE_EDITED", detail: `Edited ${id}`, timestamp: `2026-12-17 09:0${id}:00` });
  useAppStore.setState({ logs: [entry(2), entry(1)], refreshLogs: async () => {} } as never);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(createElement(LogWidget)));
  const row = () => [...host.querySelectorAll("li")].find((li) => li.textContent!.includes("Edited 1"));
  const before = row();
  act(() => useAppStore.setState({ logs: [entry(3), entry(2), entry(1)] } as never));
  expect(host.querySelectorAll("li")).toHaveLength(3);
  expect(row()).toBe(before);
  act(() => root.unmount());
  host.remove();
});

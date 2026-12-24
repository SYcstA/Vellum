import { act, createElement, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const seen = vi.hoisted(() => [] as string[]);
const destroy = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("./store/shared", async (original) => ({ ...(await original<object>()), floating: "todo" }));
vi.mock("./utils/floatWindows", () => ({ widgetReady: async (name: string) => { seen.push(`ready ${name}`); } }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ destroy, title: async () => "Vellum - To-Do" }) }));
vi.mock("./components/ToDoWidget", () => ({
  default: () => {
    useEffect(() => { seen.push("content"); return () => { seen.push("saved"); }; }, []);
    return createElement("p", { onBlur: () => { seen.push("left the field"); } }, "rows", createElement("input"));
  },
}));

import { useAppStore } from "./store/useAppStore";
import FloatingWidget from "./FloatingWidget";

it("reports its content, passes the notes hotkeys on, and tidies up before the window goes", async () => {
  const main = new EventTarget();
  const add = vi.spyOn(main, "addEventListener"), remove = vi.spyOn(main, "removeEventListener");
  Object.defineProperty(window, "opener", { configurable: true, value: main });
  useAppStore.setState({ isNotesOpen: true });
  const div = document.body.appendChild(document.createElement("div"));
  await act(async () => createRoot(div).render(createElement(Suspense, { fallback: null }, createElement(FloatingWidget))));
  await act(async () => { await vi.waitFor(() => expect(div.textContent).toBe("rows")); });
  expect(seen).toEqual(["content", "ready todo"]);
  expect(document.title).toBe("Vellum - To-Do");

  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "n", code: "KeyN", ctrlKey: true })); });
  expect(useAppStore.getState().pendingNoteAction).toBe("new");

  // A title being edited is saved when its field loses the focus.
  act(() => div.querySelector("input")!.focus());
  // Not in act(): the main window destroys this one right after the event.
  window.dispatchEvent(new Event("vellum-close"));
  expect(seen).toEqual(["content", "ready todo", "left the field", "saved"]);
  // One listener left on the main window would keep this page in memory.
  expect(add.mock.calls.map((c) => c[0])).toEqual(["pagehide"]);
  expect(remove.mock.calls.map((c) => c.slice(0, 2))).toEqual(add.mock.calls.map((c) => c.slice(0, 2)));
  expect(destroy).not.toHaveBeenCalled();
});

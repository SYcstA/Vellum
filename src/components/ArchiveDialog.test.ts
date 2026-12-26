import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../store/useAppStore";
import ToDoWidget from "./ToDoWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never; // not in jsdom
const setNoteArchived = vi.fn(async () => {});
let host: HTMLDivElement;
let root: Root;
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const press = (name: string) => act(async () => { [...dialog()!.querySelectorAll("button")].find((b) => b.textContent === name)!.click(); });
const askEveryTime = () => act(async () => { dialog()!.querySelector<HTMLInputElement>("input[type=checkbox]")!.click(); });
const state = () => useAppStore.getState();

beforeEach(async () => {
  setNoteArchived.mockClear();
  useAppStore.setState({
    tasks: [{ id: "t1", text: "Book the train", tags: ["Travel"], completed: true }], noteTaskLinks: [{ noteId: "n1", taskId: "t1" }, { noteId: "n2", taskId: "t1" }],
    notes: [{ id: "n1", title: "Trip", text: "" }, { id: "n2", title: "Packing", text: "" }], isToDoOpen: true, notesDone: "ask", askArchive: ["n1"], setNoteArchived,
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(createElement(ToDoWidget)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it("names the note and archives it", async () => {
  expect(dialog()!.textContent).toContain("Trip");
  await press("Archive");
  expect(setNoteArchived.mock.calls).toEqual([["n1", true, "todo"]]);
  expect([dialog(), state().askArchive, state().notesDone]).toEqual([null, [], "ask"]);
});

it("asks once for several notes", async () => {
  await act(async () => useAppStore.setState({ askArchive: ["n1", "n2"] }));
  expect(dialog()!.textContent).toContain("Packing");
  await press("Archive");
  expect(setNoteArchived.mock.calls).toEqual([["n1", true, "todo"], ["n2", true, "todo"]]);
});

it("without Ask every time the answer holds from now on", async () => {
  await askEveryTime();
  expect(dialog()!.textContent).toContain("Settings");
  await press("Archive");
  expect(state().notesDone).toBe("archive");
  await act(async () => useAppStore.setState({ notesDone: "ask", askArchive: ["n1"] }));
  await askEveryTime();
  await press("Keep");
  expect([state().notesDone, setNoteArchived.mock.calls.length]).toEqual(["keep", 1]);
});

it("Escape changes nothing, not even the choice", async () => {
  await askEveryTime();
  await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect([dialog(), state().notesDone, setNoteArchived.mock.calls.length]).toEqual([null, "ask", 0]);
});

it("gives the keyboard back to the list, as the ticked box has moved", async () => {
  await act(async () => useAppStore.setState((s) => ({ tasks: [{ id: "t9", text: "Next", tags: ["Travel"], completed: false }, ...s.tasks] })));
  await press("Keep");
  expect(document.activeElement!.getAttribute("aria-label")).toBe("Next");
});

it("does not ask any more once a task is open again or the note is gone", async () => {
  await act(async () => useAppStore.setState((s) => ({ tasks: s.tasks.map((t) => ({ ...t, completed: false })) })));
  expect(dialog()).toBeNull();
  await act(async () => useAppStore.setState((s) => ({ tasks: s.tasks.map((t) => ({ ...t, completed: true })), notes: [] })));
  expect(dialog()).toBeNull();
});

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../store/useAppStore";
import NotesWidget from "./NotesWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const type = vi.hoisted(() => ({ body: (_html: string) => {} }));
vi.mock("./RichTextEditor", () => ({ default: ({ onChange }: { onChange: (html: string) => void }) => { type.body = onChange; return "editor"; } }));
vi.mock("./WidgetFrame", () => ({ default: ({ children }: { children: unknown }) => children }));

Element.prototype.scrollIntoView = () => {}; // not in jsdom
const saveNoteContent = vi.fn(async () => {});
let host: HTMLDivElement;
let root: Root;
const open = (highlightedNoteId: string | null) => act(async () => useAppStore.setState({ highlightedNoteId }));

beforeEach(async () => {
  vi.clearAllMocks();
  useAppStore.setState({ notes: [{ id: "n1", title: "One", text: "a" }, { id: "n2", title: "Two", text: "b" }], highlightedNoteId: "n1", saveNoteContent });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(createElement(NotesWidget)));
  await act(async () => { await vi.waitFor(() => expect(host.textContent).toContain("editor")); });
  vi.useFakeTimers();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

it("saves a note's text once, 600 ms after the last key", () => {
  act(() => type.body("<p>x</p>"));
  act(() => type.body("<p>xy</p>"));
  vi.advanceTimersByTime(599);
  expect(saveNoteContent).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  act(() => root.render(null));
  expect(saveNoteContent.mock.calls).toEqual([[1, "<p>xy</p>"]]);
});

it("saves the text at once when Notes closes sooner", () => {
  act(() => type.body("<p>x</p>"));
  act(() => root.render(null));
  expect(saveNoteContent.mock.calls).toEqual([[1, "<p>x</p>"]]);
  vi.advanceTimersByTime(600);
  expect(saveNoteContent).toHaveBeenCalledTimes(1);
});

it("saves it to the note it was typed in when another one is opened sooner", async () => {
  act(() => type.body("<p>x</p>"));
  await open("n2");
  expect(saveNoteContent.mock.calls).toEqual([[1, "<p>x</p>"]]);
});

it("drops the text when the notes were replaced, as its ID is another note now", () => {
  act(() => type.body("<p>x</p>"));
  act(() => useAppStore.setState((s) => ({ dataEpoch: s.dataEpoch + 1 })));
  vi.advanceTimersByTime(600);
  expect(saveNoteContent).not.toHaveBeenCalled();
});

it("drops the text of a deleted note", async () => {
  act(() => type.body("<p>x</p>"));
  await act(async () => useAppStore.setState({ notes: [{ id: "n2", title: "Two", text: "b" }], highlightedNoteId: null }));
  vi.advanceTimersByTime(600);
  expect(saveNoteContent).not.toHaveBeenCalled();
});

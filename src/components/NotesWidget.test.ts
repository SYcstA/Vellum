import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "../store/useAppStore";
import { loadDraft } from "../utils/draft";
import NotesWidget from "./NotesWidget";
import { quitApp } from "./QuitModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const type = vi.hoisted(() => ({ body: (_html: string) => {}, value: "" }));
const invoke = vi.hoisted(() => vi.fn(async (_cmd: string) => null));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/plugin-window-state", () => ({ saveWindowState: vi.fn(async () => {}), StateFlags: {} }));
vi.mock("./RichTextEditor", () => ({ default: ({ value, onChange }: { value: string; onChange: (html: string) => void }) => { Object.assign(type, { body: onChange, value }); return "editor"; } }));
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
  localStorage.clear();
  vi.useRealTimers();
});

it("saves a note's text once, 600 ms after the last key", () => {
  act(() => type.body("<p>x</p>"));
  act(() => type.body("<p>xy</p>"));
  vi.advanceTimersByTime(599);
  expect(saveNoteContent).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(saveNoteContent.mock.calls).toEqual([[1, "<p>xy</p>"]]); // before Notes closes, which saves too
  act(() => root.render(null));
  expect(saveNoteContent).toHaveBeenCalledTimes(1);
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

it("keeps the last letters of a note that is deleted, for Undo", async () => {
  const deleted: string[] = [];
  const deleteNoteById = async () => { deleted.push(`after ${saveNoteContent.mock.calls.length} save`); };
  await act(async () => useAppStore.setState({ deleteNoteById }));
  act(() => type.body("<p>x</p>"));
  await act(async () => named("Delete One").click());
  expect([deleted, saveNoteContent.mock.calls]).toEqual([["after 1 save"], [[1, "<p>x</p>"]]]);
});

it.each([[0, "typed"], [600, "being saved"]])("quits only after the text is stored: %i ms after the last key it is %s", async (ms) => {
  let stored = () => {};
  saveNoteContent.mockImplementationOnce(() => new Promise<void>((resolve) => { stored = resolve; }));
  act(() => type.body("<p>x</p>"));
  vi.advanceTimersByTime(ms);
  const quit = quitApp();
  await vi.advanceTimersByTimeAsync(0);
  expect(saveNoteContent.mock.calls).toEqual([[1, "<p>x</p>"]]);
  expect(invoke).not.toHaveBeenCalled();
  stored();
  await quit;
  expect(invoke.mock.calls).toEqual([["kill_app"]]);
});

const typeDraft = (value: string) => act(() => type.body(value));
/** What the form of a new note holds; null while it is closed. */
const form = () => (button("Cancel") ? type.value : null);
const row = (title: string) => [...host.querySelectorAll<HTMLElement>(".truncate")].find((el) => el.textContent === title)!.parentElement!;
const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === text)!;
const editorOf = () => host.querySelector<HTMLInputElement>("input[placeholder='Note title']")?.value;

it("saves a new note with only a title as an empty note", async () => {
  const addNote = vi.fn(async () => "n9");
  await act(async () => useAppStore.setState({ addNote, pendingNoteAction: "new" }));
  const title = host.querySelector<HTMLInputElement>("input[placeholder='Note title']")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(title, "Groceries");
  act(() => { title.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => button("Save").click());
  expect(addNote.mock.calls).toEqual([["Groceries", ""]]);
});

it("keeps the form and the draft of a new note that could not be saved", async () => {
  localStorage.clear();
  const addNote = vi.fn(async () => false as const);
  await act(async () => useAppStore.setState({ addNote, pendingNoteAction: "new" }));
  typeDraft("draft");
  vi.advanceTimersByTime(600);
  await act(async () => button("Save").click());
  expect(addNote).toHaveBeenCalledTimes(1);
  expect([form(), loadDraft()?.content]).toEqual(["draft", "draft"]);
});

it("adds a new note once, also when Save is pressed again before it is stored", async () => {
  let stored = (_id: string | false) => {};
  const addNote = vi.fn(() => new Promise<string | false>((resolve) => { stored = resolve; }));
  await act(async () => useAppStore.setState({ addNote, pendingNoteAction: "new" }));
  typeDraft("draft");
  await act(async () => { button("Save").click(); button("Save").click(); });
  expect(addNote).toHaveBeenCalledTimes(1);
  await act(async () => stored(false)); // it failed: Save works again
  await act(async () => button("Save").click());
  expect(addNote).toHaveBeenCalledTimes(2);
  await act(async () => stored("n9"));
});

it("a Factory Reset does not bring back the draft of a form that is open", async () => {
  act(() => useAppStore.setState({ pendingNoteAction: "new" }));
  typeDraft("draft");
  localStorage.clear(); // as the reset does
  await act(async () => useAppStore.setState((s) => ({ dataEpoch: s.dataEpoch + 1 })));
  expect(loadDraft()).toBeNull();
});

it("opens a new note after Save, marked and scrolled to, also when the search would hide it", async () => {
  const addNote = vi.fn(async (title: string, text: string) => { useAppStore.setState((s) => ({ notes: [...s.notes, { id: "n9", title, text }] })); return "n9"; });
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  localStorage.clear();
  const search = host.querySelector<HTMLInputElement>("input[placeholder^='Search notes']")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "one");
  act(() => { search.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => useAppStore.setState({ addNote, pendingNoteAction: "new" }));
  typeDraft("<p>Milk</p>");
  vi.advanceTimersByTime(600);
  scroll.mockClear();
  await act(async () => button("Save").click());
  await act(async () => { await vi.advanceTimersByTimeAsync(600); });
  expect(addNote.mock.calls).toEqual([["Untitled", "<p>Milk</p>"]]);
  expect([form(), editorOf(), type.value, loadDraft(), search.value]).toEqual([null, "Untitled", "<p>Milk</p>", null, ""]);
  expect(host.querySelector("[aria-current]")!.textContent).toBe("Untitled");
  expect(scroll.mock.contexts.map((e) => (e as Element).textContent)).toEqual(["Untitled"]);
  expect(document.activeElement).toBe(host.querySelector("[aria-current]"));
  scroll.mockRestore();
});

it("starts a new note in its title, with an editor of its own, while another note is open", async () => {
  localStorage.clear();
  const before = host.querySelector("input[placeholder='Note title']");
  await act(async () => button("+ New Note").click());
  const title = host.querySelector("input[placeholder='Note title']");
  expect([title === before, document.activeElement === title, form()]).toEqual([false, true, ""]);
});

it("opens the draft an older version stored as plain text, letter for letter", async () => {
  act(() => root.render(null));
  localStorage.setItem("vellum_note_draft", JSON.stringify({ title: "Old", content: "a <b> & c\nd" }));
  await act(async () => root.render(createElement(NotesWidget)));
  expect([form(), editorOf()]).toEqual(["a &lt;b&gt; &amp; c<br>d", "Old"]);
});

it("says so when a new note is too large to be kept as a draft", () => {
  localStorage.clear();
  act(() => useAppStore.setState({ pendingNoteAction: "new" }));
  const told = () => host.querySelector("[role=alert]")?.textContent;
  typeDraft(`<p>Trip</p><img src="data:image/png;base64,${"A".repeat(2_000_000)}">`);
  act(() => { vi.advanceTimersByTime(600); });
  expect([told(), loadDraft()?.content]).toEqual(["Too large for a draft. Save the note to keep its pictures.", "<p>Trip</p>"]);
  typeDraft("<p>Trip</p>");
  act(() => { vi.advanceTimersByTime(600); });
  expect(told()).toBeUndefined();
});

describe("an unsaved new note", () => {
  beforeEach(() => { localStorage.clear(); act(() => useAppStore.setState({ pendingNoteAction: "new" })); typeDraft("draft"); });

  it("makes way for a note from the list, and comes back with Continue draft", async () => {
    await act(async () => row("Two").click());
    expect(form()).toBeNull();
    expect(editorOf()).toBe("Two");
    expect(document.body.textContent).not.toContain("Unsaved new note");
    expect(loadDraft()).toMatchObject({ content: "draft" });
    act(() => button("Continue draft").click());
    expect(button("+ New Note")).toBeDefined();
    expect(form()).toBe("draft");
  });

  it("makes way for a note opened from To-Do, also when Notes was closed", async () => {
    await act(async () => useAppStore.setState({ isNotesOpen: true }));
    await act(async () => useAppStore.getState().openNotesWithHighlight("n2"));
    expect([form(), editorOf()]).toEqual([null, "Two"]);
    act(() => button("Continue draft").click());
    act(() => root.render(null));
    await act(async () => useAppStore.getState().openNotesWithHighlight("n1"));
    await act(async () => root.render(createElement(NotesWidget)));
    expect([form(), editorOf()]).toEqual([null, "One"]);
    act(() => button("Continue draft").click());
    expect(form()).toBe("draft");
  });

  it("does not cover the note that was open when Notes opens again", async () => {
    await act(async () => row("Two").click());
    act(() => root.render(null));
    await act(async () => root.render(createElement(NotesWidget)));
    expect([form(), editorOf()]).toEqual([null, "Two"]);
    act(() => button("Continue draft").click());
    expect(form()).toBe("draft");
  });

  it("is still asked about on Cancel, and gone after Discard", async () => {
    act(() => button("Cancel").click());
    expect(document.body.textContent).toContain("Unsaved new note");
    await act(async () => button("Discard").click());
    expect(loadDraft()).toBeNull();
    act(() => button("+ New Note").click());
    expect(form()).toBe("");
  });
});

it("keeps the draft of a new note typed right before quitting", async () => {
  localStorage.clear();
  act(() => useAppStore.setState({ pendingNoteAction: "new" }));
  typeDraft("draft");
  await act(async () => quitApp());
  expect(loadDraft()).toEqual({ title: "", content: "draft" });
});

it("opens a note from the list with the keyboard: Enter and Space", async () => {
  const press = (key: string, title: string) => act(async () => { row(title).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
  await press("Enter", "Two");
  expect(editorOf()).toBe("Two");
  await press(" ", "One");
  expect(editorOf()).toBe("One");
  await press("Enter", "Two");
  const search = host.querySelector<HTMLInputElement>("input[placeholder^='Search notes']")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "one");
  act(() => { search.dispatchEvent(new Event("input", { bubbles: true })); });
  await press(" ", "One");
  expect(editorOf()).toBe("One");
});

it("leaves the title alone after Escape", async () => {
  const editNoteTitle = vi.fn(async () => {});
  act(() => useAppStore.setState({ editNoteTitle }));
  const title = host.querySelector<HTMLInputElement>("input[placeholder='Note title']")!;
  act(() => title.focus());
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(title, "Other");
  act(() => { title.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(title.value).toBe("Other");
  act(() => { title.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await act(async () => title.blur());
  expect([title.value, editNoteTitle.mock.calls]).toEqual(["One", []]);
});

const named = (name: string) => host.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;

it("moves notes by a handle like the one of To-Do; a click on it opens the note", async () => {
  // From a <button> the drag library starts no drag, neither by mouse nor by keyboard.
  const handle = named("Move Two");
  expect([handle.closest("button"), handle.tabIndex, handle.title]).toEqual([null, 0, "Drag to reorder"]);
  expect(row("Two").hasAttribute("data-rfd-drag-handle-draggable-id")).toBe(false);
  await act(async () => handle.click());
  expect(editorOf()).toBe("Two");
});

it("does not draw the list again for a key typed in a note or in the new one", async () => {
  let drawn = 0;
  const two = { id: "n2", text: "b", get title() { drawn++; return "Two"; } };
  await act(async () => useAppStore.setState((s) => ({ notes: [s.notes[0], two] })));
  expect(drawn).toBeGreaterThan(0);
  drawn = 0;
  act(() => type.body("<p>x</p>"));
  expect(drawn).toBe(0);
  act(() => useAppStore.setState({ pendingNoteAction: "new" }));
  drawn = 0;
  typeDraft("draft");
  expect(drawn).toBe(0);
  act(() => named("Move Two").click());
  expect([editorOf(), loadDraft()?.content]).toEqual(["Two", "draft"]);
});

it("deletes a note without a question and goes on with the next row, also after the last one and when none is left", async () => {
  const deleteNoteById = vi.fn(async (id: string) => { useAppStore.setState((s) => ({ notes: s.notes.filter((n) => n.id !== id) })); });
  await act(async () => useAppStore.setState({ deleteNoteById, notes: ["One", "Two", "Three"].map((title, i) => ({ id: `n${i + 1}`, title, text: "" })) }));
  const remove = async (title: string, detail = 0) => {
    await act(async () => { named(`Delete ${title}`).dispatchEvent(new MouseEvent("click", { bubbles: true, detail })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    return document.activeElement!.textContent;
  };
  expect(await remove("Two", 1)).toBe("Three");
  // The second click of a double click hits the row that moved up.
  await remove("Three", 2);
  expect(deleteNoteById).toHaveBeenCalledTimes(1);
  expect(document.querySelector("[role=dialog]")).toBeNull();
  expect(await remove("Three")).toBe("One");
  expect(await remove("One")).toBe("+ New Note");
});

describe("the width of the list", () => {
  const KEY = "vellum_notes_list_width";
  const list = () => host.querySelector<HTMLElement>("[class*='@container']")!;
  const line = () => host.querySelector<HTMLElement>("[title='Drag to resize']")!;
  const again = async () => { act(() => root.render(null)); await act(async () => root.render(createElement(NotesWidget))); };
  const mouse = (on: EventTarget, kind: string, clientX: number) => act(() => { on.dispatchEvent(new MouseEvent(kind, { bubbles: true, clientX })); });

  it("is a quarter of the window, 140 to 220 px, and is kept only once it was dragged", async () => {
    expect([list().style.width, localStorage.getItem(KEY)]).toEqual(["clamp(140px, 25%, 220px)", null]);
    Object.defineProperty(list(), "offsetWidth", { value: 200 });
    mouse(line(), "mousedown", 200);
    mouse(window, "mousemove", 240);
    mouse(window, "mouseup", 240);
    expect(list().style.width).toBe("240px");
    await again();
    expect(list().style.width).toBe("240px");
  });

  it("is changed with the arrows on the line beside it, within the limits of the mouse", () => {
    Object.defineProperty(list(), "offsetWidth", { configurable: true, get: () => parseInt(list().style.width, 10) || 200 });
    const press = (key: string, times = 1, more = {}) => { for (let i = 0; i < times; i++) act(() => { line().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more })); }); };
    expect([line().getAttribute("role"), line().tabIndex, line().getAttribute("aria-orientation")]).toEqual(["separator", 0, "vertical"]);
    act(() => line().focus());
    expect(line().getAttribute("aria-valuenow")).toBe("200");
    press("ArrowRight", 2);
    expect([list().style.width, line().getAttribute("aria-valuenow"), localStorage.getItem(KEY)]).toEqual(["220px", "220", "220px"]);
    press("ArrowRight", 1, { ctrlKey: true });
    expect(list().style.width).toBe("220px");
    press("ArrowRight", 40);
    expect(list().style.width).toBe("400px");
    press("ArrowLeft", 40);
    expect(list().style.width).toBe("90px");
  });

  it("takes the 140 that older versions stored by themselves for none, and any other for dragged", async () => {
    localStorage.setItem(KEY, "140");
    await again();
    expect(list().style.width).toBe("clamp(140px, 25%, 220px)");
    localStorage.setItem(KEY, "180");
    await again();
    expect(list().style.width).toBe("180px");
  });
});

describe("the archive", () => {
  beforeEach(() => setNoteArchived.mockClear());
  const setNoteArchived = vi.fn(async (id: string, archived: boolean) => {
    useAppStore.setState((s) => ({ notes: s.notes.map((n) => (n.id === id ? { ...n, archived } : n)) }));
  });
  const section = () => [...host.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Archived ("));
  const names = () => [...host.querySelectorAll<HTMLElement>("[role=button] .truncate")].map((e) => e.textContent);
  beforeEach(() => act(() => useAppStore.setState({ setNoteArchived })));

  it("takes a note out of the list, and gives it back", async () => {
    expect(section()).toBeUndefined();
    await act(async () => named("Archive Two").click());
    expect([names(), section()!.textContent, section()!.getAttribute("aria-expanded")]).toEqual([["One"], "Archived (1)", "false"]);
    act(() => section()!.click());
    expect(names()).toEqual(["One", "Two"]);
    expect(host.querySelector("[aria-label='Move Two']")).toBeNull();
    await act(async () => named("Restore Two").click());
    expect([names(), section()]).toEqual([["One", "Two"], undefined]);
  });

  it("shows the note that is open, also when a task opens it", async () => {
    await act(async () => named("Archive One").click());
    expect([names(), editorOf()]).toEqual([["Two", "One"], "One"]);
  });

  it("scrolls to an archived note that a task opens", async () => {
    await act(async () => named("Archive Two").click());
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    await act(async () => useAppStore.getState().openNotesWithHighlight("n2"));
    expect(scroll.mock.contexts.map((e) => (e as Element).textContent)).toEqual(["Two"]);
    // Not again when the archive is closed and opened by hand.
    act(() => section()!.click());
    act(() => section()!.click());
    expect(scroll).toHaveBeenCalledTimes(1);
    scroll.mockRestore();
  });

  it("a double click archives one note, not the one that moves up too", async () => {
    await act(async () => { named("Archive One").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })); });
    await act(async () => { named("Archive Two").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 })); });
    expect(setNoteArchived.mock.calls).toEqual([["n1", true]]);
  });

  it("the keyboard goes on to the next note", async () => {
    named("Archive One").focus();
    await act(async () => named("Archive One").click());
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(document.activeElement!.textContent).toBe("Two");
  });

  it("is searched too", async () => {
    await act(async () => named("Archive Two").click());
    const search = host.querySelector<HTMLInputElement>("input[placeholder^='Search notes']")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "two");
    act(() => { search.dispatchEvent(new Event("input", { bubbles: true })); });
    expect([host.textContent!.includes("No match."), section()!.textContent, names()]).toEqual([false, "Archived (1)", ["Two"]]);
  });
});

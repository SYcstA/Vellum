import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshSqlite } from "../store/testSqlite";
import { initSchema } from "../store/db";
import { useAppStore } from "../store/useAppStore";
import NotesWidget from "./NotesWidget";
import ToDoWidget from "./ToDoWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("@tauri-apps/plugin-sql", async () => (await import("../store/testSqlite")).pluginSql);
vi.mock("./RichTextEditor", () => ({ default: () => "editor" }));
vi.mock("./WidgetFrame", () => ({ default: ({ children }: { children: unknown }) => children }));

const scrolled: string[] = [];
Element.prototype.scrollIntoView = function () { scrolled.push(this.getAttribute("data-task") ?? ""); };
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const s = () => useAppStore.getState();
let host: HTMLDivElement;
let root: Root;
const name = (e: Element) => e.getAttribute("aria-label") ?? e.textContent!;
const names = (selector = "button") => [...document.querySelectorAll(selector)].map(name);
const find = (label: string) => {
  const found = [...document.querySelectorAll<HTMLElement>("button, input, p")].find((e) => name(e) === label);
  expect(found, `"${label}" among ${names()}`).toBeDefined();
  return found!;
};
const press = (label: string) => act(async () => { const e = find(label); e.focus(); e.click(); });
const popup = () => document.querySelector<HTMLElement>("[role=dialog]");
/** The rows of the open list, as they are read out, with their state. */
const rows = () => [...popup()!.querySelectorAll("label")].map((l) => {
  const box = l.querySelector("input")!;
  return `${box.indeterminate ? "part" : box.checked ? "on" : "off"} ${[...l.querySelectorAll("span")].filter((e) => !e.children.length).map((e) => e.textContent).filter(Boolean).join(" | ")}`;
});
const row = (text: string) => act(async () => { const l = [...popup()!.querySelectorAll("label")].find((e) => e.textContent!.includes(text)); expect(l, text).toBeDefined(); l!.querySelector("input")!.click(); });
const type = (value: string) => act(async () => {
  const field = popup()!.querySelector<HTMLInputElement>("input[type=text]")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const key = (k: string, shiftKey = false) => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true, cancelable: true })); });
const show = (widget: typeof NotesWidget) => act(async () => root.render(createElement(widget)));

beforeEach(async () => {
  freshSqlite();
  await initSchema();
  scrolled.length = 0;
  useAppStore.setState({ tasks: [], notes: [], logs: [], noteTaskLinks: [], tags: [], activeCategoryFilter: "", activeDateFilter: "", shownTask: null, isToDoOpen: false, isNotesOpen: true });
  await s().addTask("Pay rent", ["Home"]);
  await s().addTask("Buy paint", ["Home"]);
  await s().addTask("Write chapter", ["Thesis"]);
  await s().addNote("Moving", "x");
  await s().addNote("Colours", "x");
  await s().toggleTask(1, false);
  await s().addCategoryAction("Empty");
  s().setHighlightedNoteId("n1");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

describe("under the title of a note", () => {
  it("there is only + Link without links", async () => {
    await show(NotesWidget);
    expect(names().filter((n) => /link/i.test(n))).toEqual(["+ Link"]);
  });

  it("the linked tasks stand open ones first, and one press opens one in To-Do", async () => {
    await s().linkNote("n1", "t1");
    await s().linkNote("n1", "t3");
    await show(NotesWidget);
    expect(names().filter((n) => n.startsWith("Open "))).toEqual(["Open Write chapter", "Open Pay rent (done)"]);
    await press("Open Pay rent (done)");
    expect(s()).toMatchObject({ isToDoOpen: true, raised: { name: "todo" }, shownTask: { id: "t1" } });
  });

  it("one can be unlinked, and the keyboard goes on from + Link", async () => {
    await s().linkNote("n1", "t1");
    await show(NotesWidget);
    await press("Unlink Pay rent");
    expect(s().noteTaskLinks).toEqual([]);
    expect(name(document.activeElement!)).toBe("+ Link");
  });
});

describe("with more links than fit in one line", () => {
  /** Two of 100 px and a gap of 4 fit in a row; jsdom lays nothing out itself. */
  const at = (e: Element) => [...e.parentElement!.children].indexOf(e);
  const layout = { offsetTop: (e: Element) => Math.floor(at(e) / 2) * 28, offsetLeft: (e: Element) => 50 + (at(e) % 2) * 104, offsetWidth: () => 100 };
  beforeEach(() => { for (const [k, f] of Object.entries(layout)) vi.spyOn(HTMLElement.prototype, k as "offsetTop", "get").mockImplementation(function (this: HTMLElement) { return f(this); }); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("the rest is behind +1 more, right after the last one that is seen", async () => {
    for (const t of ["t1", "t2", "t3"]) await s().linkNote("n1", t);
    await show(NotesWidget);
    const more = find("+1 more"), line = more.previousElementSibling as HTMLElement;
    expect([...line.children].map((e) => e.className.includes("invisible"))).toEqual([false, false, true]);
    expect(line.style.maxWidth).toBe("205px");
    await press("+1 more");
    expect(popup()!.textContent).toBe("Linked tasks (3)Buy paintWrite chapterPay rent");
    await press("Unlink Pay rent");
    expect([names().includes("+1 more"), line.style.maxWidth]).toEqual([false, ""]);
  });
});

describe("the + Link list of a note", () => {
  beforeEach(async () => { await show(NotesWidget); await press("+ Link"); });

  it("holds open tasks, finished ones and tags, and says what a tag does", () => {
    expect(rows()).toEqual([
      "off Buy paint | Home", "off Write chapter | Thesis", `off Pay rent | ${s().tasks.find((t) => t.id === "t1")!.completionDate}`,
      "off All tasks tagged Empty | No tasks yet", "off All tasks tagged Home | 2 tasks, 1 done, plus any added later", "off All tasks tagged Thesis | 1 task, plus any added later",
    ]);
    expect([...popup()!.querySelectorAll("input[type=checkbox]")].filter((e) => (e as HTMLInputElement).disabled)).toHaveLength(1);
  });

  it("links and unlinks at once and stays open", async () => {
    await row("Buy paint");
    expect(s().noteTaskLinks).toEqual([{ noteId: "n1", taskId: "t2" }]);
    expect(rows().filter((r) => /tagged Home|Buy/.test(r))).toEqual(["on Buy paint | Home", "part All tasks tagged Home | 1 of 2 tasks linked"]);
    await row("tagged Home");
    expect(s().noteTaskLinks.map((l) => l.taskId).sort()).toEqual(["t1", "t2"]);
    expect(rows().find((r) => r.includes("tagged Home"))).toBe("on All tasks tagged Home | 2 tasks, 1 done, plus any added later");
    await row("tagged Home");
    expect(s().noteTaskLinks).toEqual([]);
  });

  it("finds tasks by title and by tag, and tags", async () => {
    await type(" HOME");
    expect(rows().map((r) => r.split(" | ")[0])).toEqual(["off Buy paint", "off Pay rent", "off All tasks tagged Home"]);
    await type("nothing like it");
    expect([rows(), popup()!.textContent]).toEqual([[], "No match."]);
  });

  it("works with the keyboard: arrows through the rows, Enter links, Escape goes back", async () => {
    expect(document.activeElement).toBe(popup()!.querySelector("input[type=text]"));
    await key("ArrowDown"); await key("ArrowDown"); await key("ArrowUp"); await key("Enter");
    expect(s().noteTaskLinks).toEqual([{ noteId: "n1", taskId: "t2" }]);
    await key("Escape");
    expect([popup(), name(document.activeElement!)]).toEqual([null, "+ Link"]);
  });

  it("closes when something else is pressed, and + Link closes it too", async () => {
    await act(async () => { find("+ Link").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); find("+ Link").click(); });
    expect(popup()).toBeNull();
    await press("+ Link");
    act(() => { document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    expect(popup()).toBeNull();
  });
});

describe("a task in To-Do", () => {
  it("opens each linked note with one press", async () => {
    await s().linkNote("n1", "t2");
    await s().linkNote("n2", "t2");
    await show(ToDoWidget);
    await press("Open Colours");
    expect(s()).toMatchObject({ highlightedNoteId: "n2", raised: { name: "notes" } });
  });

  it("links notes in the same list", async () => {
    await show(ToDoWidget);
    await press("Link notes to Buy paint");
    expect(rows()).toEqual(["off Moving", "off Colours"]);
    await row("Colours");
    expect([rows(), s().noteTaskLinks]).toEqual([["off Moving", "on Colours"], [{ noteId: "n2", taskId: "t2" }]]);
    await key("Escape");
    expect([popup(), name(document.activeElement!)]).toEqual([null, "Link notes to Buy paint"]);
  });

  it("with several notes lists them on a press on its title", async () => {
    await s().linkNote("n1", "t2");
    await s().linkNote("n2", "t2");
    await show(ToDoWidget);
    await act(async () => { [...document.querySelectorAll<HTMLElement>(".task-title")].find((e) => e.textContent === "Buy paint")!.click(); });
    expect(popup()!.textContent).toBe("Linked notes (2)MovingColours");
    await act(async () => { popup()!.querySelector<HTMLElement>("[data-row]")!.click(); });
    expect([popup(), s().highlightedNoteId]).toEqual([null, "n1"]);
  });

  const marked = () => [...document.querySelectorAll("[data-marked]")].map((e) => e.getAttribute("data-task"));
  it("is shown and marked for a moment, whatever hid it", async () => {
    useAppStore.setState({ activeCategoryFilter: "Thesis", activeDateFilter: "2026-01-01" });
    await show(ToDoWidget);
    expect(document.querySelector("[data-task=t1]")).toBeNull();
    vi.useFakeTimers();
    await act(async () => s().openTask("t1", true));
    expect([marked(), scrolled, name(document.activeElement!)]).toEqual([["t1"], ["t1"], "Pay rent"]);
    expect(s()).toMatchObject({ activeCategoryFilter: "", activeDateFilter: "", shownTask: null });
    act(() => { vi.advanceTimersByTime(2500); });
    expect(marked()).toEqual([]);
  });

  it("is shown too when To-Do was closed, and a filter it passes stays", async () => {
    useAppStore.setState({ activeCategoryFilter: "Thesis" });
    s().openTask("t3");
    await show(ToDoWidget);
    expect([marked(), s().activeCategoryFilter, document.activeElement]).toEqual([["t3"], "Thesis", document.body]);
  });
});

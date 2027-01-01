import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "../store/useAppStore";
import ToDoWidget from "./ToDoWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never; // not in jsdom

let host: HTMLDivElement;
let root: Root;
const q = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === text || b.title === text)!;
const click = (text: string) => act(() => button(text).click());
const press = (el: Element, key: string, shiftKey = false) => {
  const e = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  act(() => { el.dispatchEvent(e); });
  return e;
};
const task = (text: string) => ({ id: "t1", text, tags: ["Work"], completed: false });

beforeEach(() => {
  useAppStore.setState({ tasks: [task("Old task")], tags: ["Work"], activeCategoryFilter: "", activeDateFilter: "", todoByDue: false, isToDoOpen: true, taskDraft: null });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root.render(createElement(ToDoWidget)));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it("closes a dialog about a task whose ID went to another one", () => {
  click("Edit task details");
  expect(q<HTMLInputElement>("[role=dialog] input").value).toBe("Old task");
  act(() => useAppStore.setState((s) => ({ tasks: [task("Imported task")], dataEpoch: s.dataEpoch + 1 })));
  expect(document.body.textContent).toContain("Imported task");
  expect(q("[role=dialog]")).toBeNull();
});

it("finishes a task with the mouse and with Enter", () => {
  const done: unknown[][] = [];
  act(() => useAppStore.setState({ toggleTask: async (...a: unknown[]) => { done.push(a); } } as never));
  const box = q<HTMLInputElement>("input[aria-label='Old task']");
  expect(box.checked).toBe(false);
  act(() => box.click());
  press(box, "Enter");
  expect(done).toEqual([[1, false], [1, false]]);
});

it("moves tasks by a handle the drag library accepts", () => {
  act(() => useAppStore.setState({ tasks: [task("Old task"), { ...task("Second"), id: "t2" }] }));
  // From a <button> or a field it starts no drag, neither by mouse nor by keyboard.
  const handle = q("[title='Drag to reorder']");
  expect(handle.closest("button, input")).toBeNull();
  expect(handle.tabIndex).toBe(0);
});

describe("a half-typed new task", () => {
  const title = () => q<HTMLInputElement>("[placeholder='Task title…']");
  const type = (el: HTMLInputElement, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const reopen = () => { act(() => root.render(null)); act(() => root.render(createElement(ToDoWidget))); };
  beforeEach(() => {
    click("New");
    type(title(), "Buy milk");
    type(q("[placeholder^='Tags']"), "Home");
  });

  it("is still there after a mode switch", () => {
    reopen();
    expect(title().value).toBe("Buy milk");
    expect(q<HTMLInputElement>("[placeholder^='Tags']").value).toBe("Home");
  });

  it("goes when To-Do itself is closed", () => {
    act(() => useAppStore.setState({ isToDoOpen: false }));
    reopen();
    expect(title()).toBeNull();
  });
});

it("says which tag has no tasks", () => {
  act(() => useAppStore.setState({ loaded: true, activeCategoryFilter: "Home" }));
  expect(host.textContent).toContain('No tasks tagged "Home".');
  });

it("the tag filter and the search share one line, so that more tasks are in sight", () => {
  const line = q("[placeholder='Search tasks…']").parentElement!;
  expect([line.contains(button("Filter by tag")), line.contains(button("Sort by deadline"))]).toEqual([true, true]);
});

describe("tag list", () => {
  const search = () => q<HTMLInputElement>("[title='Search or create tag']");
  const trigger = () => button("Filter by tag");
  beforeEach(() => { click("Filter by tag"); act(() => search().focus()); });

  it.each([["Escape", false], ["Tab", true]] as const)("%s closes it and goes back to its button", (key, shift) => {
    expect(press(search(), key, shift).defaultPrevented).toBe(true);
    expect(search()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("Tab on its last button goes on from its own button", () => {
    const last = button("Delete tag");
    expect(press(search(), "Tab").defaultPrevented).toBe(false);
    expect(search()).not.toBeNull();
    act(() => last.focus());
    // Left to the browser, which moves on from the button.
    expect(press(last, "Tab").defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(trigger());
    expect(search()).toBeNull();
  });

  it("Escape while renaming only stops renaming", () => {
    click("Rename tag");
    press(q("[placeholder='Rename tag']"), "Escape");
    expect(q("[placeholder='Rename tag']")).toBeNull();
    expect(search()).not.toBeNull();
  });
});

describe("Edit Task", () => {
  const title = () => q<HTMLInputElement>("[role=dialog] input");
  const type = (el: HTMLInputElement, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const edited: unknown[][] = [];
  beforeEach(() => {
    edited.length = 0;
    act(() => useAppStore.setState({ editTaskFully: async (...a: unknown[]) => { edited.push(a); return true; } } as never));
    act(() => button("Edit task details").focus());
    click("Edit task details");
  });

  it("Enter in the title saves", async () => {
    expect(document.activeElement).toBe(title());
    type(title(), "New name");
    await act(async () => { press(title(), "Enter"); });
    expect(edited).toEqual([[1, "New name", ["Work"], undefined, undefined, undefined]]);
    expect(title()).toBeNull();
  });

  it("Escape closes it, and the keyboard goes back to the button of the task", () => {
    type(title(), "New name");
    press(title(), "Escape");
    expect([title(), edited.length]).toEqual([null, 0]);
    expect(document.activeElement).toBe(button("Edit task details"));
  });

  const backdrop = () => q("[role=dialog]").parentElement!;
  const mouse = (el: Element, ...names: string[]) => act(() => names.forEach((n) => el.dispatchEvent(new MouseEvent(n, { bubbles: true }))));

  it("text selected past the edge of the dialog does not close it", () => {
    mouse(title(), "mousedown");
    mouse(backdrop(), "mouseup", "click");
    expect(title()).not.toBeNull();
  });

  it("a press beside it closes it, but not once something was changed", () => {
    type(title(), "New name");
    mouse(backdrop(), "mousedown", "mouseup", "click");
    expect(title().value).toBe("New name");
    type(title(), "Old task");
    mouse(backdrop(), "mousedown", "mouseup", "click");
    expect(title()).toBeNull();
  });

  it("Save stores everything that was changed", async () => {
    act(() => useAppStore.setState({ tasks: [{ ...task("Old task"), deadlineDate: "2099-05-10", reminderDate: "2099-05-09" }] }));
    press(title(), "Escape");
    click("Edit task details");
    const pick = (field: string, day: string) => {
      act(() => q(`[role=dialog] [aria-label^="${field}"]`).click());
      act(() => [...document.querySelectorAll("button")].find((b) => b.textContent === day)!.click());
    };
    type(title(), " New name ");
    type(q("[role=dialog] [placeholder^=Tags]"), "Work, Home, Work");
    pick("Deadline", "20");
    pick("Remind on", "12");
    act(() => {
      const repeat = q<HTMLSelectElement>("[role=dialog] select");
      repeat.value = "monthly";
      repeat.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => button("Save").click());
    expect(edited).toEqual([[1, "New name", ["Work", "Home"], "2099-05-20", "2099-05-12", "monthly:20"]]);
  });

  it("a reminder of long ago does not stop another change", async () => {
    act(() => useAppStore.setState({ tasks: [{ ...task("Old task"), reminderDate: "2020-01-05" }] }));
    press(title(), "Escape");
    click("Edit task details");
    type(title(), "New name");
    await act(async () => button("Save").click());
    expect(edited).toEqual([[1, "New name", ["Work"], undefined, "2020-01-05", undefined]]);
  });
});

describe("the name of a task", () => {
  const name = () => q(".task-title");
  const opened: string[] = [];
  const note = (id: string) => ({ id, title: id, text: "" });
  beforeEach(() => {
    vi.useFakeTimers();
    opened.length = 0;
    act(() => useAppStore.setState({ notes: [note("n1"), note("n2")], noteTaskLinks: [{ noteId: "n1", taskId: "t1" }], openNotesWithHighlight: (id: string) => { opened.push(id); } } as never));
  });
  afterEach(() => { vi.useRealTimers(); act(() => useAppStore.setState({ notes: [], noteTaskLinks: [] })); });
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  it("a click opens its one note, a double click only changes the name", () => {
    act(() => name().click());
    wait(1000);
    expect(opened).toEqual(["n1"]);
    act(() => name().click());
    wait(400); // a slow double click
    act(() => { name().click(); name().dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); });
    expect(q<HTMLInputElement>("[placeholder='Edit task']").value).toBe("Old task");
    wait(1000);
    expect(opened).toEqual(["n1"]);
  });

  it("promises notes only where there are some", () => {
    expect([name().title, name().classList.contains("cursor-pointer")]).toEqual(["Click for linked notes • Double-click to edit", true]);
    act(() => useAppStore.setState({ noteTaskLinks: [] }));
    expect([name().title, name().classList.contains("cursor-pointer")]).toEqual(["Double-click to edit", false]);
  });
});

describe.each(["New", "Edit task details"])("the tags field of %s", (way) => {
  const field = () => q<HTMLInputElement>("[placeholder^='Tags']");
  const type = (value: string, el = field()) => act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const offered = () => [...document.querySelectorAll("[role=option]")].map((e) => e.textContent);
  const saved: unknown[] = [];
  beforeEach(() => {
    saved.length = 0;
    const save = (at: number) => async (...a: unknown[]) => { saved.push(a[at]); return true; };
    act(() => useAppStore.setState({ tags: ["Home", "Hobby", "Urgent", "Work"], addTask: save(1), editTaskFully: save(2) } as never));
    click(way);
  });

  it("suggests for the tag that is being typed, and keeps the others", () => {
    type("Ho");
    expect(offered()).toEqual(["Home", "Hobby"]);
    type("Home, ho");
    expect(offered()).toEqual(["Hobby"]); // not the one that is there
    type("Home, urg");
    act(() => q("[role=option]").click());
    expect([field().value, offered(), document.activeElement]).toEqual(["Home, Urgent", [], field()]);
    expect(document.querySelector("datalist")).toBeNull();
  });

  it("the arrows and Enter pick one, and Escape only closes the list", () => {
    type("ho");
    expect(field().getAttribute("aria-expanded")).toBe("true");
    press(field(), "ArrowDown"); press(field(), "ArrowDown");
    expect(document.getElementById(field().getAttribute("aria-activedescendant")!)!.textContent).toBe("Hobby");
    press(field(), "Enter");
    expect([field().value, saved]).toEqual(["Hobby", []]);
    type("Hobby, ho");
    press(field(), "Escape");
    expect([offered(), field().value]).toEqual([[], "Hobby, ho"]);
  });

  it("Enter saves from there too", async () => {
    type("Write", q<HTMLInputElement>("[placeholder='Task title…']"));
    type("Home, New one");
    await act(async () => { press(field(), "Enter"); });
    expect(saved).toEqual([["Home", "New one"]]);
  });
});

describe("the New form", () => {
  const title = () => q<HTMLInputElement>("[placeholder='Task title…']");
  const tag = () => q<HTMLInputElement>("[placeholder^='Tags']");
  const type = (el: HTMLInputElement, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const filter = (activeCategoryFilter: string, activeDateFilter = "") => act(() => useAppStore.setState({ activeCategoryFilter, activeDateFilter }));
  const marked = () => q("[data-marked]")?.dataset.task;
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {};
    act(() => useAppStore.setState({
      // As the real one: under a number for now first, then under that of the database.
      addTask: async (text: string, tags: string[], deadlineDate?: string) => {
        useAppStore.setState((s) => ({ tasks: [...s.tasks, { id: "t2", text, tags, deadlineDate, completed: false }] }));
        await null;
        useAppStore.setState((s) => ({ tasks: s.tasks.map((t) => (t.id === "t2" ? { ...t, id: "t9" } : t)) }));
        return true;
      },
    } as never));
  });
  const add = async (name: string) => { type(title(), name); await act(async () => { press(title(), "Enter"); }); };

  it("starts with the tag and the day that are chosen, and the task stays in sight", async () => {
    filter("Home", "2099-05-20");
    click("New");
    expect(tag().value).toBe("Home");
    await add("Paint");
    expect(useAppStore.getState().tasks[1]).toMatchObject({ tags: ["Home"], deadlineDate: "2099-05-20" });
    expect([marked(), useAppStore.getState().activeCategoryFilter, useAppStore.getState().activeDateFilter]).toEqual(["t9", "Home", "2099-05-20"]);
    // Enter again opens the next one; it must not finish the task.
    expect(document.activeElement).toBe(button("New"));
  });

  it("a filter that hides the new task gives way", async () => {
    filter("Home");
    click("New");
    type(tag(), "Work");
    await add("Report");
    expect([marked(), useAppStore.getState().activeCategoryFilter]).toEqual(["t9", ""]);
  });

  it("follows the filter until something else is typed", () => {
    filter("Home");
    click("New"); click("Close");
    filter("Work");
    click("New");
    expect(tag().value).toBe("Work");
    type(tag(), "Own");
    click("Close");
    filter("Home");
    click("New");
    expect(tag().value).toBe("Own");
  });
});

describe("Completed", () => {
  const rows = () => [...document.querySelectorAll<HTMLElement>("[data-task]")].map((e) => e.dataset.task);
  const search = (value: string) => act(() => {
    const el = q<HTMLInputElement>("[placeholder='Search tasks…']");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  beforeEach(() => act(() => useAppStore.setState({ tasks: [task("Open report"), { ...task("Old report"), id: "t2", completed: true, completionDate: "2026-12-10" }] })));

  it("opens by itself when a search or a day finds nothing else", () => {
    search("report");
    expect(rows()).toEqual(["t1"]);
    search("old");
    expect([rows(), button("Completed (1)").getAttribute("aria-expanded")]).toEqual([["t2"], "true"]);
    search("");
    expect(rows()).toEqual(["t1"]);
    act(() => useAppStore.setState({ activeDateFilter: "2026-12-10" }));
    expect(rows()).toEqual(["t2"]);
  });

  it("stays closed when all tasks are done and nothing is asked for", () => {
    act(() => useAppStore.setState((s) => ({ tasks: s.tasks.slice(1) })));
    expect(rows()).toEqual([]);
  });
});

describe("days", () => {
  const at = (id: string, deadlineDate?: string, more = {}) => ({ ...task(id), id, deadlineDate, ...more });
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 17, 12) });
    act(() => root.render(null));
    act(() => useAppStore.setState({ loaded: true, tasks: [] }));
    act(() => root.render(createElement(ToDoWidget)));
  });
  afterEach(() => vi.useRealTimers());

  it("says how near a deadline is, and the whole date in the tooltip", () => {
    act(() => useAppStore.setState({ tasks: [at("a", "2026-12-16"), at("b", "2026-12-17"), at("c", "2026-12-22"), at("d", "2027-01-02")] }));
    const tags = ["a", "b", "c", "d"].map((id) => { const e = q(`[data-task=${id}] [title*=" 202"]`); return [e.textContent, e.title]; });
    expect(tags).toEqual([
      ["Yesterday · overdue", "Deadline: Wed 16 Dec 2026"],
      ["Today", "Deadline: Thu 17 Dec 2026"],
      ["Tue 22 Dec", "Deadline: Tue 22 Dec 2026"],
      ["Sat 2 Jan 2027", "Deadline: Sat 2 Jan 2027"],
    ]);
  });

  it("names the day a task was finished, and the chosen day, in the same way", () => {
    act(() => useAppStore.setState({ tasks: [at("a", "2026-12-14", { completed: true, completionDate: "2026-12-15" })], activeDateFilter: "2026-12-15" }));
    const e = q("[data-task=a] [title^='Completed late']");
    expect([e.textContent!.trim(), e.title]).toEqual(["Tue 15 Dec · late", "Completed late, Tue 15 Dec 2026"]);
    expect(host.textContent).toContain("Showing tasks for Tue 15 Dec 2026");
    act(() => useAppStore.setState({ tasks: [] }));
    expect(host.textContent).toContain("No tasks for Tue 15 Dec 2026.");
  });

  it("sorts by deadline when asked, without touching the order of the list", () => {
    const rows = () => [...document.querySelectorAll<HTMLElement>("[data-task]")].map((e) => e.dataset.task);
    const sorted = () => button("Sort by deadline").getAttribute("aria-pressed");
    const tasks = [at("none1"), at("later", "2027-01-02"), at("today1", "2026-12-17"), at("none2"), at("over", "2026-12-01"), at("today2", "2026-12-17")];
    act(() => useAppStore.setState({ tasks }));
    expect([sorted(), q("[title='Drag to reorder']") !== null]).toEqual(["false", true]);
    click("Sort by deadline");
    expect(rows()).toEqual(["over", "today1", "today2", "later", "none1", "none2"]);
    expect([sorted(), useAppStore.getState().todoByDue, q("[title='Drag to reorder']")]).toEqual(["true", true, null]);
    expect(useAppStore.getState().tasks).toBe(tasks);
    click("Sort by deadline");
    expect(rows()).toEqual(tasks.map((t) => t.id));
  });
});

describe("Delete task", () => {
  const ids = () => useAppStore.getState().tasks.map((t) => t.id);
  const at = (id: string, more = {}) => ({ ...task(id), id, ...more });
  const remove = (id: string, detail = 0) => act(() => { q(`[aria-label="Delete ${id}"]`).dispatchEvent(new MouseEvent("click", { bubbles: true, detail })); });
  const on = () => document.activeElement!.getAttribute("aria-label") ?? document.activeElement!.textContent;
  beforeEach(() => act(() => useAppStore.setState({
    tasks: [at("a"), at("b"), at("c"), at("done", { completed: true })],
    deleteTaskById: async (id: string) => { useAppStore.setState((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) })); },
  } as never)));

  it("asks nothing, and the keyboard goes on to the next task", () => {
    remove("b");
    expect([q("[role=dialog]"), ids(), on()]).toEqual([null, ["a", "c", "done"], "c"]);
    remove("c"); // the last one: back to the one before it
    expect([ids(), on()]).toEqual([["a", "done"], "a"]);
    remove("a");
    expect([ids(), on()]).toEqual([["done"], "New"]);
  });

  it("the second click of a double click leaves the task alone that has moved up", () => {
    remove("a", 1);
    remove("b", 2);
    expect(ids()).toEqual(["b", "c", "done"]);
  });

  it("Enter held down on Delete does not finish the next task, on whose checkbox the keyboard lands", () => {
    const toggleTask = vi.fn();
    act(() => useAppStore.setState({ toggleTask } as never));
    remove("a");
    const enter = (repeat: boolean) => act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, repeat })); });
    enter(true); enter(true);
    expect([on(), toggleTask.mock.calls.length]).toEqual(["b", 0]);
    enter(false);
    expect(toggleTask).toHaveBeenCalledTimes(1);
  });
});

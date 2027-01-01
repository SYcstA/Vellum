import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-sql", async () => (await import("../store/testSqlite")).pluginSql);
vi.mock("@tauri-apps/api/core", async () => (await import("../store/testSqlite")).tauriCore);

import { initSchema } from "../store/db";
import { all, failWhen, freshSqlite } from "../store/testSqlite";
import { useAppStore } from "../store/useAppStore";
import CategoryCombobox from "./CategoryCombobox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const s = () => useAppStore.getState();
const press = (name: string) => act(async () => [...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === name || b.title === name)!.click());
const field = () => document.querySelector<HTMLInputElement>("[placeholder='Rename tag']");
const type = (value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
  field()!.dispatchEvent(new Event("input", { bubbles: true }));
});
const key = (name: string) => act(async () => { field()!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })); });
const error = () => document.querySelector("[role=alert]")?.textContent;
const names = () => all("SELECT Name FROM Categories ORDER BY ID").map((c) => c.Name);
const question = () => document.querySelector("[role=dialog] p")!.textContent;
/** Type a new name for this tag, and Enter. */
const rename = async (tag: string, name: string) => { await press(`Rename ${tag}`); act(() => field()!.focus()); type(name); await key("Enter"); };

beforeEach(async () => {
  freshSqlite();
  await initSchema();
  await s().resetAllData();
  await s().addTask("a", ["Work"]);
  await s().addTask("b", ["Work", "Home"]);
  await s().addTask("c", ["Home", "Work"]);
  await s().addTask("d", ["Home", "Garden"]);
  await s().addCategoryAction("Empty");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(createElement(CategoryCombobox)));
  await press("Filter by tag");
});
afterEach(() => { failWhen(null); act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

it.each(["Home", " home "])("a tag cannot get the name of another one (%j): it says so under the field, and goes on", async (taken) => {
  await rename("Work", taken);
  expect(error()).toBe("A tag with this name already exists");
  expect([field()?.value, document.activeElement === field(), names()]).toEqual([taken, true, ["Work", "Home", "Garden", "Empty"]]);
  type("Job");
  expect(error()).toBeUndefined();
  await key("Enter");
  expect([field(), names(), s().tasks[0].tags]).toEqual([null, ["Job", "Home", "Garden", "Empty"], ["Job"]]);
});

it("Escape gives up, and the message does not stay for the next one", async () => {
  await rename("Work", "Home");
  await key("Escape");
  expect([field(), error()]).toEqual([null, undefined]);
  await press("Rename Garden");
  expect([field()!.value, error()]).toEqual(["Garden", undefined]);
});

it("the field does not wait in the list when that is closed and opened again", async () => {
  await rename("Work", "Home");
  await press("Filter by tag");
  await press("Filter by tag");
  expect([field(), error()]).toEqual([null, undefined]);
});

it("the same name in other letters is a new name", async () => {
  await rename("Work", "WORK");
  expect([error(), names()[0]]).toEqual([undefined, "WORK"]);
});

it("says that a new name could not be saved, and keeps the old one", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  failWhen(/UPDATE Categories/);
  await rename("Work", "Job");
  expect([error(), field()?.value, s().tags]).toEqual(["Could not save.", "Job", ["Empty", "Garden", "Home", "Work"]]);
});

it.each([
  ["Work", 'Delete the tag "Work"? 1 task has no other tag and is deleted too. 2 tasks have other tags and only lose this one.', ["b", "c", "d"]],
  ["Garden", 'Delete the tag "Garden"? 1 task has other tags and only loses this one.', ["a", "b", "c", "d"]],
  ["Empty", 'Delete the tag "Empty"? No task has it.', ["a", "b", "c", "d"]],
])("before deleting %s it tells what happens to the tasks", async (tag, text, left) => {
  await press(`Delete ${tag}`);
  expect(question()).toBe(text);
  await act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Delete")!.click());
  expect(all("SELECT Title FROM Tasks ORDER BY ID").map((t) => t.Title)).toEqual(left);
});

const search = () => document.querySelector<HTMLInputElement>("[title='Search or create tag']")!;
const searchFor = (value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search(), value);
  search().dispatchEvent(new Event("input", { bubbles: true }));
});
const enter = () => act(async () => { search().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });

it("says that a new tag could not be saved, and keeps what was typed", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  searchFor("Trips");
  failWhen(/INSERT INTO Categories/);
  await enter();
  failWhen(null);
  expect([error(), search().value, s().tags.includes("Trips"), s().activeCategoryFilter]).toEqual(["Could not save.", "Trips", false, ""]);
  searchFor("Trip");
  expect(error()).toBeUndefined();
  await enter();
  expect([names().includes("Trip"), s().activeCategoryFilter]).toEqual([true, "Trip"]);
});

it("a tag that could not be deleted closes the question, so the message in To-Do can be seen", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await press("Delete Garden");
  failWhen(/DELETE FROM Categories/);
  await act(async () => [...document.querySelectorAll("[role=dialog] button")].find((b) => b.textContent === "Delete")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  failWhen(null);
  expect([document.querySelector("[role=dialog]"), s().saveFailed.todo, names().includes("Garden")]).toEqual([null, "Could not save.", true]);
});

it("a name that is changed right after the list opens keeps the keyboard", async () => {
  await press("Filter by tag"); // close
  await press("Filter by tag");
  const taken = vi.fn();
  search().addEventListener("focus", taken);
  await press("Rename Work");
  await act(() => new Promise((r) => setTimeout(r, 120)));
  expect(taken).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(field());
});

it("the question before deleting a tag starts on Cancel, and the keyboard comes back to the list after it", async () => {
  await press("Delete Work");
  expect(document.activeElement!.textContent).toBe("Cancel");
  await act(async () => { (document.activeElement as HTMLElement).click(); await new Promise((r) => setTimeout(r, 80)); });
  expect(document.activeElement).toBe(search());
});

it("after a tag was deleted with the mouse the keyboard is on the button of the list, so that Ctrl+Z works", async () => {
  await press("Delete Garden");
  const yes = [...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((b) => b.textContent === "Delete")!;
  await act(async () => { yes.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); yes.click(); await new Promise((r) => setTimeout(r, 80)); });
  expect([search(), (document.activeElement as HTMLElement).title]).toEqual([null, "Filter by tag"]);
});

it("calls a tag a tag, everywhere", async () => {
  const words = () => [document.body.innerHTML, ...[...document.querySelectorAll("button, input")].map((e) => e.outerHTML)].join(" ");
  await press("Rename Work");
  expect(words()).toContain("All tags");
  expect(words()).not.toMatch(/categor/i);
  await key("Escape");
  searchFor("zzz");
  expect(words()).not.toMatch(/categor/i);
  searchFor("");
  await press("Delete Work");
  expect(document.querySelector("[role=dialog] h2")!.textContent).toBe("Delete Tag");
});

it.each(["home", " Home "])("Enter on the name of a tag that exists (%j) filters by it, and does not turn it off again", async (typed) => {
  searchFor(typed);
  await enter();
  expect([s().activeCategoryFilter, search()]).toEqual(["Home", null]);
  expect((document.activeElement as HTMLElement).title).toBe("Filter by tag"); // back on the button of the list
  await press("Filter by tag");
  searchFor(typed);
  await enter();
  expect([s().activeCategoryFilter, names().length]).toEqual(["Home", 4]);
});

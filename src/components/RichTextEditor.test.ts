import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const editor = vi.hoisted(() => ({ init: {} as { content_style: string; content_security_policy: string; placeholder?: string; setup: (e: unknown) => void } }));
vi.mock("@tinymce/tinymce-react", () => ({ Editor: ({ init }: typeof editor) => { editor.init = init; return null; } }));
vi.mock("tinymce/tinymce", () => ({}));
for (const part of ["models/dom/model", "themes/silver", "icons/default", "plugins/lists", "plugins/advlist", "plugins/link", "plugins/autolink", "plugins/searchreplace", "plugins/wordcount"]) vi.doMock(`tinymce/${part}`, () => ({}));

import { useAppStore } from "../store/useAppStore";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it.each([[true, "255, 255, 255"], [false, "0, 0, 0"]])("the page in the editor has Vellum's thin scrollbar (dark: %s) and brings Notes to the front when pressed or focused", async (dark, ink) => {
  const { default: RichTextEditor } = await import("./RichTextEditor");
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(RichTextEditor, { value: "", onChange: () => {}, dark })));
  expect(editor.init.content_style).toMatch(/::-webkit-scrollbar \{[^}]*width: 8px/);
  expect(editor.init.content_style).toMatch(new RegExp(`::-webkit-scrollbar-thumb \\{[^}]*rgba\\(${ink}`));

  const on: Record<string, () => void> = {};
  editor.init.setup({ ui: { registry: { addMenuItem: () => {}, addContextMenu: () => {} } }, on: (names: string, f: () => void) => names.split(" ").forEach((n) => { if (n === "mousedown" || n === "focus") on[n] = f; }) });
  for (const event of ["mousedown", "focus"]) {
    useAppStore.setState({ stack: ["notes", "todo"] });
    on[event]?.();
    expect([event, useAppStore.getState().stack]).toEqual([event, ["todo", "notes"]]);
  }
  act(() => root.unmount());
});

it("lets a note fetch nothing: only what is in the note itself is shown, and a picture from the web says so", async () => {
  const { default: RichTextEditor } = await import("./RichTextEditor");
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(RichTextEditor, { value: "", onChange: () => {}, dark: true, placeholder: "Note content…" })));
  expect(editor.init.placeholder).toBe("Note content…");
  expect(editor.init.content_security_policy).toBe("default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; form-action 'none'");
  const rule = editor.init.content_style.split("\n").find((l) => l.includes("Picture%20from%20the%20web"))!;
  const page = document.createElement("div");
  page.innerHTML = '<img src="https://a.invalid/a.png"><img src="\\\\b\\c.png"><img src="data:image/png;base64,x"><img src="blob:x"><img src="data:image/png;base64,x" srcset="https://a.invalid/b.png 2x">';
  expect([...page.children].map((e) => e.matches(rule.split("{")[0]))).toEqual([true, true, false, false, true]);
  act(() => root.unmount());
});

it("brings Find and Replace back inside a window that is too small for its place", async () => {
  const { default: RichTextEditor } = await import("./RichTextEditor");
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(RichTextEditor, { value: "", onChange: () => {}, dark: true })));
  let opened = () => {};
  editor.init.setup({ ui: { registry: { addMenuItem: () => {}, addContextMenu: () => {} } }, on: (name: string, f: () => void) => { if (name === "OpenWindow") opened = f; } });
  opened(); // the link dialog: nothing to move
  document.body.innerHTML = '<div><div class="tox-dialog-inline"></div></div>';
  const box = document.body.firstElementChild as HTMLElement;
  Object.defineProperties(box, { offsetLeft: { value: 141 }, offsetTop: { value: -100 } });
  box.firstElementChild!.getBoundingClientRect = () => ({ left: 141, top: 130, right: innerWidth + 100, bottom: innerHeight + 20 }) as DOMRect;
  opened();
  expect([box.style.left, box.style.top]).toEqual(["33px", "-128px"]);
  act(() => root.unmount());
});

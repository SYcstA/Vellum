import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const editor = vi.hoisted(() => ({ init: {} as { content_style: string; setup: (e: unknown) => void } }));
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

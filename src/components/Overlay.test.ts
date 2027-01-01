import { act, createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ConfirmModal from "./ConfirmModal";
import { Dialog } from "./Overlay";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const close = vi.fn();
const opener = () => document.querySelector<HTMLButtonElement>("#opener")!;
const find = (text: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === text)!;
const focused = () => document.activeElement!.textContent || document.activeElement!.id || document.activeElement!.tagName;
const show = (dialog: ReactNode) => act(async () => root.render(createElement(Fragment, null, createElement("button", { id: "opener" }, "Opener"), dialog)));
const key = (name: string, shiftKey = false) => {
  const e = new KeyboardEvent("keydown", { key: name, shiftKey, bubbles: true, cancelable: true });
  act(() => { document.activeElement!.dispatchEvent(e); });
  return e;
};
const button = (name: string, more = {}) => createElement("button", { key: name, ...more }, name);
const dialog = (more = {}) => createElement(Dialog, { title: "Title", onClose: close, actions: [button("Cancel"), button("Off", { disabled: true }), button("Save")], children: createElement("input", { id: "field", autoFocus: true }), ...more });

beforeEach(async () => {
  close.mockClear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await show(null);
  opener().focus();
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it("Tab goes round inside a dialog", async () => {
  await show(dialog());
  expect(focused()).toBe("field");
  expect(key("Tab").defaultPrevented).toBe(false); // the browser goes on to the next one
  find("Save").focus();
  expect(key("Tab").defaultPrevented).toBe(true);
  expect(focused()).toBe("field");
  expect(key("Tab", true).defaultPrevented).toBe(true);
  expect(focused()).toBe("Save");
});

it("Tab comes back into the dialog from the window behind it, and leaves a popup of the dialog alone", async () => {
  await show(dialog());
  opener().focus();
  key("Tab");
  expect(focused()).toBe("field");
  const popup = document.body.appendChild(document.createElement("div"));
  popup.dataset.popup = "";
  const day = popup.appendChild(document.createElement("button"));
  day.textContent = "15";
  day.focus();
  expect(key("Tab").defaultPrevented).toBe(false);
  expect(focused()).toBe("15");
  popup.remove();
});

it("Escape closes a dialog, but not when a popup in it has used the key", async () => {
  await show(dialog());
  const used = (e: Event) => e.preventDefault();
  const field = document.querySelector("#field")!;
  field.addEventListener("keydown", used);
  key("Escape");
  expect(close).not.toHaveBeenCalled();
  field.removeEventListener("keydown", used);
  expect(key("Escape").defaultPrevented).toBe(true);
  expect(close).toHaveBeenCalledTimes(1);
});

it("without a field to start in the keyboard goes to the dialog itself, and back to the opener after it", async () => {
  await show(dialog({ children: "Text" }));
  expect(document.activeElement!.getAttribute("role")).toBe("dialog");
  await show(null);
  expect(focused()).toBe("Opener");
});

it("leaves the keyboard where the answer has put it", async () => {
  await show(dialog());
  const other = document.body.appendChild(document.createElement("button"));
  other.id = "other";
  other.focus();
  await show(null);
  expect(focused()).toBe("other");
  other.remove();
});

it("a question starts on its answer, and on Cancel where a lot would go", async () => {
  const ask = (more = {}) => createElement(ConfirmModal, { key: JSON.stringify(more), open: true, title: "T", message: "M", onConfirm: () => {}, onCancel: close, ...more });
  await show(ask());
  expect(focused()).toBe("Delete");
  await show(ask({ careful: true }));
  expect(focused()).toBe("Cancel");
  key("Escape");
  expect(close).toHaveBeenCalledTimes(1);
});

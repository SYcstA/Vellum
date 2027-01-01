import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import DatePicker from "./DatePicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const picked = vi.fn<(date: string) => void>();
const show = (value: string, minDate?: string) => act(() => root.render(createElement(DatePicker, { value, minDate, onChange: picked })));
const field = () => host.querySelector("button")!;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 15, 12));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  picked.mockReset();
  vi.useRealTimers();
});

it("the field names the day as every window does, with the full date in its tooltip", () => {
  show("2026-12-18");
  expect(field().textContent).toBe("Fri 18 Dec");
  expect(field().title).toBe("Fri 18 Dec 2026");
  show("2026-12-16");
  expect(field().textContent).toBe("Tomorrow");
});

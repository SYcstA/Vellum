import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useWidgetBoundaryClamp } from "./window";

vi.mock("@tauri-apps/api/window", () => ({}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("after a move without a resize, a smaller window pulls the widget in from where it is now", () => {
  Object.assign(window, { innerWidth: 1824, innerHeight: 980 });
  const setPos = vi.fn();
  const Probe = ({ x, y }: { x: number; y: number }) => {
    useWidgetBoundaryClamp("notes", { x, y, width: 480, height: 400 }, setPos);
    return null;
  };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Probe, { x: 900, y: 50 })));
  act(() => root.render(createElement(Probe, { x: 1096, y: 106 })));
  Object.assign(window, { innerWidth: 1200, innerHeight: 800 });
  window.dispatchEvent(new Event("resize"));
  expect(setPos.mock.calls).toEqual([["notes", { x: 720, y: 106, width: 480, height: 400 }]]);
  act(() => root.unmount());
});

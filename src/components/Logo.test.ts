import { afterEach, beforeEach, expect, test } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import Logo from "./Logo";
import { useAppStore } from "../store/useAppStore";
import mark from "../../logo.svg";

let root: Root, host: HTMLElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

test.each(["dark", "light", "pure-black"] as const)("the mark is the app icon in the %s theme", (theme) => {
  act(() => { useAppStore.setState({ widgetThemeColor: theme }); root.render(createElement(Logo)); });
  const img = host.querySelector("img");
  expect(img?.getAttribute("src")).toBe(mark);
  expect(img?.alt).toBe("Vellum");
});

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
// @ts-expect-error no Node types in this project; vitest gives an empty text for a .css import, also with ?raw
import { readFileSync } from "node:fs";
import { Switch } from "./ui";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A Windows contrast theme drops rings and fills. jsdom cannot draw it, so this only keeps the rules there;
// that they work was looked at in a browser with forced colors.
it("keeps focus, the chosen tab, switches, the slider and the dock mark in a contrast theme", () => {
  const css: string = readFileSync("src/App.css", "utf8");
  const at = css.indexOf("/* A Windows contrast theme");
  expect(at).toBeGreaterThan(-1);
  const rules = css.slice(at);
  expect(rules).toContain("@media (forced-colors: active)");
  for (const part of [":focus-visible", '[aria-pressed="true"]', ".switch-track", ".vellum-range", ".dock-button"]) expect(rules).toContain(part);
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(createElement(Switch, { on: true, onChange: vi.fn(), children: "x" })));
  expect(host.querySelector("[role=switch] > .switch-track > span")).not.toBeNull();
  act(() => root.unmount());
});

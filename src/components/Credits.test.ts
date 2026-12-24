import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openUrl } from "@tauri-apps/plugin-opener";
import Credits from "./Credits";
import SOUNDS from "../assets/sounds/credits.json";
import { FREE_ALBUMS, LICENCE_URLS } from "../utils/albums";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(async () => {}) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let box: HTMLElement;
beforeEach(async () => {
  vi.mocked(openUrl).mockClear();
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () => root.render(createElement(Credits)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

const button = (scope: Element, label: string) => [...scope.querySelectorAll("button")].find((b) => b.textContent === label)!;
const press = (b: HTMLElement) => act(async () => b.click());

describe("Credits", () => {
  it("credits every track with title, artist, source, licence and changes", async () => {
    const lines = [...box.querySelectorAll("li")];
    const tracks = FREE_ALBUMS.flatMap((a) => a.tracks);
    expect(lines).toHaveLength(tracks.length);
    const t = tracks.find((x) => x.licence === "CC BY 2.5")!;
    const line = lines[tracks.indexOf(t)];
    expect(line.textContent).toBe(`"${t.title}" by ${t.artist} · Source · CC BY 2.5 · levelled, converted to AAC`);
    await press(button(line, "Source"));
    await press(button(line, "CC BY 2.5"));
    expect(vi.mocked(openUrl).mock.calls).toEqual([[t.source], [LICENCE_URLS["CC BY 2.5"]]]);
  });

  it("credits every ambient sound with its own links", async () => {
    await press(button(box, "Sounds"));
    const lines = [...box.querySelectorAll("li")];
    expect(lines).toHaveLength(SOUNDS.length);
    const s = SOUNDS[0];
    expect(lines[0].textContent).toBe(`${s.name}: "${s.title}" by ${s.author} · Source · ${s.licence} · ${s.changes}`);
    await press(button(lines[0], "Source"));
    await press(button(lines[0], s.licence));
    expect(vi.mocked(openUrl).mock.calls).toEqual([[s.source], [s.licenceUrl]]);
  });

  it("is a named, focusable list of links", async () => {
    const list = box.querySelector<HTMLElement>("[aria-label=Credits]")!;
    expect(list.getAttribute("role")).toBe("region");
    expect(list.tabIndex).toBe(0);
    expect(list.querySelectorAll("button:not([role=link])")).toHaveLength(0);
  });

  it("shows the library licences only once opened", async () => {
    expect(box.querySelector("pre")).toBeNull();
    await press(button(box, "Libraries"));
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(box.querySelector("pre")?.textContent).toContain("JavaScript packages");
    }, { timeout: 5000 });
  });
});

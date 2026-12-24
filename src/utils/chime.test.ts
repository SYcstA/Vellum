import { beforeEach, describe, expect, it, vi } from "vitest";
import { CHIMES, playChime } from "./chime";
import { AMBIENT } from "./ambientSounds";
import { soundFile } from "./soundEngine";

const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
beforeEach(() => play.mockClear());

describe("playChime", () => {
  it("has two different files for every sound", () => {
    const files = CHIMES.filter((c) => c.id !== "off").flatMap((c) => [soundFile(`${c.id}-focus`), soundFile(`${c.id}-break`)]);
    expect(files.every(Boolean)).toBe(true);
    expect(new Set(files).size).toBe(10);
  });

  it("plays the file for the step", () => {
    playChime("break-done", "gong");
    expect((play.mock.instances[0] as unknown as HTMLAudioElement).src).toContain("gong-break");
  });

  it("stays silent when off", () => {
    playChime("focus-done", "off");
    expect(play).not.toHaveBeenCalled();
  });
});

it("every ambient level has its recording", () => {
  const made = ["white", "pink", "brown"];
  const missing = AMBIENT.flatMap((a) => a.levels.map((l) => l.file)).filter((f) => !made.includes(f) && !soundFile(f));
  expect(missing).toEqual([]);
});

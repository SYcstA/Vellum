import { afterEach, expect, it, vi } from "vitest";
import { isNewer, newerVersion } from "./update";

afterEach(() => vi.unstubAllGlobals());
const answer = (body: unknown, ok = true) => {
  const asked = vi.fn(async (_url: string, _options?: RequestInit) => ({ ok, status: ok ? 200 : 403, json: async () => body }));
  vi.stubGlobal("fetch", asked);
  return asked;
};

it("compares versions as numbers", () => {
  expect(isNewer("0.10.0", "0.9.9")).toBe(true);
  expect(isNewer("0.5.10", "0.5.9")).toBe(true);
  expect(isNewer("1.0.0", "0.99.99")).toBe(true);
  expect(isNewer("0.5.3", "0.5.3")).toBe(false);
  expect(isNewer("0.9.9", "0.10.0")).toBe(false);
  expect(isNewer("0.5.9", "0.5.10")).toBe(false);
});

it("asks GitHub for the latest release and gives its version only if it is newer", async () => {
  const asked = answer({ tag_name: "v0.10.0" });
  expect(await newerVersion("0.5.3")).toBe("0.10.0");
  expect(asked).toHaveBeenCalledOnce();
  expect(asked.mock.calls[0][0]).toBe("https://api.github.com/repos/SYcstA/Vellum/releases/latest");
  answer({ tag_name: "V0.5.3" });
  expect(await newerVersion("0.5.3")).toBeNull();
  answer({ tag_name: "v0.5.2" });
  expect(await newerVersion("0.5.3")).toBeNull();
});

it("never takes a refusal or a strange answer for 'nothing new'", async () => {
  answer({ message: "API rate limit exceeded" }, false);
  await expect(newerVersion("0.5.3")).rejects.toThrow("403");
  // The free albums are a release of their own.
  answer({ tag_name: "music-v1" });
  await expect(newerVersion("0.5.3")).rejects.toThrow("music-v1");
  answer({});
  await expect(newerVersion("0.5.3")).rejects.toThrow();
  vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
  await expect(newerVersion("0.5.3")).rejects.toThrow("Failed to fetch");
});

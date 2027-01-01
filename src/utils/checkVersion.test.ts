import { describe, expect, it } from "vitest";
// @ts-expect-error a plain script without types
import { versionFaults } from "../../scripts/check-version.mjs";
// @ts-expect-error no Node types in this project
import { readFileSync } from "node:fs";

const files = (pkg: string, conf: string, cargo: string) => (path: string): string => ({
  "package.json": `{"version":"${pkg}"}`,
  "src-tauri/tauri.conf.json": `{"version":"${conf}"}`,
  "src-tauri/Cargo.toml": `[package]\r\nname = "vellum"\r\nversion = "${cargo}"\r\n[dependencies]\r\ntauri = { version = "2" }\r\n`,
})[path]!;

describe("the check before a release", () => {
  it("is content when the tag and the three numbers agree", () => {
    expect(versionFaults("v0.6.0", files("0.6.0", "0.6.0", "0.6.0"))).toEqual([]);
  });

  it.each([
    ["package.json", files("0.5.3", "0.6.0", "0.6.0")],
    ["src-tauri/tauri.conf.json", files("0.6.0", "0.5.3", "0.6.0")],
    ["src-tauri/Cargo.toml", files("0.6.0", "0.6.0", "0.5.3")],
  ])("names %s when it was forgotten", (name, read) => {
    expect(versionFaults("v0.6.0", read)).toEqual([`${name} says 0.5.3, the tag says v0.6.0`]);
  });

  it("refuses a missing tag", () => {
    expect(versionFaults(undefined, files("0.6.0", "0.6.0", "0.6.0"))).toHaveLength(3);
  });

  it("reads the real three files", () => {
    const read = (path: string): string => readFileSync(path, "utf8");
    expect(versionFaults(`v${JSON.parse(read("package.json")).version}`, read)).toEqual([]);
  });
});

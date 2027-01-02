import { expect, it } from "vitest";
// @ts-expect-error no Node types in this project
import { readFileSync } from "node:fs";

// No installer runs in the tests: this keeps the hook, the task's name and the guard for updates together.
it("removes the daily reminder task on a real uninstall, not during an update", () => {
  const read = (path: string): string => readFileSync(path, "utf8");
  const task = /const REMINDER_TASK: &str = "([^"]+)"/.exec(read("src-tauri/src/lib.rs"))![1];
  const hook = /!macro NSIS_HOOK_POSTUNINSTALL([\s\S]*?)!macroend/.exec(read("src-tauri/installer.nsh"))?.[1] ?? "";
  expect(hook).toMatch(new RegExp(`\\$\\{If\\} \\$UpdateMode <> 1\\s[\\s\\S]*schtasks\\.exe" /Delete /TN "${task}" /F[\\s\\S]*\\$\\{EndIf\\}`));
});

it("an update opened by hand never runs the uninstaller of the old version", () => {
  const read = (path: string): string => readFileSync(path, "utf8");
  const nsh = read("src-tauri/installer.nsh"), product = JSON.parse(read("src-tauri/tauri.conf.json")).productName;
  expect(nsh).toMatch(/^!define MUI_CUSTOMFUNCTION_GUIINIT UpdateInPlace\r?$/m);
  const body = /Function UpdateInPlace([\s\S]*?)FunctionEnd/.exec(nsh)![1];
  expect(body).toContain(`CurrentVersion\\Uninstall\\${product}" "DisplayVersion"`);
  // Already started as an update: no second time.
  expect(body.indexOf('"/UPDATE"')).toBeLessThan(body.indexOf("Exec '"));
  expect(body).toContain(`Exec '"$EXEPATH" /UPDATE /P /R'`);
});

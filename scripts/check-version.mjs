// The tag of a release and the version in the three files must be the same, or the installer carries the old
// number and "Check for updates" keeps offering what is already installed.
//   node scripts/check-version.mjs v0.6.0
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const json = (text) => JSON.parse(text).version;
const FILES = {
  "package.json": json,
  "src-tauri/tauri.conf.json": json,
  // The first `version =` at the start of a line is the one of [package].
  "src-tauri/Cargo.toml": (text) => /^version\s*=\s*"([^"]*)"/m.exec(text)?.[1],
};

export function versionFaults(tag, read = (path) => readFileSync(path, "utf8")) {
  return Object.entries(FILES).flatMap(([path, version]) => {
    const found = version(read(path));
    return `v${found}` === tag ? [] : [`${path} says ${found}, the tag says ${tag}`];
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const faults = versionFaults(process.argv[2]);
  if (faults.length) {
    console.error(faults.join("\n"));
    process.exit(1);
  }
  console.log(`${process.argv[2]} matches the three files.`);
}

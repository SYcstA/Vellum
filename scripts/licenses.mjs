// Collects the licence texts of everything that ships in the app into THIRD-PARTY-LICENSES.txt.
// Run before a release: node scripts/licenses.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const byName = (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version);
const texts = (dir) =>
  readdirSync(dir)
    .filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && !/\.(js|ts|json|html)$/i.test(f))
    .sort()
    .flatMap((f) => { try { return [readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n").trim()]; } catch { return []; } });

/** npm packages the built page can contain: "dependencies" and theirs, not the build tools. */
function npmPackages() {
  const found = new Map();
  const visit = (name, from) => {
    let dir = from;
    while (!existsSync(join(dir, "node_modules", name, "package.json"))) {
      if (dirname(dir) === dir) return; // optional and not installed
      dir = dirname(dir);
    }
    const path = join(dir, "node_modules", name);
    if (found.has(path)) return;
    const p = json(join(path, "package.json"));
    found.set(path, { name, version: p.version, licence: p.license ?? "see text", url: p.homepage ?? p.repository?.url ?? p.repository ?? "", texts: texts(path) });
    for (const d of Object.keys(p.dependencies ?? {})) visit(d, path);
  };
  for (const d of Object.keys(json(join(root, "package.json")).dependencies)) visit(d, root);
  return [...found.values()].sort(byName);
}

/** Crates linked into the Windows program: normal dependencies only. */
function crates() {
  const out = execFileSync("cargo", ["metadata", "--format-version", "1", "--filter-platform", "x86_64-pc-windows-msvc"], { cwd: join(root, "src-tauri"), maxBuffer: 1 << 28, encoding: "utf8" });
  const { packages, resolve } = JSON.parse(out);
  const nodes = new Map(resolve.nodes.map((n) => [n.id, n]));
  const seen = new Set();
  const queue = [resolve.root];
  while (queue.length) {
    const id = queue.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) queue.push(d.pkg);
  }
  seen.delete(resolve.root);
  return packages.filter((p) => seen.has(p.id))
    .map((p) => ({ name: p.name, version: p.version, licence: p.license ?? "see text", url: p.repository ?? "", texts: texts(dirname(p.manifest_path)) }))
    .sort(byName);
}

const npm = npmPackages(), rust = crates();
const missing = [...npm, ...rust].filter((p) => p.licence === "see text" && p.texts.length === 0);
if (missing.length) throw new Error(`No licence found for: ${missing.map((p) => p.name).join(", ")}`);

// Its own licence file only links to the GPL.
npm.find((p) => p.name === "tinymce")?.texts.push(readFileSync(join(root, "licenses/GPL-3.0.txt"), "utf8").replace(/\r\n/g, "\n").trim());

// The same text is printed once, with everyone who uses it.
const shared = new Map();
for (const p of [...npm, ...rust]) for (const t of p.texts) shared.set(t, [...(shared.get(t) ?? []), `${p.name} ${p.version}`]);
const line = "=".repeat(78);
const list = (title, all) => `${title} (${all.length})\n\n${all.map((p) => `${p.name} ${p.version}  ${p.licence}  ${p.url}`).join("\n")}\n`;
writeFileSync(join(root, "THIRD-PARTY-LICENSES.txt"), `Vellum contains the software listed here. Each part stays under its own licence.
Where a part offers a choice ("MIT OR Apache-2.0"), Vellum uses it under any of them.
TinyMCE is used under the GNU General Public License ("version 2 or later"), text below.
MPL-2.0 parts are used unchanged; their source is at the address given.
Sounds and music are credited separately, see src/assets/sounds/CREDITS.md.

${line}
${list("JavaScript packages", npm)}
${list("Rust crates", rust)}
${[...shared].map(([text, users]) => `${line}\n${users.join(", ")}\n${line}\n\n${text}\n`).join("\n")}`);
console.log(`${npm.length} packages, ${rust.length} crates, ${shared.size} different texts, without a text file: ${[...npm, ...rust].filter((p) => !p.texts.length).map((p) => p.name).join(", ") || "none"}`);

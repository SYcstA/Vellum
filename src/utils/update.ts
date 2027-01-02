export const RELEASE_PAGE = "https://github.com/SYcstA/Vellum/releases/latest";

/** Both like "0.5.3". As text, 0.10.0 would come before 0.9.0. */
export function isNewer(one: string, than: string): boolean {
  const [a, b] = [one, than].map((v) => v.split(".").map(Number));
  const at = a.findIndex((n, i) => n !== b[i]);
  return at >= 0 && a[at] > b[at];
}

/** `sha256` is empty if GitHub names no installer that could be checked: then there is only its page. */
export type Release = { version: string; bytes: number; sha256: string };

/** The latest release if it is newer than `mine`, or null. Throws if that cannot be told. */
export async function newerRelease(mine: string): Promise<Release | null> {
  const answer = await fetch("https://api.github.com/repos/SYcstA/Vellum/releases/latest", { signal: AbortSignal.timeout(15_000) });
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`);
  const { tag_name: tag, assets } = await answer.json();
  const version = /^v?(\d+\.\d+\.\d+)$/i.exec(tag)?.[1];
  if (!version) throw new Error(`Not a version: ${tag}`);
  if (!isNewer(version, mine)) return null;
  const setup = (assets as { name: string; size: number; digest: string | null }[] | undefined)?.find((a) => a.name === `Vellum_${version}_x64-setup.exe`);
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(setup?.digest ?? "")?.[1];
  return setup && sha256 ? { version, bytes: setup.size, sha256 } : { version, bytes: 0, sha256: "" };
}

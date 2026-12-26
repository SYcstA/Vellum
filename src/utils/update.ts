export const RELEASE_PAGE = "https://github.com/SYcstA/Vellum/releases/latest";

/** Both like "0.5.3". As text, 0.10.0 would come before 0.9.0. */
export function isNewer(one: string, than: string): boolean {
  const [a, b] = [one, than].map((v) => v.split(".").map(Number));
  const at = a.findIndex((n, i) => n !== b[i]);
  return at >= 0 && a[at] > b[at];
}

/** The latest version if it is newer than `mine`, or null. Throws if that cannot be told.
 *  Only for the button in Settings: Vellum sends nothing by itself. */
export async function newerVersion(mine: string): Promise<string | null> {
  const answer = await fetch("https://api.github.com/repos/SYcstA/Vellum/releases/latest", { signal: AbortSignal.timeout(15_000) });
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`);
  const { tag_name: tag } = await answer.json();
  const latest = /^v?(\d+\.\d+\.\d+)$/i.exec(tag)?.[1];
  if (!latest) throw new Error(`Not a version: ${tag}`);
  return isNewer(latest, mine) ? latest : null;
}

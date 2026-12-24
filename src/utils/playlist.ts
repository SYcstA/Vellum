/** The song of `queue` after (`by` 1) or before (-1) `now`, wrapping around. `now` itself may have left the queue. */
export function neighbour(order: string[], queue: Set<string>, now: string, by: 1 | -1): string | undefined {
  const live = order.filter((p) => p === now || queue.has(p));
  const at = live.indexOf(now);
  return live[((at < 0 && by < 0 ? 0 : at) + by + live.length) % live.length];
}

/**
 * Shuffle draws its songs one at a time, so the queue may change midway. `heard`
 * is the round so far; it comes back with a new song added on the side `by`
 * points to, unless there is a heard one to go to. Once all are heard it stays
 * as it is, and the next round repeats it.
 */
export function draw(heard: string[], queue: Set<string>, now: string, by: 1 | -1, random: () => number = Math.random): string[] {
  if (!heard.includes(now)) heard = [now];
  const live = heard.filter((p) => p === now || queue.has(p));
  if (live[by > 0 ? live.length - 1 : 0] !== now) return heard;
  const had = new Set(heard);
  const rest = [...queue].filter((p) => !had.has(p));
  if (rest.length === 0) return heard;
  const pick = rest[Math.floor(random() * rest.length)];
  return by > 0 ? [...heard, pick] : [pick, ...heard];
}

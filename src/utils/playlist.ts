export function shuffleOrder(length: number, current: number, random: () => number = Math.random): number[] {
  const playing = current >= 0 && current < length;
  const rest = Array.from({ length }, (_, i) => i).filter((i) => i !== current);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return playing ? [current, ...rest] : rest;
}

export function nextIndex(order: number[], current: number): number {
  return order[(order.indexOf(current) + 1) % order.length] ?? -1;
}

export function prevIndex(order: number[], current: number): number {
  const at = order.indexOf(current);
  return order[(at > 0 ? at : order.length) - 1] ?? -1;
}

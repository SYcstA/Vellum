export type ChimeKind = "focus-done" | "break-done";

/** Notes in Hz. Rising = take a break, falling = back to work. */
const TUNES: Record<ChimeKind, number[]> = {
  "focus-done": [523.25, 659.25, 783.99, 1046.5],
  "break-done": [783.99, 587.33],
};
const GAP = 0.22;
const RING = 1.4;
/** Headphones that were asleep swallow the first moments of a sound. */
const LEAD = 0.15;
const VOLUME = 0.3;

/** Puts the tune on `ctx` as soft bells; returns its length in seconds. */
export function scheduleChime(ctx: BaseAudioContext, kind: ChimeKind): number {
  const notes = TUNES[kind];
  notes.forEach((hz, i) => {
    const at = ctx.currentTime + LEAD + i * GAP;
    // A quiet octave on top makes a plain sine sound like a bell.
    for (const [freq, level] of [[hz, VOLUME], [hz * 2, VOLUME * 0.25]]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(level, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + RING);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + RING);
    }
  });
  return LEAD + (notes.length - 1) * GAP + RING;
}

/** Short tune for the end of a step. Made here, so there is no sound file to ship. */
export function playChime(kind: ChimeKind): void {
  try {
    const ctx = new AudioContext();
    const seconds = scheduleChime(ctx, kind);
    setTimeout(() => { void ctx.close(); }, (seconds + 0.5) * 1000);
  } catch (err) {
    console.error("Chime failed:", err);
  }
}

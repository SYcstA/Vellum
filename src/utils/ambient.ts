/** Turns a recording into a loop without a seam: its end is faded into its start. */
export function loopChannel(x: Float32Array, fade: number): Float32Array {
  const f = Math.min(fade, Math.floor(x.length / 2));
  const length = x.length - f;
  const out = x.slice(0, length);
  for (let i = 0; i < f; i++) {
    // Equal power, so the loudness doesn't dip halfway.
    const t = (i / f) * (Math.PI / 2);
    out[i] = x[i] * Math.sin(t) + x[length + i] * Math.cos(t);
  }
  return out;
}

/** Loudness the recordings in assets/sounds are levelled to. */
const LEVEL = 0.05;

export function brownNoise(length: number): Float32Array {
  const out = new Float32Array(length);
  let last = 0, mean = 0;
  for (let i = 0; i < length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    out[i] = last;
    mean += last / length;
  }
  let power = 0;
  for (let i = 0; i < length; i++) { out[i] -= mean; power += (out[i] * out[i]) / length; }
  const gain = LEVEL / Math.sqrt(power);
  for (let i = 0; i < length; i++) out[i] *= gain;
  return out;
}

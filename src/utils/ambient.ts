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

export type NoiseKind = "white" | "pink" | "brown";
/** RMS at which each sounds as loud as the recordings (-19 LUFS): the ear hears highs more easily than rumble. */
const LEVEL: Record<NoiseKind, number> = { white: 0.056, pink: 0.081, brown: 0.096 };

export function noise(kind: NoiseKind, length: number): Float32Array {
  const out = new Float32Array(length);
  let a = 0, b = 0, c = 0, mean = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (kind === "white") {
      out[i] = white;
    } else if (kind === "pink") {
      // Paul Kellet's filter: three slow averages add up to -3 dB per octave.
      a = 0.99765 * a + white * 0.099046;
      b = 0.963 * b + white * 0.2965164;
      c = 0.57 * c + white * 1.0526913;
      out[i] = a + b + c + white * 0.1848;
    } else {
      a = (a + 0.02 * white) / 1.02;
      out[i] = a;
    }
    mean += out[i] / length;
  }
  let power = 0;
  for (let i = 0; i < length; i++) { out[i] -= mean; power += (out[i] * out[i]) / length; }
  const gain = LEVEL[kind] / Math.sqrt(power);
  for (let i = 0; i < length; i++) out[i] *= gain;
  return out;
}

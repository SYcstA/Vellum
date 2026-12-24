import { describe, expect, it } from "vitest";
import { loopChannel, noise } from "./ambient";

describe("loopChannel", () => {
  it("is shorter by the fade, and its end runs on into its start", () => {
    // A ramp: every sample is its own index, so a jump is easy to see.
    const x = Float32Array.from({ length: 100 }, (_, i) => i);
    const out = loopChannel(x, 20);
    expect(out).toHaveLength(80);
    expect(out[79]).toBe(79);
    expect(out[0]).toBeCloseTo(80, 4); // what came after 79 in the recording
    expect(out[20]).toBe(20); // past the fade nothing is changed
    expect(out[50]).toBe(50);
  });

  it("keeps the loudness inside the fade", () => {
    let seed = 1;
    const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const x = Float32Array.from({ length: 40_000 }, noise);
    const out = loopChannel(x, 10_000);
    const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
    expect(rms(out.slice(4000, 6000)) / rms(out.slice(15_000, 25_000))).toBeCloseTo(1, 1);
  });

  it("copes with a recording shorter than two fades", () => {
    expect(loopChannel(Float32Array.from([1, 2, 3, 4]), 20)).toHaveLength(2);
  });
});

describe("noise", () => {
  const power = (a: Float32Array) => a.reduce((s, v) => s + v * v, 0) / a.length;
  /** Power of the step between samples against the power itself: 2 for white, near 0 for slow rumble. */
  const brightness = (a: Float32Array) => power(a.slice(1).map((v, i) => v - a[i])) / power(a);

  it("white is even, pink is softer, brown is a rumble", () => {
    expect(brightness(noise("white", 64_000))).toBeCloseTo(2, 1);
    const pink = brightness(noise("pink", 64_000));
    expect(pink).toBeGreaterThan(0.2);
    expect(pink).toBeLessThan(0.7);
    expect(brightness(noise("brown", 64_000))).toBeLessThan(0.05);
  });

  it.each(["white", "pink", "brown"] as const)("%s never clips, does not drift, and differs each time (for left and right)", (kind) => {
    const x = noise(kind, 64_000), y = noise(kind, 64_000);
    expect(x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThan(0.9);
    expect(Math.abs(x.reduce((s, v) => s + v, 0) / x.length)).toBeLessThan(0.001);
    const together = x.reduce((s, v, i) => s + v * y[i], 0) / x.length / Math.sqrt(power(x) * power(y));
    expect(Math.abs(together)).toBeLessThan(0.3);
  });
});

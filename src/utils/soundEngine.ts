/** The speakers: one music player and the ambient loops. No state, no rules (see useSoundStore). */
import { convertFileSrc } from "@tauri-apps/api/core";
import { loopChannel, noise, type NoiseKind } from "./ambient";

/** What the player reports back. The last four are media keys and the Windows media controls. */
export type MusicEvents = {
  started: () => void; ended: () => void; failed: () => void; time: (seconds: number, length: number) => void;
  play: () => void; pause: () => void; next: () => void; prev: () => void;
};

/** Music and ambient drop to this while a chime rings. */
const DUCKED = 0.25;
let ducked = false;
let duckTimer: ReturnType<typeof setTimeout> | undefined;

/* Volume goes through the element itself: sending files from disk through Web
 * Audio plays silence when the cross-origin headers are not exactly right. */
const audio = new Audio();
audio.preload = "metadata";
let volume = 1;
/** Ears hear loudness on a curve, so a straight slider feels all-or-nothing. */
const loudness = (v: number) => v * v;
const applyVolume = () => { audio.volume = loudness(volume) * (ducked ? DUCKED : 1); };

export const music = {
  load: (path: string, title: string) => {
    audio.src = convertFileSrc(path);
    if (navigator.mediaSession) navigator.mediaSession.metadata = new MediaMetadata({ title });
  },
  /** What the media controls of Windows say. */
  name: (title: string, artist: string) => { if (navigator.mediaSession) navigator.mediaSession.metadata = new MediaMetadata({ title, artist }); },
  // A broken file reports through "error"; the promise only repeats that.
  play: () => { if (audio.paused) audio.play().catch(() => {}); },
  pause: () => audio.pause(),
  seek: (seconds: number) => { audio.currentTime = seconds; },
  setVolume: (v: number) => { volume = v; applyVolume(); },
};

export function onMusic(e: MusicEvents): void {
  audio.onplaying = e.started;
  audio.onended = e.ended;
  audio.onerror = e.failed;
  audio.ontimeupdate = audio.onloadedmetadata = () => e.time(audio.currentTime, Number.isFinite(audio.duration) ? audio.duration : 0);
  // Without these the keys act on the element behind the store's back.
  for (const [key, action] of [["play", e.play], ["pause", e.pause], ["nexttrack", e.next], ["previoustrack", e.prev]] as const) {
    navigator.mediaSession?.setActionHandler(key, action);
  }
}

/* ─── Ambient ─── */

const FILES = import.meta.glob<string>("../assets/sounds/*.{ogg,m4a}", { eager: true, query: "?url", import: "default" });
export const soundFile = (name: string): string => FILES[`../assets/sounds/${name}.ogg`] ?? FILES[`../assets/sounds/${name}.m4a`];

const NOISE = new Set<string>(["white", "pink", "brown"] satisfies NoiseKind[]);
const LOOP_FADE_S = 2;
/** Volume changes glide, a hard cut clicks. */
const GLIDE_S = 0.25;
/** Long enough to cover the loading of another level. */
const FADE_OUT_S = 1;
type Loop = { level: number; gain: GainNode; source?: AudioBufferSourceNode };
const loops = new Map<string, Loop>();
let ctx: AudioContext | undefined;
let master: GainNode;

function context(): AudioContext {
  if (!ctx) {
    // 32 kHz is plenty for rain and saves a third of the memory.
    ctx = new AudioContext({ sampleRate: 32_000 });
    master = ctx.createGain();
    master.gain.value = ducked ? DUCKED : 1;
    // Several sounds together can add up past full scale; this holds the peaks instead of clipping.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    master.connect(limiter).connect(ctx.destination);
  }
  return ctx;
}

/** null when `wanted` says no after the file is in: decoding is the heavy part. */
async function loopBuffer(c: AudioContext, id: string, wanted: () => boolean): Promise<AudioBuffer | null> {
  let channels: Float32Array[];
  if (NOISE.has(id)) {
    // Left and right on their own, or it sits in the middle of the head.
    channels = [0, 1].map(() => noise(id as NoiseKind, c.sampleRate * 20));
  } else {
    const file = await (await fetch(soundFile(id))).arrayBuffer();
    if (!wanted()) return null;
    const recording = await c.decodeAudioData(file);
    channels = Array.from({ length: recording.numberOfChannels }, (_, i) => recording.getChannelData(i));
  }
  channels = channels.map((x) => loopChannel(x, LOOP_FADE_S * c.sampleRate));
  const buffer = c.createBuffer(channels.length, channels[0].length, c.sampleRate);
  channels.forEach((x, i) => buffer.getChannelData(i).set(x));
  return buffer;
}

/** Level 0–1; 0 stops the sound and frees its memory (about 15 MB each). */
export function setAmbient(id: string, level: number): void {
  const loop = loops.get(id);
  if (level === (loop?.level ?? 0)) return;
  const c = context();
  if (level === 0) {
    loops.delete(id);
    loop!.gain.gain.setTargetAtTime(0, c.currentTime, FADE_OUT_S / 4);
    loop!.source?.stop(c.currentTime + FADE_OUT_S);
    // An idle context keeps the sound card, and so the laptop, awake.
    setTimeout(() => { if (loops.size === 0) void c.suspend(); }, FADE_OUT_S * 1500);
    return;
  }
  void c.resume();
  if (loop) {
    loop.level = level;
    loop.gain.gain.setTargetAtTime(loudness(level), c.currentTime, GLIDE_S / 3);
    return;
  }
  const started: Loop = { level, gain: c.createGain() };
  started.gain.gain.value = 0;
  started.gain.connect(master);
  loops.set(id, started);
  const wanted = () => loops.get(id) === started; // not turned off while loading
  loopBuffer(c, id, wanted).then((buffer) => {
    if (!buffer || !wanted()) return;
    const source = c.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(started.gain);
    source.start();
    started.source = source;
    started.gain.gain.setTargetAtTime(loudness(started.level), c.currentTime, GLIDE_S / 3);
  }).catch((err) => {
    if (wanted()) loops.delete(id);
    console.error(`Ambient sound "${id}" failed:`, err);
  });
}

/** Turn music and ambient down for `seconds`, so a chime is heard. */
export function duck(seconds: number): void {
  const set = (on: boolean) => {
    ducked = on;
    applyVolume();
    if (ctx) master.gain.setTargetAtTime(on ? DUCKED : 1, ctx.currentTime, GLIDE_S / 3);
  };
  set(true);
  clearTimeout(duckTimer);
  duckTimer = setTimeout(() => set(false), seconds * 1000);
}

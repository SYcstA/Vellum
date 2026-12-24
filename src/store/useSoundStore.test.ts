import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MusicEvents } from "../utils/soundEngine";

const T = (name: string) => ({ name, path: `C:\\m\\${name}.mp3` });
const jazz = { name: "Jazz", path: "C:\\m\\Jazz", tracks: [T("a"), T("b"), T("c")] };
const lofi = { name: "Lo-Fi", path: "C:\\m\\Lo-Fi", tracks: [T("x")] };
let disk: Record<string, unknown>;
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (_cmd: string, { folder }: { folder: string }) => {
    const found = disk[folder];
    if (!found) throw "Folder not found";
    return found;
  },
}));

let on: MusicEvents;
const engine = {
  duck: vi.fn(),
  music: { load: vi.fn(), play: vi.fn(), pause: vi.fn(), seek: vi.fn(), setVolume: vi.fn() },
  setAmbient: vi.fn(),
  onMusic: (e: MusicEvents) => { on = e; },
};
vi.mock("../utils/soundEngine", () => engine);

/** Fresh module = fresh app start. */
async function launch() {
  vi.resetModules();
  const store = (await import("./useSoundStore")).useSoundStore;
  await store.getState().refresh();
  return store;
}
async function withMusic() {
  const s = await launch();
  await s.getState().addFolder("C:\\m");
  return s;
}
/** What is coming out of the speakers, by the last call. */
const last = <T,>(list: T[]): T | undefined => list[list.length - 1];
const musicOn = () => (last(engine.music.play.mock.invocationCallOrder) ?? 0) > (last(engine.music.pause.mock.invocationCallOrder) ?? 0);
const lastLoaded = () => last(engine.music.load.mock.calls)?.[0];
const ambientOn = (id: string) => (last(engine.setAmbient.mock.calls.filter((c) => c[0] === id))?.[1] ?? 0) > 0;

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  disk = { "C:\\m": [jazz, lofi] };
});

describe("albums", () => {
  it("a folder becomes its albums; the first is chosen but silent", async () => {
    const s = await withMusic();
    expect(s.getState().albums.map((a) => a.name)).toEqual(["Jazz", "Lo-Fi"]);
    expect(s.getState()).toMatchObject({ albumPath: "C:\\m\\Jazz", trackPath: "C:\\m\\a.mp3" });
    expect(musicOn()).toBe(false);
  });

  it("refuses a folder without music and does not add one twice", async () => {
    const s = await withMusic();
    disk["C:\\empty"] = [];
    await s.getState().addFolder("C:\\empty");
    expect(s.getState().error).toBe("No audio files in this folder");
    await s.getState().addFolder("C:\\m");
    expect(s.getState().folders).toEqual(["C:\\m"]);
    expect(s.getState().albums).toHaveLength(2);
  });

  it("keeps a folder that went missing, says so, and can drop it", async () => {
    await withMusic();
    disk = {};
    const s = await launch();
    expect(s.getState()).toMatchObject({ folders: ["C:\\m"], albums: [], missing: ["C:\\m"], albumPath: "C:\\m\\Jazz" });
    s.getState().removeFolder("C:\\m");
    expect(s.getState()).toMatchObject({ folders: [], missing: [], albumPath: null, trackPath: null });
  });

  it("choosing another album keeps playing, from its first track", async () => {
    const s = await withMusic();
    s.getState().play();
    s.getState().selectAlbum("C:\\m\\Lo-Fi");
    expect(lastLoaded()).toBe("C:\\m\\x.mp3");
    expect(musicOn()).toBe(true);
  });
});

describe("tracks", () => {
  it("goes on by itself and wraps around, both ways", async () => {
    const s = await withMusic();
    s.getState().play();
    on.ended(); on.ended();
    expect(lastLoaded()).toBe("C:\\m\\c.mp3");
    on.ended();
    expect(lastLoaded()).toBe("C:\\m\\a.mp3");
    s.getState().prev();
    expect(lastLoaded()).toBe("C:\\m\\c.mp3");
    expect(musicOn()).toBe(true);
  });

  it("shuffle plays each track once before repeating", async () => {
    const s = await withMusic();
    s.getState().setShuffle(true);
    s.getState().play();
    const heard = [s.getState().trackPath];
    on.ended(); heard.push(s.getState().trackPath);
    on.ended(); heard.push(s.getState().trackPath);
    expect(new Set(heard)).toEqual(new Set(["C:\\m\\a.mp3", "C:\\m\\b.mp3", "C:\\m\\c.mp3"]));
  });

  it("skips a broken file, and stops with a message when all are broken", async () => {
    const s = await withMusic();
    s.getState().play();
    on.failed();
    expect(s.getState().trackPath).toBe("C:\\m\\b.mp3");
    on.started();
    on.failed(); on.failed();
    expect(musicOn()).toBe(true); // b worked, so it is worth going around
    on.failed();
    expect(s.getState()).toMatchObject({ playing: false, error: "None of these files can be played" });
    expect(musicOn()).toBe(false);
  });
});

it("shows the position and starts a new track at zero", async () => {
  const s = await withMusic();
  s.getState().play();
  on.time(61, 200);
  expect(s.getState()).toMatchObject({ position: 61, length: 200 });
  s.getState().next();
  expect(s.getState()).toMatchObject({ position: 0, length: 0 });
});

it("choosing another track while paused shows no old times", async () => {
  const s = await withMusic();
  s.getState().play();
  on.time(61, 200);
  s.getState().pause();
  expect(s.getState().position).toBe(61); // the paused track keeps its place
  s.getState().next();
  expect(s.getState()).toMatchObject({ trackPath: "C:\\m\\b.mp3", position: 0, length: 0 });
  s.getState().play();
  s.getState().pause();
  s.getState().selectAlbum("C:\\m\\Lo-Fi");
  expect(s.getState()).toMatchObject({ position: 0, length: 0 });
});

it("a chosen track starts right away", async () => {
  const s = await withMusic();
  s.getState().selectTrack("C:\\m\\c.mp3");
  expect(lastLoaded()).toBe("C:\\m\\c.mp3");
  expect(musicOn()).toBe(true);
});

it("a broken file does nothing while paused, and is skipped on Play", async () => {
  const s = await withMusic();
  s.getState().next();
  on.failed();
  expect(s.getState()).toMatchObject({ trackPath: "C:\\m\\b.mp3", playing: false, error: "" });
  s.getState().play();
  expect(lastLoaded()).toBe("C:\\m\\b.mp3"); // tried again
  on.failed();
  expect(s.getState().trackPath).toBe("C:\\m\\c.mp3");
});

describe("only while focusing", () => {
  it("plays with the session and stops for pause and break", async () => {
    const s = await withMusic();
    s.getState().setAmbient("rain", true);
    s.getState().play();
    s.getState().setOnlyFocus(true);
    s.getState().setFocusing(true);
    s.getState().setFocusing(false);
    expect([musicOn(), ambientOn("rain")]).toEqual([false, false]);
    expect(s.getState().playing).toBe(true); // still wanted
    s.getState().setFocusing(true);
    expect([musicOn(), ambientOn("rain")]).toEqual([true, true]);
  });

  it("leaves the sound alone when it is off", async () => {
    const s = await withMusic();
    s.getState().play();
    s.getState().setFocusing(true);
    s.getState().setFocusing(false);
    expect(musicOn()).toBe(true);
  });

  it("never starts music the user has paused or never started", async () => {
    const s = await withMusic();
    s.getState().setOnlyFocus(true);
    s.getState().setFocusing(true);
    expect(musicOn()).toBe(false);
    s.getState().play();
    s.getState().pause();
    s.getState().setFocusing(false);
    s.getState().setFocusing(true);
    expect(musicOn()).toBe(false);
  });

  it("turning it on outside a session goes quiet, inside one keeps playing", async () => {
    const s = await withMusic();
    s.getState().play();
    s.getState().setOnlyFocus(true);
    expect(musicOn()).toBe(false);
    s.getState().setOnlyFocus(false);
    s.getState().setFocusing(true);
    s.getState().setOnlyFocus(true);
    expect(musicOn()).toBe(true);
  });

  it("Play works without a session, the next session takes over", async () => {
    const s = await withMusic();
    s.getState().setOnlyFocus(true);
    s.getState().play();
    expect(musicOn()).toBe(true);
    s.getState().setFocusing(true);
    s.getState().setFocusing(false);
    expect(musicOn()).toBe(false);
  });

  it("trying an ambient sound does not wake waiting music", async () => {
    const s = await withMusic();
    s.getState().setOnlyFocus(true);
    s.getState().play();
    s.getState().setFocusing(true);
    s.getState().setFocusing(false);
    s.getState().setAmbient("rain", true);
    expect([musicOn(), ambientOn("rain")]).toEqual([false, true]);
  });

  it("turning it off lets waiting sound play again", async () => {
    const s = await withMusic();
    s.getState().setOnlyFocus(true);
    s.getState().play();
    s.getState().setFocusing(true);
    s.getState().setFocusing(false);
    s.getState().setOnlyFocus(false);
    expect(musicOn()).toBe(true);
  });
});

describe("after a restart", () => {
  it("keeps album, track and volumes but starts silent and off", async () => {
    let s = await withMusic();
    s.getState().play();
    s.getState().next();
    s.getState().setVolume(0.3);
    s.getState().setAmbient("rain", true, 0.8);
    vi.clearAllMocks();
    s = await launch();
    expect(s.getState()).toMatchObject({ albumPath: "C:\\m\\Jazz", trackPath: "C:\\m\\b.mp3", volume: 0.3, playing: false });
    expect(s.getState().ambient.rain).toEqual({ on: false, volume: 0.8 });
    expect([musicOn(), ambientOn("rain")]).toEqual([false, false]);
  });

  it("with only-while-focusing on, what was playing waits for the next session", async () => {
    let s = await withMusic();
    s.getState().setOnlyFocus(true);
    s.getState().play();
    vi.clearAllMocks();
    s = await launch();
    expect(musicOn()).toBe(false);
    s.getState().setFocusing(true);
    expect(musicOn()).toBe(true);
  });

  it("survives damaged settings", async () => {
    localStorage.setItem("vellum_sound", '{"folders":"x","volume":9,"ambient":{"rain":{"on":true,"volume":-1},"hack":1},"shuffle":"yes"}');
    const s = await launch();
    expect(s.getState()).toMatchObject({ folders: [], volume: 0.6, shuffle: false, playing: false });
    expect(s.getState().ambient.rain).toEqual({ on: false, volume: 0.6 });
    expect(Object.keys(s.getState().ambient)).not.toContain("hack");
  });
});

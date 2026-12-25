import { beforeEach, describe, expect, it, vi } from "vitest";
import { AMBIENT } from "../utils/ambientSounds";
import type { MusicEvents } from "../utils/soundEngine";

const T = (name: string) => ({ name, path: `C:\\m\\${name}.mp3` });
const jazz = { name: "Jazz", path: "C:\\m\\Jazz", tracks: [T("a"), T("b"), T("c")] };
const lofi = { name: "Lo-Fi", path: "C:\\m\\Lo-Fi", tracks: [T("x")] };
let disk: Record<string, unknown>;
let scanned: string[] = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, { folder, id }: { folder: string; id: string }) => {
    if (cmd === "album_folder") return `free\\${id}`;
    scanned.push(folder);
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
  const { useSoundStore: store, albumList, songList } = await import("./useSoundStore");
  await store.getState().refresh();
  return { getState: store.getState, list: () => albumList(store.getState()), songs: () => songList(store.getState()).map((t) => t.name) };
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
const fileOn = (file: string) => (last(engine.setAmbient.mock.calls.filter((c) => c[0] === file))?.[1] ?? 0) > 0;
const ambientOn = (id: string) => AMBIENT.find((a) => a.id === id)!.levels.some((l) => fileOn(l.file));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  disk = { "C:\\m": [jazz, lofi] };
});

describe("albums", () => {
  it("tells Windows the short name of a free song, and the file name of any other", async () => {
    disk = { "free\\piano": [{ name: "Piano", path: "free\\piano", tracks: [T("04 Goldberg Variations_ Aria")] }], "D:\\Piano": [{ name: "Piano", path: "D:\\Piano", tracks: [{ ...T("Goldberg Variations_ Aria"), path: "own" }] }] };
    const s = await launch();
    for (const folder of Object.keys(disk)) await s.getState().addFolder(folder);
    s.getState().selectTrack("own");
    expect(engine.music.load.mock.calls.map((c) => c[1])).toEqual(["Bach: Goldberg Variations, Aria", "Goldberg Variations_ Aria"]);
  });

  it("a folder becomes its albums; the first is chosen but silent", async () => {
    const s = await withMusic();
    expect(s.getState().albums.map((a) => a.name)).toEqual(["Jazz", "Lo-Fi"]);
    expect(s.getState()).toMatchObject({ checked: ["C:\\m\\Jazz"], trackPath: "C:\\m\\a.mp3" });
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
    expect(s.getState()).toMatchObject({ folders: ["C:\\m"], albums: [], missing: ["C:\\m"], checked: ["C:\\m\\Jazz"] });
    await s.getState().removeFolder("C:\\m");
    expect(s.getState()).toMatchObject({ folders: [], missing: [], checked: [], trackPath: null });
  });

  it("removing the folder that plays stops the music, and a new one doesn't start it again", async () => {
    const s = await withMusic();
    disk["N"] = [{ name: "N", path: "N", tracks: [T("n")] }];
    s.getState().play();
    await s.getState().removeFolder("C:\\m");
    expect(musicOn()).toBe(false);
    await s.getState().addFolder("N");
    expect([s.getState().playing, musicOn()]).toEqual([false, false]);
  });

  it("removing another folder leaves the music alone", async () => {
    const s = await withMusic();
    disk["N"] = [{ name: "N", path: "N", tracks: [T("n")] }];
    await s.getState().addFolder("N");
    s.getState().play();
    await s.getState().removeFolder("N");
    expect(musicOn()).toBe(true);
  });

  it("lists an album once when folders overlap, and keeps it while one of them is left", async () => {
    const s = await withMusic();
    disk[jazz.path] = [jazz];
    await s.getState().addFolder(jazz.path);
    expect(s.getState().albums.map((a) => a.name)).toEqual(["Jazz", "Lo-Fi"]);
    await s.getState().removeFolder("C:\\m");
    expect(s.getState().albums.map((a) => a.name)).toEqual(["Jazz"]);
  });

  it("remembers an album on a missing drive even when there is other music", async () => {
    let s = await withMusic();
    disk["N"] = [{ name: "N", path: "N", tracks: [T("n")] }];
    await s.getState().addFolder("N");
    s.getState().playAlbum(lofi.path);
    const m = disk["C:\\m"];
    delete disk["C:\\m"];
    s = await launch();
    expect(s.getState().checked).toEqual([lofi.path]);
    disk["C:\\m"] = m;
    await s.getState().refresh();
    expect(s.getState()).toMatchObject({ checked: [lofi.path], trackPath: "C:\\m\\x.mp3", missing: [] });
  });

  it("a folder removed during a scan stays removed", async () => {
    const s = await withMusic();
    disk["N"] = [{ name: "N", path: "N", tracks: [T("n")] }];
    await s.getState().addFolder("N");
    const scan = s.getState().refresh();
    await Promise.all([s.getState().removeFolder("C:\\m"), scan]);
    expect(s.getState().albums.map((a) => a.name)).toEqual(["N"]);
    expect(s.getState().folders).toEqual(["N"]);
  });

  it("Play on one album plays only that one, from its first track", async () => {
    const s = await withMusic();
    s.getState().play();
    s.getState().playAlbum("C:\\m\\Lo-Fi");
    expect(s.getState().checked).toEqual([lofi.path]);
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

describe("the queue", () => {
  const [a, b, c, x] = ["a", "b", "c", "x"].map((n) => T(n).path);
  /** The songs that follow when each one plays to its end. */
  const follow = (s: Awaited<ReturnType<typeof launch>>, n: number) =>
    Array.from({ length: n }, () => { on.ended(); return s.getState().trackPath; });
  const both = async () => { const s = await withMusic(); s.getState().toggleAlbum(lofi.path); return s; };

  it("is the checked songs of all checked albums, in list order", async () => {
    const s = await both();
    s.getState().toggleSong(b);
    s.getState().play();
    expect(follow(s, 3)).toEqual([c, x, a]);
    s.getState().prev();
    expect(s.getState().trackPath).toBe(x);
    s.getState().next(); s.getState().next();
    expect(s.getState().trackPath).toBe(c);
  });

  it("follows the album list, not the order of checking", async () => {
    const s = await withMusic();
    s.getState().toggleAlbum(jazz.path);
    s.getState().toggleAlbum(lofi.path);
    s.getState().toggleAlbum(jazz.path);
    s.getState().play();
    expect([s.getState().trackPath, ...follow(s, 3)]).toEqual([x, a, b, c]);
  });

  it("still plays an unchecked song when it is clicked, then goes on after it", async () => {
    const s = await both();
    s.getState().toggleSong(b);
    s.getState().selectTrack(b);
    expect([lastLoaded(), musicOn()]).toEqual([b, true]);
    expect(follow(s, 1)).toEqual([c]);
  });

  it("shuffle mixes the albums, each song once a round, and never an unchecked one", async () => {
    const s = await both();
    s.getState().toggleSong(b);
    s.getState().setShuffle(true);
    s.getState().play();
    for (let i = 0; i < 20; i++) {
      expect(new Set([s.getState().trackPath, ...follow(s, 2)])).toEqual(new Set([a, c, x]));
      on.ended();
    }
  });

  it("an album checked in the middle of a shuffle joins the same round", async () => {
    for (let i = 0; i < 20; i++) {
      const s = await withMusic();
      s.getState().setShuffle(true);
      s.getState().play();
      const heard = [s.getState().trackPath, ...follow(s, 1)];
      s.getState().toggleAlbum(lofi.path);
      expect(new Set([...heard, ...follow(s, 2)])).toEqual(new Set([a, b, c, x]));
      localStorage.clear();
    }
  });

  it("shuffle goes back over what was heard", async () => {
    const s = await both();
    s.getState().setShuffle(true);
    s.getState().play();
    const [one, two] = follow(s, 2);
    s.getState().prev();
    expect(s.getState().trackPath).toBe(one);
    s.getState().next();
    expect(s.getState().trackPath).toBe(two);
  });

  it("checking and unchecking never touch the song that plays", async () => {
    const s = await both();
    s.getState().selectTrack(b);
    on.time(30, 200);
    vi.clearAllMocks();
    s.getState().toggleSong(b);
    s.getState().toggleAlbum(jazz.path);
    s.getState().toggleAlbum(lofi.path);
    s.getState().toggleStar(b);
    expect(s.getState()).toMatchObject({ trackPath: b, playing: true, position: 30 });
    expect([engine.music.load, engine.music.pause, engine.music.seek].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
    s.getState().toggleAlbum(lofi.path);
    expect(follow(s, 1)).toEqual([x]);
  });

  it("unchecking a paused song lets it finish, one that has not started is passed over", async () => {
    const s = await withMusic();
    s.getState().toggleSong(a);
    expect([s.getState().trackPath, musicOn()]).toEqual([b, false]);
    s.getState().play();
    on.time(30, 200);
    s.getState().pause();
    s.getState().toggleSong(b);
    s.getState().play();
    expect([s.getState().trackPath, musicOn()]).toEqual([b, true]);
    expect(follow(s, 1)).toEqual([c]);
  });

  it.each(["songs", "album"])("Play says so when no %s are checked, and works again after a check", async (kind) => {
    const s = await withMusic();
    const flip = () => (kind === "album" ? s.getState().toggleAlbum(jazz.path) : [a, b, c].forEach((p) => s.getState().toggleSong(p)));
    flip();
    s.getState().play();
    expect(s.getState()).toMatchObject({ playing: false, error: "No checked songs to play" });
    expect(musicOn()).toBe(false);
    flip();
    expect(s.getState()).toMatchObject({ trackPath: a, error: "" });
    expect(musicOn()).toBe(false); // checking starts nothing
    s.getState().play();
    expect(musicOn()).toBe(true);
  });

  it("Play on an album whose songs are all unchecked stops and says so", async () => {
    const s = await withMusic();
    s.getState().toggleSong(x);
    s.getState().play();
    s.getState().playAlbum(lofi.path);
    expect(s.getState()).toMatchObject({ playing: false, error: "No checked songs to play" });
    expect(musicOn()).toBe(false);
  });

  it("unchecking what waits for focus: the session starts the next song, or nothing", async () => {
    const s = await withMusic();
    s.getState().setOnlyFocus(true);
    s.getState().play();
    s.getState().setFocusing(true); s.getState().setFocusing(false);
    s.getState().toggleSong(a);
    s.getState().setFocusing(true);
    expect([s.getState().trackPath, musicOn()]).toEqual([b, true]);
    s.getState().setFocusing(false);
    s.getState().toggleAlbum(jazz.path);
    s.getState().setFocusing(true);
    s.getState().toggleAlbum(jazz.path);
    expect(musicOn()).toBe(false);
  });

  it("stops with the message when the last song ends and nothing is checked", async () => {
    const s = await withMusic();
    s.getState().play();
    on.time(200, 200);
    s.getState().toggleAlbum(jazz.path);
    expect(musicOn()).toBe(true);
    on.ended();
    expect(s.getState()).toMatchObject({ playing: false, error: "No checked songs to play", position: 0, length: 0 });
    expect(musicOn()).toBe(false);
  });

  it("a late time report does not bring back the times of a song that is gone", async () => {
    const s = await withMusic();
    s.getState().play();
    on.time(30, 200);
    s.getState().toggleAlbum(jazz.path);
    s.getState().next();
    on.time(30, 200); // pausing makes the player report once more
    expect(s.getState()).toMatchObject({ trackPath: null, position: 0, length: 0 });
  });

  it("a click during the scan does not lose the check of a new folder", async () => {
    const s = await withMusic();
    s.getState().toggleAlbum(jazz.path);
    let scanned = () => {};
    disk["N"] = [{ name: "N", path: "N", tracks: [T("n")] }];
    const m = disk["C:\\m"];
    disk["C:\\m"] = new Promise((done) => { scanned = () => done(m); });
    const adding = s.getState().addFolder("N");
    await vi.waitFor(() => expect(s.getState().folders).toContain("N"));
    s.getState().toggleStar(a);
    scanned();
    await adding;
    expect(s.getState()).toMatchObject({ checked: ["N"], trackPath: T("n").path });
  });

  it("Play before the first scan is done waits for it", async () => {
    await withMusic();
    vi.resetModules();
    const { useSoundStore: s } = await import("./useSoundStore");
    const scan = s.getState().refresh();
    s.getState().play();
    expect(s.getState().error).toBe("");
    await scan;
    expect([s.getState().trackPath, musicOn()]).toEqual([a, true]);
  });

  it("a broken unchecked song does not stop the good ones", async () => {
    const s = await both();
    s.getState().toggleSong(b);
    s.getState().selectTrack(b);
    on.failed();
    expect([s.getState().trackPath, musicOn()]).toEqual([c, true]);
    on.failed(); on.failed(); on.failed();
    expect(s.getState()).toMatchObject({ playing: false, error: "None of these files can be played" });
  });

  describe("a song pressed in an album that is not checked", () => {
    it.each([["another album is", [lofi.path]], ["nothing is", []]])("goes on through that album when %s checked, and checks nothing", async (_, checked) => {
      const s = await both();
      s.getState().toggleAlbum(jazz.path);
      if (!checked.length) s.getState().toggleAlbum(lofi.path);
      s.getState().toggleSong(b);
      s.getState().selectTrack(a);
      expect(follow(s, 2)).toEqual([c, a]);
      s.getState().prev();
      expect([s.getState().trackPath, musicOn()]).toEqual([c, true]);
      expect(s.getState()).toMatchObject({ checked, error: "" });
    });

    it("shuffles that album only", async () => {
      const s = await both();
      s.getState().toggleAlbum(jazz.path);
      s.getState().setShuffle(true);
      s.getState().selectTrack(a);
      expect(new Set([a, ...follow(s, 2)])).toEqual(new Set([a, b, c]));
    });

    it("goes back to the checked ones once an album is checked, or a song of a checked one is pressed", async () => {
      const s = await both();
      s.getState().toggleAlbum(jazz.path);
      s.getState().selectTrack(a);
      s.getState().toggleAlbum(lofi.path);
      expect(follow(s, 1)).toEqual([b]); // unchecking says nothing about this album
      s.getState().toggleAlbum(lofi.path);
      expect([s.getState().trackPath, ...follow(s, 1)]).toEqual([b, x]);
      s.getState().selectTrack(a);
      s.getState().selectTrack(x);
      expect(follow(s, 1)).toEqual([x]);
    });

    it("goes on with the next favorite when it was pressed in Favorites", async () => {
      const s = await withMusic();
      [a, c, x].forEach((p) => s.getState().toggleStar(p));
      s.getState().selectTrack(c, "favorites");
      expect(follow(s, 2)).toEqual([x, a]);
    });

    it("falls back to the checked ones when that album is gone, also once it is back", async () => {
      const s = await both();
      s.getState().toggleAlbum(jazz.path);
      s.getState().selectTrack(a);
      disk["C:\\m"] = [lofi];
      await s.getState().refresh();
      expect(s.getState().trackPath).toBe(x);
      disk["C:\\m"] = [jazz, lofi];
      await s.getState().refresh();
      expect(follow(s, 1)).toEqual([x]);
    });

    it("letting go of all its songs leaves the next checked one ready", async () => {
      const s = await both();
      s.getState().toggleAlbum(jazz.path);
      s.getState().selectTrack(a);
      s.getState().letGo([a, b, c]);
      expect(s.getState()).toMatchObject({ playing: false, trackPath: x });
    });
  });

  it("shuffle finds the only file that works", async () => {
    const s = await both();
    s.getState().setShuffle(true);
    s.getState().play();
    for (let i = 0; i < 12 && s.getState().trackPath !== x; i++) on.failed();
    expect([s.getState().trackPath, musicOn()]).toEqual([x, true]);
  });

  it("a new folder is checked only when nothing else is", async () => {
    const s = await withMusic();
    disk["N"] = [{ name: "N", path: "N", tracks: [T("n")] }];
    await s.getState().addFolder("N");
    expect(s.getState().checked).toEqual([jazz.path]);
    s.getState().toggleAlbum(jazz.path);
    await s.getState().removeFolder("N");
    await s.getState().addFolder("N");
    expect(s.getState().checked).toEqual(["N"]);
  });

  it("adding a folder that is back scans it again", async () => {
    const s = await withMusic();
    s.getState().toggleAlbum(jazz.path);
    const m = disk["C:\\m"];
    disk = {};
    await s.getState().refresh();
    expect(s.getState().missing).toEqual(["C:\\m"]);
    disk["C:\\m"] = m;
    await s.getState().addFolder("C:\\m");
    expect(s.getState()).toMatchObject({ folders: ["C:\\m"], missing: [], checked: [jazz.path] });
  });

  describe("favorites", () => {
    it("sit on top of the list with the starred songs, and are forgotten with the last star", async () => {
      const s = await both();
      expect(s.list()[0]).toEqual({ name: "Favorites", path: "favorites", tracks: [] });
      s.getState().toggleAlbum("favorites");
      expect(s.getState().checked).not.toContain("favorites");
      s.getState().toggleStar(x); s.getState().toggleStar(b);
      expect(s.list().map((l) => [l.name, l.tracks.map((t) => t.name)])).toEqual([["Favorites", ["b", "x"]], ["Jazz", ["a", "b", "c"]], ["Lo-Fi", ["x"]]]);
      s.getState().toggleAlbum("favorites");
      expect(s.getState().checked).toContain("favorites");
      s.getState().toggleStar(x); s.getState().toggleStar(b);
      expect(s.getState().checked).not.toContain("favorites");
    });

    it("play first, and a song that is also in an album plays once", async () => {
      const s = await withMusic();
      s.getState().toggleStar(x); s.getState().toggleStar(c);
      s.getState().toggleAlbum("favorites");
      expect(s.songs()).toEqual(["c", "x", "a", "b"]);
      s.getState().selectTrack(c);
      expect(follow(s, 4)).toEqual([x, a, b, c]);
    });

    it("can play alone, without the unchecked ones", async () => {
      const s = await withMusic();
      [a, b, c, x].forEach((p) => s.getState().toggleStar(p));
      s.getState().playAlbum("favorites");
      s.getState().toggleSong(b);
      expect([s.getState().trackPath, ...follow(s, 3)]).toEqual([a, c, x, a]);
    });

    it("unstarring the song that plays goes on with the next favorite", async () => {
      const s = await withMusic();
      [a, c, x].forEach((p) => s.getState().toggleStar(p));
      s.getState().playAlbum("favorites");
      expect(follow(s, 1)).toEqual([c]);
      s.getState().toggleStar(c);
      expect([s.getState().trackPath, musicOn()]).toEqual([c, true]);
      expect(follow(s, 1)).toEqual([x]);
    });
  });

  it("checks and stars survive a restart and a missing folder", async () => {
    let s = await both();
    s.getState().toggleSong(b); s.getState().toggleStar(c);
    s.getState().toggleAlbum("favorites");
    const kept = { checked: [jazz.path, lofi.path, "favorites"], skipped: [b], starred: [c] };
    const m = disk["C:\\m"];
    disk = {};
    s = await launch();
    expect(s.getState()).toMatchObject(kept);
    disk["C:\\m"] = m;
    s = await launch();
    expect(s.getState()).toMatchObject(kept);
    expect(musicOn()).toBe(false);
  });

  it("the one album saved by an older version becomes the checked one", async () => {
    localStorage.setItem("vellum_sound", JSON.stringify({ folders: ["C:\\m"], albumPath: lofi.path, trackPath: x }));
    const s = await launch();
    expect(s.getState()).toMatchObject({ checked: [lofi.path], skipped: [], starred: [], trackPath: x });
  });

  it("unchecking everything is remembered too", async () => {
    let s = await withMusic();
    s.getState().toggleAlbum(jazz.path);
    s = await launch();
    expect(s.getState()).toMatchObject({ checked: [], trackPath: null });
  });
});

describe("one folder at a time", () => {
  const [a, b, c, x] = ["a", "b", "c", "x"].map((n) => T(n).path);
  const N = { name: "N", path: "N", tracks: [T("n")] };
  const two = async () => { const s = await withMusic(); disk["N"] = [N]; await s.getState().addFolder("N"); return s; };

  it("a rescan of one folder reads no other, and keeps their place", async () => {
    const s = await two();
    disk["C:\\m"] = [jazz, { ...lofi, tracks: [T("x"), T("y")] }];
    scanned = [];
    await s.getState().refresh("C:\\m");
    expect(scanned).toEqual(["C:\\m"]);
    expect(s.getState().albums.map((l) => [l.name, l.tracks.length])).toEqual([["Jazz", 3], ["Lo-Fi", 2], ["N", 1]]);
  });

  it("a slow older scan does not hide what a newer one found", async () => {
    const s = await two();
    let finish = () => {};
    disk["N"] = new Promise((done) => { finish = () => done([N]); });
    scanned = [];
    const old = s.getState().refresh();
    await vi.waitFor(() => expect(scanned).toEqual(["C:\\m", "N"]));
    disk["N"] = [{ ...N, tracks: [T("n"), T("new")] }];
    const newer = s.getState().refresh("N");
    await new Promise((r) => setTimeout(r));
    finish();
    await Promise.all([old, newer]);
    expect(s.getState().albums[2].tracks.map((t) => t.name)).toEqual(["n", "new"]);
  });

  it("letting go of the song that plays stops the music, with the next song ready", async () => {
    const s = await withMusic();
    s.getState().selectTrack(b);
    on.time(30, 200);
    s.getState().letGo([b]);
    expect(s.getState()).toMatchObject({ playing: false, trackPath: c, position: 0, length: 0 });
    expect([lastLoaded(), musicOn()]).toEqual([c, false]);
    disk["C:\\m"] = [{ ...jazz, tracks: [T("a"), T("c")] }, lofi];
    await s.getState().refresh("C:\\m");
    expect([s.getState().trackPath, musicOn()]).toEqual([c, false]);
  });

  it("letting go of the only checked song leaves the player empty", async () => {
    const s = await withMusic();
    s.getState().playAlbum(lofi.path);
    s.getState().letGo([x]);
    expect(s.getState()).toMatchObject({ playing: false, trackPath: null });
    expect(musicOn()).toBe(false);
  });

  it("letting go of another song does not touch the music, forgets its box and keeps its star", async () => {
    const s = await withMusic();
    s.getState().play();
    s.getState().toggleSong(b); s.getState().toggleSong(c); s.getState().toggleStar(b);
    s.getState().letGo([b]);
    expect(s.getState()).toMatchObject({ playing: true, trackPath: a, skipped: [c], starred: [b] });
    expect(musicOn()).toBe(true);
  });

  it("a folder can be added without checking anything", async () => {
    const s = await launch();
    await s.getState().addFolder("C:\\m", false);
    expect(s.getState()).toMatchObject({ folders: ["C:\\m"], checked: [], trackPath: null });
  });
});

it("plays a free album in the order of the list, whatever the numbers on disk; other files come last", async () => {
  const { FREE_ALBUMS } = await import("../utils/albums");
  const { id, name, tracks: [one, two, three] } = FREE_ALBUMS[0], F = `free\\${id}`;
  const files = [`01 ${three.title}`, `02 ${one.title}`, "03 mine", `04 ${two.title}`];
  disk[F] = [{ name, path: F, tracks: files.map(T) }];
  const s = await launch();
  await s.getState().addFolder(F);
  expect(s.songs()).toEqual([files[1], files[3], files[0], files[2]]);
  expect(s.getState().trackPath).toBe(T(files[1]).path);
});

it("remembers the form of the player; it starts as the panel", async () => {
  let s = await launch();
  expect(s.getState().form).toBe("panel");
  s.getState().setForm("bar");
  s = await launch();
  expect(s.getState().form).toBe("bar");
  localStorage.setItem("vellum_sound", JSON.stringify({ form: "round" }));
  expect((await launch()).getState().form).toBe("panel");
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
  s.getState().toggleAlbum(lofi.path);
  s.getState().toggleAlbum(jazz.path);
  expect(s.getState()).toMatchObject({ trackPath: "C:\\m\\x.mp3", position: 0, length: 0 });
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

it("media keys go through the player, so it never disagrees with the speakers", async () => {
  const s = await withMusic();
  on.play();
  expect([s.getState().playing, musicOn()]).toEqual([true, true]);
  on.next();
  expect(s.getState().trackPath).toBe("C:\\m\\b.mp3");
  on.prev();
  expect(s.getState().trackPath).toBe("C:\\m\\a.mp3");
  on.pause();
  s.getState().setAmbient("rain", true);
  expect([s.getState().playing, musicOn()]).toEqual([false, false]);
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

describe("ambient levels", () => {
  it("plays one level at a time, switches while playing, and keeps the volume", async () => {
    const s = await launch();
    s.getState().setAmbient("rain-car", true, 0.4);
    expect(["rain-car-1", "rain-car-2", "rain-car-3"].map(fileOn)).toEqual([false, true, false]);
    s.getState().setAmbientLevel("rain-car", 2);
    expect(["rain-car-1", "rain-car-2", "rain-car-3"].map(fileOn)).toEqual([false, false, true]);
    expect(last(engine.setAmbient.mock.calls.filter((c) => c[0] === "rain-car-3"))![1]).toBe(0.4);
  });

  it("choosing a level of a silent sound does not start it, and is remembered", async () => {
    let s = await launch();
    s.getState().setAmbientLevel("birds", 2);
    expect(ambientOn("birds")).toBe(false);
    s = await launch();
    expect(s.getState().ambient.birds).toEqual({ on: false, volume: 0.6, level: 2 });
  });

  it.each([[7], [-1], [1.5], ["2"], [null]])("a damaged level (%j) becomes the usual one", async (level) => {
    localStorage.setItem("vellum_sound", JSON.stringify({ ambient: { rain: { volume: 0.5, level } } }));
    expect((await launch()).getState().ambient.rain).toEqual({ on: false, volume: 0.5, level: 1 });
  });

  it("every level has its own file name and every sound a usual level that exists", () => {
    const files = AMBIENT.flatMap((a) => a.levels.map((l) => l.file));
    expect(new Set(files).size).toBe(files.length);
    expect(AMBIENT.every((a) => a.levels[a.usual] !== undefined)).toBe(true);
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
    expect(s.getState()).toMatchObject({ checked: ["C:\\m\\Jazz"], trackPath: "C:\\m\\b.mp3", volume: 0.3, playing: false });
    expect(s.getState().ambient.rain).toEqual({ on: false, volume: 0.8, level: 1 });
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
    localStorage.setItem("vellum_sound", '{"folders":"x","checked":5,"skipped":[1],"starred":{},"volume":9,"ambient":{"rain":{"on":true,"volume":-1},"hack":1},"shuffle":"yes"}');
    const s = await launch();
    expect(s.getState()).toMatchObject({ folders: [], checked: [], skipped: [], starred: [], volume: 0.6, shuffle: false, playing: false });
    expect(s.getState().ambient.rain).toEqual({ on: false, volume: 0.6, level: 1 });
    expect(Object.keys(s.getState().ambient)).not.toContain("hack");
  });
});

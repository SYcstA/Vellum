import { beforeEach, describe, expect, it, vi } from "vitest";

/* The real player and the real albums.ts run on this disk; only Rust and the speakers are played by the test. */
type Run = { id: string; title: string; progress: (done: number) => void; ok: () => void; fail: (message: string) => void };
type File = { name: string; path: string; bytes: number };
const h = vi.hoisted(() => ({
  disk: {} as Record<string, File[]>,
  runs: [] as Run[],
  calls: [] as string[],
  deleteFails: false,
  busy: "",
  listener: (_: unknown) => {},
}));
const M = "C:\\music\\";
const file = (folder: string, name: string, bytes: number): File => ({ name, path: `${folder}\\${name}`, bytes });

vi.mock("../assets/albums.json", () => ({
  default: [["a", 3], ["b", 1], ["c", 2]].map(([id, n]) => ({
    id, name: String(id).toUpperCase(), artist: "x",
    tracks: Array.from({ length: Number(n) }, (_, i) => ({ title: `${id}${i + 1}`, artist: "x", file: `${id}${i + 1}.m4a`, bytes: 10, sha256: "", licence: "CC0", source: "" })),
  })),
}));
vi.mock("../assets/released-songs.json", () => ({ default: { a: [{ title: "old", artist: "y", licence: "CC0", source: "" }] } }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async (_: string, on: (e: unknown) => void) => { h.listener = on; return () => {}; } }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({}) }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: any) => {
    const folder = M + String(args.id).toUpperCase();
    if (cmd === "album_folder") return folder;
    if (cmd === "list_audio") {
      const tracks = h.disk[args.folder];
      if (!tracks) throw "Folder not found";
      return tracks.length ? [{ name: args.folder.split("\\").pop(), path: args.folder, tracks: [...tracks] }] : [];
    }
    h.calls.push([cmd, args.id, args.title ?? args.titles?.join("+")].filter(Boolean).join(" "));
    if (cmd === "download_song") return new Promise<string>((resolve, reject) => {
      h.busy = args.id;
      h.runs.push({
        id: args.id, title: args.title,
        progress: (done) => h.listener({ payload: { id: args.id, title: args.title, done, total: 10 } }),
        ok: () => { (h.disk[folder] ??= []).push(file(folder, `0${args.title.slice(1)} ${args.title}`, 10)); h.busy = ""; resolve(folder); },
        fail: (message) => { h.busy = ""; reject(message); },
      });
    });
    if (cmd === "cancel_download") setTimeout(() => last().fail("Cancelled")); // the download notices a little later
    if (cmd === "remove_songs") {
      if (h.busy === args.id) throw "Already downloading";
      if (h.deleteFails) throw "File in use";
      const left = h.disk[folder].filter((f) => !/^\d+ (a|b|c|old)/.test(f.name) || (args.titles && !args.titles.includes(f.name.slice(3))));
      if (left.length) h.disk[folder] = left;
      else delete h.disk[folder];
    }
  },
}));
const engine = vi.hoisted(() => ({ loads: [] as string[], playing: false }));
vi.mock("../utils/soundEngine", () => ({
  duck: () => {}, setAmbient: () => {}, onMusic: () => {},
  music: { load: (p: string) => { engine.loads.push(p); }, play: () => { engine.playing = true; }, pause: () => { engine.playing = false; }, seek: () => {}, setVolume: () => {} },
}));

let store: typeof import("./useAlbumStore").useAlbumStore;
let player: typeof import("./useSoundStore").useSoundStore;
let app: typeof import("./useAppStore").useAppStore;
let songsOf: typeof import("./useAlbumStore").songsOf;
const get = () => store.getState();
const last = () => h.runs[h.runs.length - 1];
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r)); };
const downloads = () => h.runs.map((r) => r.title);
const states = (id: string) => songsOf(id, get(), player.getState()).map((s) => `${s.title} ${s.state}`);

/** Fresh modules = fresh app start, with the scan and `load` as in useSoundSync. */
async function launch() {
  vi.resetModules();
  ({ useAlbumStore: store, songsOf } = await import("./useAlbumStore"));
  ({ useSoundStore: player } = await import("./useSoundStore"));
  ({ useAppStore: app } = await import("./useAppStore"));
  await player.getState().refresh();
  await get().load();
}
beforeEach(async () => {
  localStorage.clear();
  h.disk = {}; h.runs = []; h.calls = []; h.deleteFails = false; h.busy = ""; engine.loads = []; engine.playing = false;
  await launch();
});

describe("downloads", () => {
  it("runs song after song, album after album, in the order asked", async () => {
    get().download("a"); get().download("b"); await flush();
    expect(downloads()).toEqual(["a1"]);
    expect([get().jobs.a.state, get().jobs.b.state, get().jobs.c]).toEqual(["downloading", "waiting", undefined]);
    expect(states("a")).toEqual(["a1 loading", "a2 queued", "a3 queued"]);
    for (let i = 0; i < 4; i++) { last().ok(); await flush(); }
    expect(downloads()).toEqual(["a1", "a2", "a3", "b1"]);
    expect(get().jobs).toEqual({});
    expect([states("a"), states("b")]).toEqual([["a1 here", "a2 here", "a3 here"], ["b1 here"]]);
  });

  it("each song can be played as soon as it is there", async () => {
    get().download("a"); await flush();
    last().ok(); await flush();
    expect(states("a")).toEqual(["a1 here", "a2 loading", "a3 queued"]);
    expect(player.getState().albums[0].tracks.map((t) => t.name)).toEqual(["01 a1"]);
    last().ok(); await flush();
    expect(player.getState().albums[0].tracks.map((t) => t.name)).toEqual(["01 a1", "02 a2"]);
  });

  it("fetches only the songs asked for, and counts only those", async () => {
    get().download("a", ["a3", "a1", "nothing"]); await flush();
    last().progress(5);
    expect(get().jobs.a).toMatchObject({ state: "downloading", done: 5, total: 20 });
    last().ok(); await flush();
    last().progress(1);
    expect(get().jobs.a).toMatchObject({ done: 11, total: 20 });
    last().ok(); await flush();
    expect(downloads()).toEqual(["a1", "a3"]);
    expect(states("a")).toEqual(["a1 here", "a2 missing", "a3 here"]);
  });

  it("fetches the rest of an album without what is there", async () => {
    h.disk[M + "A"] = [file(M + "A", "09 a2", 10)];
    await launch();
    get().download("a"); await flush();
    expect(get().jobs.a.total).toBe(20);
    last().ok(); await flush(); last().ok(); await flush();
    expect(downloads()).toEqual(["a1", "a3"]);
  });

  it("does not fetch a song twice, and takes more songs while it runs", async () => {
    get().download("a", ["a1"]); get().download("a", ["a1"]); get().download("a", ["a1", "a2"]); await flush();
    expect(get().jobs.a.total).toBe(20);
    last().ok(); await flush(); last().ok(); await flush();
    get().download("a", ["a1"]); await flush();
    expect(downloads()).toEqual(["a1", "a2"]);
  });

  it("cancel stops the album, keeps finished songs and goes on to the next", async () => {
    get().download("a"); get().download("b"); await flush();
    last().ok(); await flush();
    get().cancel("a"); await flush();
    expect(get().jobs.a).toBeUndefined();
    expect(states("a")).toEqual(["a1 here", "a2 missing", "a3 missing"]);
    expect(downloads()).toEqual(["a1", "a2", "b1"]);
  });

  it("cancels a waiting album without touching the running one, or everything at once", async () => {
    get().download("a"); get().download("b"); get().download("c"); await flush();
    get().cancel("b");
    expect(get().jobs.b).toBeUndefined();
    expect(h.calls).not.toContain("cancel_download b");
    get().cancel(); await flush();
    expect(get().jobs).toEqual({});
    expect(get().progress).toBeNull();
    expect(downloads()).toEqual(["a1"]);
  });

  it("can be asked again right after a cancel", async () => {
    get().download("a", ["a1"]); await flush();
    get().cancel("a"); get().download("a", ["a1"]); await flush();
    expect(downloads()).toEqual(["a1", "a1"]);
    last().ok(); await flush();
    expect([states("a")[0], get().jobs.a]).toEqual(["a1 here", undefined]);
  });

  it("a damaged song does not stop the others; Retry fetches only that one", async () => {
    get().download("a", ["a1", "a2"]); await flush();
    last().fail("Download was damaged"); await flush();
    expect(states("a")).toEqual(["a1 failed", "a2 loading", "a3 missing"]);
    last().ok(); await flush();
    expect(get().jobs.a).toMatchObject({ state: "error", op: "download", message: "Download was damaged" });
    expect(songsOf("a", get(), player.getState())[0].message).toBe("Download was damaged");
    get().retry("a"); await flush();
    expect(downloads()).toEqual(["a1", "a2", "a1"]);
    expect(get().progress).toEqual({ done: 0, total: 10 });
    last().ok(); await flush();
    expect(get().jobs.a).toBeUndefined();
  });

  it.each(["No connection", "Not enough disk space", "Could not save the file"])("%s ends the album at once and tries the next", async (message) => {
    get().download("a"); get().download("b"); await flush();
    last().fail(message); await flush();
    expect(downloads()).toEqual(["a1", "b1"]);
    expect(states("a")).toEqual(["a1 failed", "a2 failed", "a3 failed"]);
    last().fail(message); await flush();
    expect(get().progress).toBeNull();
    get().retry(); await flush();
    expect(get().jobs).toMatchObject({ a: { state: "downloading", total: 30 }, b: { state: "waiting" } });
  });

  it("shows the progress of everything, and it never goes back", async () => {
    get().download("a"); get().download("b"); await flush();
    const seen = [get().progress!.done];
    for (let i = 0; i < 3; i++) { last().progress(6); seen.push(get().progress!.done); last().ok(); await flush(); seen.push(get().progress!.done); }
    expect(seen).toEqual([0, 6, 10, 16, 20, 26, 30]);
    expect(get().progress).toEqual({ done: 30, total: 40 });
    last().ok(); await flush();
    expect(get().progress).toBeNull();
    get().download("c"); await flush();
    expect(get().progress).toEqual({ done: 0, total: 20 });
  });

  it("shows the player's reason when the folder can't be added", async () => {
    get().download("b"); await flush();
    const { ok } = last();
    ok(); h.disk[M + "B"] = []; await flush();
    expect(get().jobs.b).toMatchObject({ state: "error", message: "No audio files in this folder" });
  });
});

describe("what is checked", () => {
  it("only the first new album, and nothing starts to play", async () => {
    get().download("b"); get().download("c", ["c1"]); await flush();
    last().ok(); await flush(); last().ok(); await flush();
    expect(player.getState()).toMatchObject({ checked: [M + "B"], folders: [M + "B", M + "C"], playing: false });
  });

  it("a song added to an album that is there does not check it", async () => {
    get().download("c", ["c1"]); await flush(); last().ok(); await flush();
    player.getState().toggleAlbum(M + "C");
    get().download("c", ["c2"]); await flush(); last().ok(); await flush();
    expect(player.getState().checked).toEqual([]);
  });
});

describe("removing", () => {
  const with3 = async () => { get().download("a"); await flush(); for (let i = 0; i < 3; i++) { last().ok(); await flush(); } h.calls = []; };
  const path = (name: string) => `${M}A\\${name}`;

  it("one song: the music stops if it is that one, the next one is ready, and it can be fetched again", async () => {
    await with3();
    player.getState().selectTrack(path("02 a2"));
    expect(engine.playing).toBe(true);
    await get().remove("a", ["a2"]);
    expect(h.calls).toEqual(["remove_songs a a2"]);
    expect(states("a")).toEqual(["a1 here", "a2 missing", "a3 here"]);
    expect(player.getState()).toMatchObject({ playing: false, trackPath: path("03 a3"), checked: [M + "A"] });
    expect(engine.playing).toBe(false);
    get().download("a", ["a2"]); await flush(); last().ok(); await flush();
    expect(states("a")[1]).toBe("a2 here");
  });

  it("another song: the music goes on", async () => {
    await with3();
    player.getState().selectTrack(path("02 a2"));
    await get().remove("a", ["a1"]);
    expect([player.getState().trackPath, engine.playing]).toEqual([path("02 a2"), true]);
  });

  it("the whole album leaves the player, also with its last song", async () => {
    await with3();
    player.getState().play();
    await get().remove("a");
    expect(h.calls).toEqual(["remove_songs a"]);
    expect(player.getState()).toMatchObject({ folders: [], albums: [], missing: [], checked: [], trackPath: null, playing: false });
    expect(engine.playing).toBe(false);
    get().download("b"); await flush(); last().ok(); await flush();
    await get().remove("b", ["b1"]);
    expect(player.getState().folders).toEqual([]);
  });

  it("a failed delete keeps the songs in the list, and Retry removes the same ones", async () => {
    await with3();
    h.deleteFails = true;
    await get().remove("a", ["a2"]);
    expect(get().jobs.a).toMatchObject({ state: "error", op: "remove", message: "File in use" });
    expect(states("a")).toEqual(["a1 here", "a2 here", "a3 here"]);
    h.deleteFails = false;
    get().retry("a"); await flush();
    expect(h.calls).toEqual(["remove_songs a a2", "remove_songs a a2"]);
    expect([states("a")[1], get().jobs.a]).toEqual(["a2 missing", undefined]);
  });

  it("waits for a cancelled download, and does nothing during one", async () => {
    await with3();
    await get().remove("a", ["a3"]);
    get().download("a"); await flush();
    h.calls = [];
    await get().remove("a");
    expect(h.calls).toEqual([]);
    get().cancel("a");
    await get().remove("a");
    expect(h.calls).toEqual(["cancel_download a", "remove_songs a"]);
    expect(player.getState().folders).toEqual([]);
  });

  it("a song that left the list plays and can be removed; the user's own file there cannot", async () => {
    h.disk[M + "A"] = [file(M + "A", "05 old", 7), file(M + "A", "mine", 8)];
    await launch();
    expect(songsOf("a", get(), player.getState()).slice(3).map((s) => [s.title, s.state, s.listed, s.ours])).toEqual([["old", "here", false, true], ["mine", "here", false, false]]);
    await get().remove("a", ["old"]);
    expect(h.disk[M + "A"].map((f) => f.name)).toEqual(["mine"]);
  });
});

describe("at the start", () => {
  it("finds albums that are on disk but not in the player, and checks nothing", async () => {
    h.disk = { [M + "B"]: [file(M + "B", "01 b1", 10)], [M + "C"]: [file(M + "C", "holiday", 10)] };
    await launch();
    expect(player.getState()).toMatchObject({ folders: [M + "B"], checked: [] });
    expect(states("b")).toEqual(["b1 here"]);
  });

  it("drops a free album whose files are gone, but no other missing folder", async () => {
    localStorage.setItem("vellum_sound", JSON.stringify({ folders: [M + "A", "D:\\mine"], checked: [M + "A", "D:\\mine"] }));
    await launch();
    expect(player.getState()).toMatchObject({ folders: ["D:\\mine"], missing: ["D:\\mine"], checked: ["D:\\mine"] });
  });

  it("keeps everything v0.4.0 saved", async () => {
    h.disk = { [M + "A"]: [file(M + "A", "01 a1", 10), file(M + "A", "02 a2", 10)], "D:\\mine": [file("D:\\mine", "x", 1)] };
    const saved = { folders: ["D:\\mine", M + "A"], checked: ["favorites", M + "A"], skipped: [`${M}A\\01 a1`], starred: [`${M}A\\02 a2`], trackPath: `${M}A\\02 a2`, volume: 0.3, shuffle: true };
    localStorage.setItem("vellum_sound", JSON.stringify(saved));
    await launch();
    expect(player.getState()).toMatchObject(saved);
    get().play("a");
    expect(player.getState()).toMatchObject({ checked: [M + "A"], playing: true });
  });
});

describe("the choice of songs on a new install", () => {
  const loaded = (tasks: unknown[] = [], notes: unknown[] = []) => app.setState({ loaded: true, tasks, notes } as never);

  it("opens once, when the data is loaded", async () => {
    get().openSongChoice();
    expect(get().songChoice).toBe("pending");
    loaded();
    get().openSongChoice();
    expect(get().songChoice).toBe("open");
    get().closeSongChoice();
    get().openSongChoice();
    expect(get().songChoice).toBe("done");
    await launch(); loaded();
    get().openSongChoice();
    expect(get().songChoice).toBe("done");
  });

  it("still opens after a first start that only showed a reminder", async () => {
    localStorage.setItem("vellum_seeded", "true"); // written by that start, after the store was made
    await launch(); loaded();
    get().openSongChoice();
    expect(get().songChoice).toBe("open");
  });

  it.each(["vellum_seeded", "vellum_first_open"])("never opens for someone who updates (%s)", async (key) => {
    localStorage.clear();
    localStorage.setItem(key, "true");
    await launch(); loaded();
    get().openSongChoice();
    expect(get().songChoice).toBe("done");
  });

  it.each([["tasks", () => loaded([{}])], ["notes", () => loaded([], [{}])], ["folders", () => { loaded(); player.setState({ folders: ["D:\\mine"] }); }]])("does not open when there are %s", async (_, fill) => {
    fill();
    get().openSongChoice();
    expect(get().songChoice).toBe("done");
  });
});

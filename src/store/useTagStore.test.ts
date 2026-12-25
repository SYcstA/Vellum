import { beforeEach, describe, expect, it, vi } from "vitest";

type Tags = { title: string | null; artist: string | null; picture: boolean };
const h = vi.hoisted(() => ({
  albums: [] as { name: string; path: string; tracks: { name: string; path: string; bytes: number; modified: number }[] }[],
  tags: {} as Record<string, Tags>,
  pictures: {} as Record<string, string>, covers: {} as Record<string, string>, images: {} as Record<string, string>,
  perTurn: 500, asked: [] as string[][], opened: [] as string[], slow: null as Promise<void> | null, name: vi.fn(),
  /** Files that can not be read now. */
  locked: [] as string[],
}));
const bytes = (s = "") => new TextEncoder().encode(s).buffer;
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, a: any) => {
    if (cmd === "album_folder") return `C:\\free\\${a.id}`;
    if (cmd === "list_audio") return h.albums;
    if (cmd === "song_tags") { h.asked.push(a.paths); return a.paths.slice(0, h.perTurn).map((p: string) => (h.locked.includes(p) ? null : h.tags[p] ?? { title: null, artist: null, picture: false })); }
    if (cmd === "song_picture") { h.opened.push(a.path); await h.slow; if (h.locked.includes(a.path)) throw "This song can't be read now"; return bytes(h.pictures[a.path]); }
    if (cmd === "album_cover") return bytes(h.covers[a.album]);
    if (cmd === "image_file") { if (!h.images[a.path]) throw "Use a JPEG, PNG or WebP image"; return bytes(h.images[a.path]); }
    if (cmd === "set_album_cover") { if (a.picture) h.covers[a.album] = String.fromCharCode(...a.picture); else delete h.covers[a.album]; }
    if (cmd === "forget_music") h.covers = {};
  },
}));
vi.mock("../utils/soundEngine", () => ({
  setAmbient: () => {}, onMusic: () => {}, music: { load: () => {}, play: () => {}, pause: () => {}, seek: () => {}, setVolume: () => {}, name: h.name },
}));
vi.mock("../utils/picture", () => ({
  smallCopy: async (image: ArrayBuffer) => {
    const s = new TextDecoder().decode(image);
    if (s === "damaged") throw "This image is damaged";
    return { small: s, arrayBuffer: async () => bytes(`small ${s}`) };
  },
}));

const M = "D:\\Mine\\";
const track = (album: string, name: string, modified = 1) => ({ name, path: `${M}${album}\\${name}.mp3`, bytes: 9, modified });
const album = (name: string, ...songs: string[]) => ({ name, path: M + name, tracks: songs.map((s) => track(name, s)) });
const has = (title: string | null, picture = false): Tags => ({ title, artist: null, picture });
/** What each address shows; a taken back one shows nothing. */
let shown: Map<string, string>;
let player: typeof import("./useSoundStore").useSoundStore;
let store: typeof import("./useTagStore").useTagStore;
const picture = (url?: string) => (url === undefined ? undefined : shown.get(url) ?? "gone");
const cover = (name: string) => { const a = store.getState().albums[M + name]; return a && [picture(a.url), a.chosen]; };

async function launch() {
  localStorage.setItem("vellum_sound", JSON.stringify({ folders: ["D:\\Mine"] }));
  vi.resetModules();
  ({ useSoundStore: player } = await import("./useSoundStore"));
  ({ useTagStore: store } = await import("./useTagStore"));
  await player.getState().refresh();
}
beforeEach(() => {
  localStorage.clear();
  Object.assign(h, { albums: [album("One", "a", "b", "c"), album("Two", "x")], tags: {}, pictures: {}, covers: {}, images: {}, perTurn: 500, asked: [], opened: [], slow: null, locked: [] });
  h.name.mockClear();
  shown = new Map();
  let n = 0;
  URL.createObjectURL = (b: any) => { const url = `blob:${++n}`; shown.set(url, b.small ?? "stored"); return url; };
  URL.revokeObjectURL = (url) => { shown.delete(url); };
});

describe("reading", () => {
  it("asks again for what did not fit in one turn, and never twice for the same file", async () => {
    h.perTurn = 3;
    h.tags = { [`${M}One\\a.mp3`]: has("Ａ"), [`${M}Two\\x.mp3`]: has("X", true) };
    await launch();
    await store.getState().read();
    expect(h.asked.map((p) => p.length)).toEqual([4, 1]);
    expect(store.getState().songs).toMatchObject({ [`${M}One\\a.mp3`]: has("Ａ"), [`${M}One\\b.mp3`]: has(null), [`${M}Two\\x.mp3`]: has("X", true) });
    await player.getState().refresh();
    await store.getState().read();
    expect(h.asked).toHaveLength(2);
    h.albums[0].tracks[1] = track("One", "b", 2);
    h.tags[`${M}One\\b.mp3`] = has("New");
    await player.getState().refresh();
    await store.getState().read();
    expect(h.asked[2]).toEqual([`${M}One\\b.mp3`]);
    expect(store.getState().songs[`${M}One\\b.mp3`].title).toBe("New");
  });

  it("starts with the album that plays and leaves the free ones out", async () => {
    await launch();
    player.setState({ trackPath: `${M}Two\\x.mp3` });
    const { useAlbumStore } = await import("./useAlbumStore");
    useAlbumStore.setState({ paths: { a: `${M}One` } });
    await store.getState().read();
    expect(h.asked).toEqual([[`${M}Two\\x.mp3`]]);
    useAlbumStore.setState({ paths: {} });
    player.setState({ albums: [...h.albums, album("Three", "z")] });
    await store.getState().read();
    expect(h.asked[1]).toEqual(["a", "b", "c"].map((s) => `${M}One\\${s}.mp3`).concat(`${M}Three\\z.mp3`));
  });

  it("asks once more at the next read for what could not be read, or when that song plays", async () => {
    const [a, b] = ["a", "b"].map((s) => `${M}One\\${s}.mp3`);
    h.locked = [a, b];
    await launch();
    await store.getState().read();
    expect(h.asked).toHaveLength(1);
    expect(Object.keys(store.getState().songs)).toEqual([`${M}One\\c.mp3`, `${M}Two\\x.mp3`]);
    await store.getState().read();
    expect(h.asked.slice(1)).toEqual([[a, b]]);
    h.tags = { [a]: has("A"), [b]: has("B") };
    h.locked = [b];
    player.setState({ trackPath: a, length: 5 });
    await vi.waitFor(() => expect(store.getState().songs[a]?.title).toBe("A"));
    h.locked = [];
    h.asked = [];
    player.setState({ trackPath: `${M}One\\c.mp3` });
    player.setState({ position: 1 });
    expect(h.asked).toEqual([]);
    await store.getState().read();
    expect(h.asked).toEqual([[b]]);
    expect(store.getState().songs[b].title).toBe("B");
  });

  it("stops when nothing comes back", async () => {
    h.perTurn = 0;
    await launch();
    await store.getState().read();
    expect(h.asked).toHaveLength(1);
  });

  it("tells Windows the title once the song is loaded", async () => {
    h.tags = { [`${M}One\\a.mp3`]: { ...has("Ａ"), artist: "B" } };
    await launch();
    player.setState({ trackPath: `${M}One\\a.mp3` });
    await store.getState().read();
    expect(h.name).toHaveBeenLastCalledWith("Ａ", "B");
    h.name.mockClear();
    player.setState({ length: 5 });
    expect(h.name).toHaveBeenLastCalledWith("Ａ", "B");
    h.name.mockClear();
    player.setState({ trackPath: `${M}One\\b.mp3`, length: 6 });
    expect(h.name).not.toHaveBeenCalled();
  });
});

describe("pictures", () => {
  const [a, b, c] = ["a", "b", "c"].map((s) => `${M}One\\${s}.mp3`);
  async function read() { await launch(); await store.getState().read(); }

  it("an album shows the first picture that works, read once", async () => {
    h.tags = { [b]: has(null, true), [c]: has(null, true) };
    h.pictures = { [b]: "damaged", [c]: "sea" };
    await read();
    await Promise.all([store.getState().showAlbum(`${M}One`), store.getState().showAlbum(`${M}One`), store.getState().showAlbum(`${M}Two`)]);
    expect([cover("One"), cover("Two")]).toEqual([["sea", false], [undefined, false]]);
    expect(h.opened).toEqual([b, c]);
  });

  it("finds the picture also when the tags come later", async () => {
    h.tags = { [a]: has(null, true) };
    h.pictures = { [a]: "sea" };
    await launch();
    await store.getState().showAlbum(`${M}One`);
    expect(cover("One")).toEqual([undefined, false]);
    await store.getState().read();
    await store.getState().showAlbum(`${M}One`);
    expect(cover("One")).toEqual(["sea", false]);
  });

  it("a picture that could not be read is tried again the next time, one that is broken is not", async () => {
    h.tags = { [a]: has(null, true), [`${M}Two\\x.mp3`]: has(null, true) };
    h.pictures = { [a]: "sea", [`${M}Two\\x.mp3`]: "damaged" };
    await read();
    h.locked = [a];
    const show = () => Promise.all([store.getState().showAlbum(`${M}One`), store.getState().showAlbum(`${M}Two`), store.getState().showSong(a)]);
    await show();
    expect([cover("One"), cover("Two"), store.getState().player.url]).toEqual([[undefined, false], [undefined, false], undefined]);
    h.locked = [];
    h.opened = [];
    await show();
    expect([cover("One"), picture(store.getState().player.url)]).toEqual([["sea", false], "sea"]);
    expect(h.opened).toEqual([a, a]);
    await show();
    expect(h.opened).toHaveLength(2);
  });

  it("a chosen image wins, stays after a restart, and Reset brings the other back", async () => {
    h.tags = { [a]: has(null, true) };
    h.pictures = { [a]: "sea" };
    h.images = { "E:\\me.png": "me", "E:\\you.png": "you" };
    await read();
    await store.getState().showAlbum(`${M}One`);
    await store.getState().choose(`${M}One`, "E:\\me.png");
    expect(cover("One")).toEqual(["me", true]);
    await store.getState().choose(`${M}One`, "E:\\you.png");
    expect(cover("One")).toEqual(["you", true]);
    expect(h.covers).toEqual({ [`${M}One`]: "small you" });
    expect(shown.size).toBe(1);

    await read();
    h.opened = [];
    await store.getState().showAlbum(`${M}One`);
    expect(cover("One")).toEqual(["stored", true]);
    expect(h.opened).toEqual([]);
    await store.getState().reset(`${M}One`);
    expect(cover("One")).toEqual(["sea", false]);
    expect(h.covers).toEqual({});
  });

  it("a factory reset takes every chosen image away, also from the screen", async () => {
    h.tags = { [a]: has(null, true) };
    h.pictures = { [a]: "sea" };
    h.images = { "E:\\me.png": "me" };
    h.covers = { "D:\\Old name": "small old" };
    await read();
    await store.getState().choose(`${M}One`, "E:\\me.png");
    await store.getState().forget();
    expect(cover("One")).toEqual(["sea", false]);
    expect(h.covers).toEqual({});
  });

  it("a wrong file changes nothing and says why", async () => {
    h.images = { "E:\\me.png": "me", "E:\\bad.png": "damaged" };
    await read();
    await store.getState().choose(`${M}One`, "E:\\me.png");
    await expect(store.getState().choose(`${M}One`, "E:\\x.gif")).rejects.toBe("Use a JPEG, PNG or WebP image");
    await expect(store.getState().choose(`${M}One`, "E:\\bad.png")).rejects.toBe("This image is damaged");
    expect(cover("One")).toEqual(["me", true]);
    expect(h.covers).toEqual({ [`${M}One`]: "small me" });
  });

  it("the player shows the picture of the song that plays, also when an older one comes late", async () => {
    h.tags = { [a]: has(null, true), [c]: has(null, true) };
    h.pictures = { [a]: "sea", [c]: "hill" };
    await read();
    const now = () => picture(store.getState().player.url);
    await store.getState().showSong(a);
    expect(now()).toBe("sea");
    await store.getState().showSong(a);
    expect(h.opened).toEqual([a]);
    let arrive = () => {};
    h.slow = new Promise((r) => { arrive = r; });
    const late = store.getState().showSong(c);
    await store.getState().showSong(b);
    expect(now()).toBeUndefined();
    arrive();
    await late;
    expect(now()).toBeUndefined();
    expect(shown.size).toBe(0);
    await store.getState().showSong(c);
    expect(now()).toBe("hill");
    await store.getState().showSong(null);
    expect(now()).toBeUndefined();
  });
});

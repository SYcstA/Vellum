import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* The real stores run on this disk; only Rust, the folder picker and the speakers are played by the test. */
type File = { name: string; path: string; bytes: number };
const h = vi.hoisted(() => ({ disk: {} as Record<string, File[]>, calls: [] as string[], end: (_?: string) => {}, picked: "", listener: (_: unknown) => {},
  tags: {} as Record<string, object>, covers: [] as string[], small: 0, scans: 0 }));
const startDragging = vi.hoisted(() => vi.fn(async () => {}));
const M = "C:\\music\\";
const MB = 1e6;
const file = (folder: string, name: string, bytes = 2 * MB): File => ({ name, path: `${folder}\\${name}.m4a`, bytes });

vi.mock("../../assets/albums.json", () => ({
  default: [["a", "Alpha", 3], ["b", "Beta", 2]].map(([id, name, n]) => ({
    id, name, artist: "Someone",
    tracks: Array.from({ length: Number(n) }, (_, i) => ({ title: `${name} ${i + 1}`, artist: name === "Alpha" && i === 2 ? "Someone; composer Franz Liszt" : "Someone", file: "", bytes: 2e6, sha256: "", licence: "CC0", source: "" })),
  })),
}));
vi.mock("../../assets/released-songs.json", () => ({ default: { a: [{ title: "Alpha old", artist: "Someone else", licence: "CC BY 4.0", source: "https://x" }] } }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async (_: string, on: (e: unknown) => void) => { h.listener = on; return () => {}; } }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ startDragging }) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: async () => h.picked }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: any) => {
    const name = ({ a: "Alpha", b: "Beta" } as Record<string, string>)[args?.id], folder = M + name;
    if (cmd === "album_folder") return folder;
    if (cmd === "list_audio") {
      if (args.folder === "D:\\Mine") h.scans++;
      const inside = Object.keys(h.disk).filter((f) => f === args.folder || f.startsWith(args.folder + "\\"));
      if (inside.length === 0) throw "Folder not found";
      return inside.map((f) => ({ name: f.split("\\").pop(), path: f, tracks: [...h.disk[f]] }));
    }
    if (cmd === "song_tags") return args.paths.map((p: string) => h.tags[p] ?? null);
    if (cmd === "song_picture" || cmd === "image_file") return { byteLength: 1, of: args.path };
    if (cmd === "album_cover") return { byteLength: h.covers.includes(args.album) ? 1 : 0 };
    if (cmd === "set_album_cover") { h.covers = args.picture ? [args.album] : []; return; }
    h.calls.push([cmd, args?.id, args?.title ?? args?.titles?.join("+")].filter(Boolean).join(" "));
    if (cmd === "download_song") return new Promise<string>((resolve, reject) => {
      h.end = (failure) => {
        if (failure) return reject(failure);
        (h.disk[folder] ??= []).push(file(folder, args.title));
        resolve(folder);
      };
    });
    if (cmd === "cancel_download") h.end("Cancelled");
    if (cmd === "remove_songs") {
      h.disk[folder] = h.disk[folder].filter((f) => args.titles && !args.titles.includes(f.name));
      if (!h.disk[folder].length) delete h.disk[folder];
    }
  },
}));
vi.mock("../../utils/picture", () => ({
  smallCopy: async ({ of }: { of: string }) => { if (of.endsWith("bad.png")) throw "This image is damaged"; return { of, arrayBuffer: async () => new ArrayBuffer(1) }; },
}));
vi.mock("../../utils/soundEngine", () => ({
  duck: () => {}, setAmbient: () => {}, onMusic: () => {}, music: { load: () => {}, play: () => {}, pause: () => {}, seek: () => {}, setVolume: () => {}, name: () => {} },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let player: typeof import("../../store/useSoundStore").useSoundStore;
let albums: typeof import("../../store/useAlbumStore").useAlbumStore;
let host: HTMLDivElement;
let root: Root;

const wait = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r)); });
/** The buttons, boxes and progress on screen by the name a screen reader says. */
const nameOf = (e: Element) => (e.getAttribute("aria-label") ?? e.textContent ?? "").trim();
const all = () => [...host.querySelectorAll<HTMLElement>("button, input, [role=progressbar]")];
const find = (name: string | RegExp) => all().find((e) => (typeof name === "string" ? nameOf(e) === name : name.test(nameOf(e))));
const press = async (name: string | RegExp) => {
  const el = find(name);
  if (!el) throw new Error(`No "${name}" among: ${all().map(nameOf).join(" | ")}`);
  act(() => { el.focus(); el.click(); });
  await wait();
};
const tile = (name: string) => find(new RegExp(`^${name}, `))!;
const text = () => host.textContent ?? "";

/** Fresh modules = fresh app start. Alpha is wholly there and checked, Beta is not; "Mine" is the user's own. */
async function launch(saved: object = {}, disk?: Record<string, File[]>) {
  h.disk = disk ?? { [M + "Alpha"]: [1, 2, 3].map((n) => file(M + "Alpha", `Alpha ${n}`)), "D:\\Mine": [file("D:\\Mine", "Song one"), file("D:\\Mine", "Song two")] };
  localStorage.setItem("vellum_sound", JSON.stringify({ folders: Object.keys(h.disk), checked: [M + "Alpha"], trackPath: M + "Alpha\\Alpha 1.m4a", ...saved }));
  vi.resetModules();
  ({ useSoundStore: player } = await import("../../store/useSoundStore"));
  ({ useAlbumStore: albums } = await import("../../store/useAlbumStore"));
  await player.getState().refresh();
  await albums.getState().load();
  await open();
}
async function open() {
  const react = await import("react-dom/client");
  const { default: SoundWidget } = await import("../SoundWidget");
  const { createElement: make } = await import("react");
  const { act: run } = await import("react");
  root = react.createRoot(host);
  run(() => root.render(make(SoundWidget)));
  await wait();
}
beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  Element.prototype.scrollIntoView = () => {};
  h.calls = []; h.picked = ""; h.end = () => {}; h.tags = {}; h.covers = [];
  URL.createObjectURL = (b: any) => `blob:${b.of ?? "stored"}`;
  URL.revokeObjectURL = () => {};
  host = document.body.appendChild(document.createElement("div"));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("what stands in the user's own songs", () => {
  const one = "D:\\Mine\\Song one.m4a", two = "D:\\Mine\\Song two.m4a", alpha = M + "Alpha\\Alpha 1.m4a";
  const tags = { [one]: { title: "海", artist: "Someone", picture: false }, [two]: { title: null, artist: null, picture: true }, [alpha]: { title: "Other", artist: "Else", picture: true } };
  /** Read before Vellum knew that the album is a free one. */
  const freeOnesRead = async () => {
    const { useTagStore } = await import("../../store/useTagStore");
    act(() => useTagStore.setState((s) => ({ songs: { ...s.songs, [alpha]: { ...tags[alpha], of: "" } } })));
  };
  /** The pictures on screen, the player's first. */
  const pictures = () => [...host.querySelectorAll("img")].map((i) => i.getAttribute("src"));
  const inTile = (name: string) => tile(name).querySelector("img")?.getAttribute("src");

  it("gives title and artist, in the player, the album and Favorites; without them the file name stays", async () => {
    h.tags = tags;
    await launch({ checked: ["D:\\Mine"], trackPath: one, starred: [one, alpha], skipped: [two] });
    expect(host.querySelector(".sound-player p")!.textContent).toBe("海");
    expect(find("海Someone")!.getAttribute("aria-current")).toBe("true");
    expect(find("Song two")).toBeDefined();
    expect(find("Include Song two")).toMatchObject({ checked: false });
    await freeOnesRead();
    await press("All albums");
    await press(/^Favorites, /);
    expect([find("海Someone"), find("Alpha 1"), find("OtherElse")].map((e) => e !== undefined)).toEqual([true, true, false]);
  });

  it("a song changed outside Vellum is found when the widget opens and when All albums opens", async () => {
    const title = () => host.querySelector(".sound-player p")!.textContent;
    const change = (bytes: number, to: string) => { h.disk["D:\\Mine"][0] = { ...h.disk["D:\\Mine"][0], bytes }; h.tags = { [one]: { title: to, artist: null, picture: false } }; };
    h.tags = tags;
    await launch({ folders: ["D:\\Mine"], checked: ["D:\\Mine"], trackPath: one });
    expect(title()).toBe("海");
    change(1, "山");
    act(() => root.unmount());
    await open();
    expect(title()).toBe("山");
    change(2, "川");
    await press("All albums");
    expect(title()).toBe("川");
    // At the start of the app the first scan is under way.
    act(() => root.unmount());
    player.setState({ albums: [], missing: [] });
    h.scans = 0;
    await open();
    expect(h.scans).toBe(0);
  });

  it("the player's picture follows the song, a tile shows the first one, a free album keeps its colour", async () => {
    h.tags = tags;
    await launch({ checked: ["D:\\Mine"], trackPath: one });
    expect(pictures()).toEqual([`blob:${two}`]); // the album's page; the song has none
    await press("Song two");
    expect(pictures()).toEqual([`blob:${two}`, `blob:${two}`]);
    await press("All albums");
    expect([inTile("Mine"), inTile("Alpha"), inTile("Favorites")]).toEqual([`blob:${two}`, undefined, undefined]);
    await freeOnesRead();
    await press(/^Alpha, /);
    await press("Alpha 1");
    expect(pictures()).toEqual([]);
    expect(find(/^Cover of/)).toBeUndefined();
  });

  it("the cover of an own album takes an image, which wins everywhere, and Reset takes it away", async () => {
    h.tags = tags;
    await launch({ checked: ["D:\\Mine"], trackPath: two });
    await press("Cover of Mine");
    expect(find("Cover of Mine")!.getAttribute("aria-expanded")).toBe("true");
    expect(find("Reset")).toBeUndefined();
    h.picked = "E:\\me.png";
    await press("Choose image");
    expect(pictures()).toEqual(["blob:E:\\me.png", "blob:E:\\me.png"]);
    expect(find("Choose image")).toBeUndefined();
    expect(document.activeElement).toBe(find("Cover of Mine"));
    await press("Cover of Mine");
    await press("Reset");
    expect(pictures()).toEqual([`blob:${two}`, `blob:${two}`]);
    expect(h.covers).toEqual([]);
    expect(document.activeElement).toBe(find("Cover of Mine"));
  });

  it("says why an image does not work, and Escape or no choice changes nothing", async () => {
    await launch({ checked: ["D:\\Mine"], trackPath: one });
    await press("Cover of Mine");
    h.picked = "E:\\bad.png";
    await press("Choose image");
    expect(host.querySelector("[role=alert]")!.textContent).toBe("This image is damaged");
    h.picked = null as never;
    await press("Choose image");
    expect(pictures()).toEqual([]);
    act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    await wait();
    expect(find("Choose image")).toBeUndefined();
    expect(document.activeElement).toBe(find("Cover of Mine"));
  });

  it("the bar shows the picture too, and a chosen one is there at the next start", async () => {
    h.tags = tags; h.covers = ["D:\\Mine"];
    await launch({ form: "bar", checked: ["D:\\Mine"], trackPath: one });
    expect(pictures()).toEqual(["blob:stored"]);
  });
});

describe("the panel", () => {
  it("shows the songs of the album that plays under the player, a free song by its short name alone", async () => {
    await launch();
    expect(text()).not.toContain("Someone");
    expect(find("Alpha 1")!.getAttribute("aria-current")).toBe("true");
    expect(find("Liszt: Alpha 3")).toBeDefined();
    expect(find(/^Song one/)).toBeUndefined();
  });

  it("a name plays, a box only chooses, a star only makes a favourite", async () => {
    await launch();
    await press("Alpha 2");
    expect(player.getState()).toMatchObject({ playing: true, trackPath: M + "Alpha\\Alpha 2.m4a", skipped: [], checked: [M + "Alpha"] });
    await press("Include Liszt: Alpha 3");
    expect(player.getState()).toMatchObject({ trackPath: M + "Alpha\\Alpha 2.m4a", skipped: [M + "Alpha\\Alpha 3.m4a"] });
    await press("Favorite Alpha 1");
    expect(player.getState().starred).toEqual([M + "Alpha\\Alpha 1.m4a"]);
  });

  it("the name keeps room for a star that is on, and for no button that shows only on hover", async () => {
    await launch();
    const over = () => parseInt(find("Favorite Alpha 1")!.closest("li")!.style.getPropertyValue("--over"));
    const before = over();
    await press("Favorite Alpha 1");
    expect(before - over()).toBe(26);
  });

  it("a tile opens the album and does not check it; its box checks it and opens nothing", async () => {
    await launch();
    await press("All albums");
    await press(/^Mine, /);
    expect(player.getState().checked).toEqual([M + "Alpha"]);
    expect(find("Song one")).toBeDefined();
    await press("All albums");
    await press("Include Mine");
    expect(player.getState().checked).toEqual([M + "Alpha", "D:\\Mine"]);
    expect(tile("Mine")).toBeDefined();
  });

  /** The count and the two buttons, dimmed ones in brackets. */
  const checks = (what: string) => {
    const line = host.querySelector(`[role=group][aria-label="Check ${what}"]`)!;
    return [line.querySelector("span")!.textContent, ...[...line.querySelectorAll("button")].map((b) => (b.getAttribute("aria-disabled") === "true" ? `(${b.textContent})` : b.textContent))].join(" ");
  };
  it("All and None check every song of an album, and the one that plays goes on", async () => {
    await launch();
    expect(checks("songs")).toBe("3 of 3 (All) None");
    await press("Alpha 2");
    await press("Include Alpha 1");
    expect(checks("songs")).toBe("2 of 3 All None");
    await press("None");
    expect(checks("songs")).toBe("0 of 3 All (None)");
    expect(document.activeElement).toBe(find("None"));
    expect(player.getState()).toMatchObject({ playing: true, trackPath: M + "Alpha\\Alpha 2.m4a", skipped: [1, 2, 3].map((n) => `${M}Alpha\\Alpha ${n}.m4a`) });
    await press("None");
    await press("All");
    expect([checks("songs"), player.getState().skipped]).toEqual(["3 of 3 (All) None", []]);
  });

  it("All and None check every album on the disk, own ones and Favorites too", async () => {
    await launch({ starred: [M + "Alpha\\Alpha 1.m4a"] });
    await press("Alpha 2");
    await press("All albums");
    expect(checks("albums")).toBe("1 of 3 All None");
    await press("All");
    expect(checks("albums")).toBe("3 of 3 (All) None");
    expect(player.getState().checked).toEqual([M + "Alpha", "favorites", "D:\\Mine"]);
    await press("None");
    expect(checks("albums")).toBe("0 of 3 All (None)");
    expect(player.getState()).toMatchObject({ checked: [], playing: true, trackPath: M + "Alpha\\Alpha 2.m4a" });
  });

  it("without an album on the disk there is nothing to check", async () => {
    await launch({ checked: [], trackPath: null }, {});
    await press("All albums");
    expect(host.querySelector("[aria-label^='Check ']")).toBeNull();
  });

  it("lists every album once: free ones under Genres, the user's folders under Your music", async () => {
    // The parent of the free albums, so that Alpha is found twice.
    await launch({ folders: [M + "Alpha", "C:\\music", "D:\\Mine"] }, { [M + "Alpha"]: [file(M + "Alpha", "Alpha 1")], [M + "Other"]: [file(M + "Other", "x")], "D:\\Mine": [file("D:\\Mine", "y")] });
    await press("All albums");
    const group = (name: string) => [...host.querySelectorAll(`[role=group][aria-label="${name}"] [data-open]`)].map((e) => nameOf(e).split(",")[0]);
    expect([group("Genres"), group("Your music")]).toEqual([["Alpha", "Beta"], ["Other", "Mine"]]);
    expect(nameOf(tile("Beta"))).toBe("Beta, 4 MB");
    expect(find("Include Beta")).toBeUndefined();
    expect(find("Download Beta, 4 MB")).toBeDefined();
  });

  it("leaves the user's own album alone when it is named like a free one", async () => {
    const names = ["01 Alpha 2", "02 Alpha 1"], own = "D:\\Alpha", free = M + "Alpha";
    await launch({ checked: [own], trackPath: `${own}\\01 Alpha 2.m4a`, starred: [`${own}\\02 Alpha 1.m4a`] }, { [free]: names.map((n) => file(free, n)), [own]: names.map((n) => file(own, n)) });
    const order = (path: string) => player.getState().albums.find((a) => a.path === path)!.tracks.map((t) => t.name);
    expect([order(own), order(free)]).toEqual([names, [...names].reverse()]);
    expect([find("01 Alpha 2"), find("Alpha 2")].map((e) => e !== undefined)).toEqual([true, false]);
    await press("All albums");
    await press(/^Favorites, /);
    expect([find("02 Alpha 1"), find("Alpha 1")].map((e) => e !== undefined)).toEqual([true, false]);
  });

  it("adds a folder of the user, and takes it out after one question without touching the disk", async () => {
    await launch();
    h.disk["E:\\More"] = [file("E:\\More", "Third")];
    h.picked = "E:\\More";
    await press("All albums");
    await press("Add folder");
    await press(/^More, /);
    await press("Remove from Vellum");
    expect(player.getState().folders).toContain("E:\\More");
    await press("Remove");
    expect(player.getState().folders).not.toContain("E:\\More");
    expect(find(/^More, /)).toBeUndefined();
    expect(h.calls.filter((c) => c.startsWith("remove"))).toEqual([]);
    expect(find("Remove Song one")).toBeUndefined();
  });

  it("says when removing a folder takes several albums along", async () => {
    await launch({ folders: ["D:\\Rock"], checked: [], trackPath: null }, { "D:\\Rock\\One": [file("D:\\Rock\\One", "x")], "D:\\Rock\\Two": [file("D:\\Rock\\Two", "y")] });
    await press("All albums");
    await press(/^One, /);
    await press("Remove from Vellum");
    expect(text()).toContain("Rock, 2 albums");
  });

  it("a folder that is gone stays under Your music and can be taken out", async () => {
    await launch({ folders: [M + "Alpha", "F:\\Gone"] }, { [M + "Alpha"]: [file(M + "Alpha", "Alpha 1")] });
    await press("All albums");
    expect(nameOf(tile("Gone"))).toBe("Gone, Not found");
    await press(/^Gone, /);
    await press("Remove from Vellum");
    await press("Remove");
    expect(player.getState().folders).toEqual([M + "Alpha"]);
  });

  it("removes one song at once, which can then be downloaded on its own", async () => {
    await launch();
    await press("Remove Alpha 1");
    // It played, so the player goes on elsewhere, but the page stays.
    expect(player.getState().trackPath).toBe(M + "Alpha\\Alpha 2.m4a");
    expect(find("Download Alpha 1")).toBeDefined();
    h.calls = [];
    await press("Remove Alpha 2");
    expect(h.calls).toEqual(["remove_songs a Alpha 2"]);
    expect(find("Include Alpha 2")).toBeUndefined();
    await press("Download Alpha 2");
    expect(h.calls.pop()).toBe("download_song a Alpha 2");
    h.end(); await wait();
    expect(find("Include Alpha 2")).toBeDefined();
  });

  it("removes an album after one question", async () => {
    await launch();
    await press("Remove album");
    expect(h.calls).toEqual([]);
    await press("Cancel");
    await press("Remove album");
    await press("Remove");
    expect(h.calls).toEqual(["remove_songs a"]);
    expect(find("Download 6 MB")).toBeDefined();
  });

  it("offers what a partly downloaded album misses, one by one or all", async () => {
    await launch({}, { [M + "Alpha"]: [file(M + "Alpha", "Alpha 1")] });
    expect(text()).toContain("1 of 3 songs");
    await press("Download Liszt: Alpha 3");
    expect(h.calls).toEqual(["download_song a Alpha 3"]);
    await press("Cancel");
    await press("Download the rest, 4 MB");
    expect(h.calls.pop()).toBe("download_song a Alpha 2");
  });

  it("shows the download in every view, with Cancel, and an error with Retry until it is dismissed", async () => {
    await launch();
    await press("All albums");
    await press("Download Beta, 4 MB");
    act(() => h.listener({ payload: { id: "b", title: "Beta 1", done: MB } }));
    for (const view of ["Songs", "Ambient", "All albums"]) {
      await press(view);
      expect([view, find("Downloading Beta")?.getAttribute("aria-valuenow")]).toEqual([view, "25"]);
    }
    await press("Cancel download");
    expect(find("Downloading Beta")).toBeUndefined();
    await press("Download Beta, 4 MB");
    h.end("No connection"); await wait();
    expect(text()).toContain("Beta: No connection");
    await press("Retry");
    expect(h.calls.filter((c) => c === "download_song b Beta 1")).toHaveLength(3);
    h.end("No connection"); await wait();
    await press("Dismiss");
    expect([find("Retry"), albums.getState().jobs]).toEqual([undefined, {}]);
  });

  it("a song pressed in an album that is not checked is followed by the next one there, also in Favorites", async () => {
    await launch({ starred: [M + "Alpha\\Alpha 1.m4a", M + "Alpha\\Alpha 3.m4a"] });
    await press("All albums");
    await press(/^Mine, /);
    await press("Song one");
    act(() => player.getState().next());
    expect(player.getState()).toMatchObject({ trackPath: "D:\\Mine\\Song two.m4a", checked: [M + "Alpha"] });
    await press("All albums");
    await press(/^Favorites, /);
    await press("Alpha 1");
    act(() => player.getState().next());
    expect(player.getState().trackPath).toBe(M + "Alpha\\Alpha 3.m4a");
  });

  describe("what is pressed and goes away hands the keyboard on", () => {
    const at = () => (document.activeElement === document.body ? "nowhere" : nameOf(document.activeElement!));
    it("from a tile's download to the tile", async () => {
      await launch();
      await press("All albums");
      await press("Download Beta, 4 MB");
      expect(at()).toMatch(/^Beta, /);
    });

    it("from Cancel, Retry and Dismiss to what is left", async () => {
      await launch();
      await press("All albums");
      await press("Download Beta, 4 MB");
      await press("Cancel download");
      expect(at()).toBe("All albums");
      await press("Download Beta, 4 MB");
      h.end("No connection"); await wait();
      await press("Retry");
      expect(at()).toBe("Cancel download");
      h.end("No connection"); await wait();
      await press("Dismiss");
      expect(at()).toBe("All albums");
    });

    it("from an album's Cancel to its heading once all songs are there, and not when it is elsewhere", async () => {
      await launch({}, { [M + "Alpha"]: [file(M + "Alpha", "Alpha 1"), file(M + "Alpha", "Alpha 2")] });
      await press("Download the rest, 2 MB");
      expect(at()).toBe("Cancel");
      h.end(); await wait();
      expect(at()).toBe("Alpha");
      await press("Remove Liszt: Alpha 3"); await act(() => new Promise((r) => setTimeout(r, 60)));
      await press("Download the rest, 2 MB");
      act(() => (document.activeElement as HTMLElement).blur());
      h.end(); await wait();
      expect(at()).toBe("nowhere");
    });

    it("from Remove album to its heading", async () => {
      await launch();
      await press("Remove album");
      await press("Remove");
      expect(at()).toBe("Alpha");
    });

    it("from Remove from Vellum to the albums, when there are no favorites to land on", async () => {
      await launch();
      await press("All albums");
      await press(/^Mine, /);
      await press("Remove from Vellum");
      await press("Remove");
      expect(at()).toMatch(/^Alpha, /);
    });
  });

  it("starts on the albums when there is no music", async () => {
    await launch({ checked: [], trackPath: null }, {});
    expect(text()).toContain("No music yet");
    expect(tile("Alpha")).toBeDefined();
  });

  it("keeps Ambient, Only while focusing, Favorites and Credits within reach", async () => {
    await launch({ starred: ["D:\\Mine\\Song one.m4a"] });
    await press("Only while focusing");
    expect(player.getState().onlyFocus).toBe(true);
    await press("All albums");
    await press(/^Favorites, 1 song/);
    expect(find("Song one")).toBeDefined();
    await press("All albums");
    await press("Credits");
    // Its files may still be on disk, so it is credited as long as it was ever released.
    expect(text()).toContain("Alpha old");
    await press("Back");
    expect(tile("Alpha")).toBeDefined();
    await press("Ambient");
    expect(host.querySelector("[role=switch][id^=ambient-chip]")).not.toBeNull();
  });
});

describe("in a window of its own", () => {
  afterEach(() => { startDragging.mockClear(); });
  it("the bar can be dragged by its empty parts, pinned and closed", async () => {
    window.history.replaceState(null, "", "/?w=sound&test");
    await launch({ form: "bar" });
    const bar = host.querySelector(".drag-header")!;
    const down = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail: 1 })); });
    down(bar.querySelector("p")!);
    expect(startDragging).toHaveBeenCalledTimes(1);
    for (const el of [find("Seek")!, find("Play")!, find("Close")!]) down(el);
    expect(startDragging).toHaveBeenCalledTimes(1);
    expect(find("Pin")).toBeDefined();
  });
});

describe("the bar", () => {
  it("is one press away from the panel, and remembered", async () => {
    await launch();
    await press("Switch to bar");
    expect(JSON.parse(localStorage.getItem("vellum_sound")!).form).toBe("bar");
    expect(nameOf(document.activeElement!)).toBe("Switch to panel");
    expect(host.querySelector(".drag-header")!.textContent).not.toContain("Sound");
    await press("Switch to panel");
    expect(player.getState().form).toBe("panel");
  });

  it("folds its list out and in, by button and by Escape", async () => {
    await launch({ form: "bar" });
    for (const n of ["Previous track", "Play", "Next track", "Shuffle", "Seek", "Music volume"]) expect([n, !!find(n)]).toEqual([n, true]);
    expect(find("Alpha 2Someone")).toBeUndefined();
    await press("Songs and albums");
    expect(player.getState().listOpen).toBe(true);
    await press("Alpha 2");
    expect(player.getState().trackPath).toBe(M + "Alpha\\Alpha 2.m4a");
    act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    await wait();
    expect(player.getState().listOpen).toBe(false);
    expect(nameOf(document.activeElement!)).toBe("Songs and albums");
  });

  it("has a chip for Favorites and each checked album, then all albums", async () => {
    await launch({ form: "bar", checked: [M + "Alpha", "D:\\Mine"] });
    await press("Songs and albums");
    const chips = () => [...host.querySelectorAll("[data-views] button")].map(nameOf);
    expect(chips()).toEqual(["Favorites", "Alpha", "Mine", "All albums", "Ambient"]);
    await press("Mine");
    expect(find("Song one")).toBeDefined();
    await press("All albums");
    await press(/^Beta, /);
    expect(chips()).toContain("Beta");
  });

  it("shows how far a download is while the list is in", async () => {
    await launch({ form: "bar" });
    act(() => albums.getState().download("b")); await wait();
    act(() => h.listener({ payload: { id: "b", title: "Beta 1", done: 2 * MB } }));
    expect(find("Songs and albums, 50% downloaded")!.textContent).toContain("50%");
  });

  it("shows that a download failed while the list is in, until it is retried or dismissed", async () => {
    await launch({ form: "bar" });
    act(() => albums.getState().download("b")); await wait();
    h.end("No connection"); await wait();
    const button = () => find(/^Songs and albums/)!;
    expect([nameOf(button()), button().title]).toEqual(["Songs and albums. Beta: No connection", "Beta: No connection"]);
    expect(button().querySelectorAll("svg")).toHaveLength(2);
    act(() => albums.getState().retry()); await wait();
    expect(nameOf(button())).toBe("Songs and albums, 0% downloaded");
    act(() => albums.getState().cancel()); await wait();
    expect([nameOf(button()), button().querySelectorAll("svg").length]).toEqual(["Songs and albums", 1]);
  });
});

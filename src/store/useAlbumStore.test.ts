import { beforeEach, describe, expect, it, vi } from "vitest";

type Run = { id: string; progress: (done: number, total: number) => void; resolve: (path: string) => void; reject: (e: unknown) => void };
const h = vi.hoisted(() => ({
  runs: [] as Run[],
  calls: [] as string[],
  deleteFails: false,
  player: {} as any,
}));

vi.mock("../utils/albums", () => ({
  FREE_ALBUMS: ["a", "b", "c"].map((id) => ({ id, name: id.toUpperCase(), artist: "x", tracks: [] })),
  downloadAlbum: (id: string, progress: Run["progress"]) =>
    new Promise<string>((resolve, reject) => { h.calls.push(`download ${id}`); h.runs.push({ id, progress, resolve, reject }); }),
  cancelDownload: async (id: string) => { h.calls.push(`cancel ${id}`); h.runs.filter((r) => r.id === id).forEach((r) => r.reject("Cancelled")); },
  deleteAlbum: async (id: string) => { h.calls.push(`delete ${id}`); if (h.deleteFails) throw "File in use"; },
  albumFolder: async (id: string) => `C:\\music\\${id}`,
}));
vi.mock("./useSoundStore", () => ({ useSoundStore: { getState: () => h.player } }));

let store: typeof import("./useAlbumStore").useAlbumStore;
const get = () => store.getState();
const flush = () => new Promise((r) => setTimeout(r));
const downloads = () => h.calls.filter((c) => c.startsWith("download")).map((c) => c.slice(9));

beforeEach(async () => {
  h.runs = []; h.calls = []; h.deleteFails = false;
  h.player = {
    folders: [] as string[], missing: [] as string[], albums: [] as { path: string }[], error: "",
    addFolder: async (f: string) => { h.calls.push(`add ${f}`); h.player.folders = [...h.player.folders, f]; },
    removeFolder: async (f: string) => { h.calls.push(`removeFolder ${f}`); h.player.folders = h.player.folders.filter((x: string) => x !== f); },
    refresh: async () => { h.calls.push("refresh"); h.player.missing = []; },
    selectAlbum: (p: string) => h.calls.push(`select ${p}`),
    play: () => h.calls.push("play"),
  };
  vi.resetModules();
  store = (await import("./useAlbumStore")).useAlbumStore;
});

describe("free album downloads", () => {
  it("runs one after another in the order asked", async () => {
    get().download("a"); get().download("b"); get().download("c");
    expect(downloads()).toEqual(["a"]);
    expect([get().jobs.a?.state, get().jobs.b?.state, get().jobs.c?.state]).toEqual(["downloading", "waiting", "waiting"]);
    h.runs[0].progress(5, 10);
    expect(get().jobs.a).toMatchObject({ done: 5, total: 10 });
    h.runs[0].resolve("C:\\music\\a"); await flush();
    expect(downloads()).toEqual(["a", "b"]);
    h.runs[1].resolve("C:\\music\\b"); await flush();
    expect(downloads()).toEqual(["a", "b", "c"]);
  });

  it("does not start the same album twice", async () => {
    get().download("a"); get().download("a"); get().download("b"); get().download("b");
    h.runs[0].resolve("C:\\music\\a"); await flush();
    h.runs[1]?.resolve("C:\\music\\b"); await flush();
    expect(downloads()).toEqual(["a", "b"]);
  });

  it("cancels the running one and goes on to the next", async () => {
    get().download("a"); get().download("b");
    get().cancel("a"); await flush();
    expect(h.calls).toContain("cancel a");
    expect(get().jobs.a).toBeUndefined();
    expect(downloads()).toEqual(["a", "b"]);
  });

  it("cancels a waiting one without touching the running one", async () => {
    get().download("a"); get().download("b"); get().download("c");
    get().cancel("b");
    expect(get().jobs.b).toBeUndefined();
    expect(h.calls).not.toContain("cancel b");
    h.runs[0].resolve("C:\\music\\a"); await flush();
    expect(downloads()).toEqual(["a", "c"]);
  });

  it("keeps the error on its row, moves on, and Retry downloads again", async () => {
    get().download("a"); get().download("b");
    h.runs[0].reject("No connection"); await flush();
    expect(get().jobs.a).toMatchObject({ state: "error", message: "No connection" });
    expect(downloads()).toEqual(["a", "b"]);
    get().download("a");
    h.runs[1].resolve("C:\\music\\b"); await flush();
    expect(downloads()).toEqual(["a", "b", "a"]);
    h.runs[2].resolve("C:\\music\\a"); await flush();
    expect(get().jobs.a).toBeUndefined();
  });

  it("adds the finished folder to the player once", async () => {
    get().download("a");
    h.runs[0].resolve("C:\\music\\a"); await flush();
    expect(h.calls.filter((c) => c.startsWith("add"))).toEqual(["add C:\\music\\a"]);
    expect(get().paths.a).toBe("C:\\music\\a");
  });

  it("scans again when the folder was already listed but missing", async () => {
    h.player.folders = ["C:\\music\\a"]; h.player.missing = ["C:\\music\\a"];
    get().download("a");
    h.runs[0].resolve("C:\\music\\a"); await flush();
    expect(h.calls).toContain("refresh");
    expect(h.calls.filter((c) => c.startsWith("add"))).toEqual([]);
  });

  it("shows the player's reason when the folder can't be added", async () => {
    h.player.addFolder = async () => { h.player.error = "No audio files in this folder"; };
    get().download("a");
    h.runs[0].resolve("C:\\music\\a"); await flush();
    expect(get().jobs.a).toMatchObject({ state: "error", message: "No audio files in this folder" });
  });

  it("removes from the player before deleting the files", async () => {
    h.player.folders = ["C:\\music\\a"];
    await get().remove("a");
    expect(h.calls).toEqual(["removeFolder C:\\music\\a", "delete a"]);
    expect(get().jobs.a).toBeUndefined();
  });

  it("offers to retry a failed delete", async () => {
    h.deleteFails = true;
    await get().remove("a");
    expect(get().jobs.a).toMatchObject({ state: "error", op: "remove", message: "File in use" });
  });

  it("learns where albums live, and plays one by its folder", async () => {
    await get().locate();
    h.player.albums = [{ path: "C:\\music\\b" }];
    get().play("b");
    expect(h.calls).toEqual(["select C:\\music\\b", "play"]);
  });
});

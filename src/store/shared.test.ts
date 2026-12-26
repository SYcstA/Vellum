import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import FREE_ALBUMS from "../assets/albums.json";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const invoke = vi.fn(async (_cmd: string, _args?: unknown): Promise<unknown> => null);
vi.mock("@tauri-apps/api/core", () => ({ invoke, convertFileSrc: (p: string) => p }));
const load = vi.fn(async (_url: string) => ({ execute: vi.fn(async () => {}), select: vi.fn(async (sql: string): Promise<unknown[]> => (sql.includes("json_group_array") ? [{ notes: "[]" }] : [])) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/plugin-sql", () => ({ default: { load } }));
vi.mock("@tauri-apps/plugin-fs", () => ({
  BaseDirectory: {}, mkdir: async () => {}, readDir: async () => [], remove: async () => {}, rename: async () => {}, writeTextFile: async () => {},
}));
vi.mock("@tauri-apps/api/path", () => ({ appDataDir: async () => "app", join: async (...parts: string[]) => parts.join("/") }));

const win = window as any;
const realOpen = window.open;

/** What a window running these modules afresh gets. */
const boot = async <T,>(load: () => Promise<T>): Promise<T> => { vi.resetModules(); return load(); };
/** From here on this is a widget window, opened by the window it was until now. */
function becomeWidget() {
  win.opener = { closed: false, __vellum: win.__vellum };
  delete win.__vellum;
}
const counter = () => {
  const make = vi.fn(() => create<{ n: number }>()(persist(() => ({ n: 1 }), { name: "counter" })));
  return make;
};

beforeEach(() => {
  delete win.__vellum;
  win.opener = null;
  window.open = realOpen;
  localStorage.clear();
  vi.clearAllMocks();
});

describe("shared", () => {
  it("creates the store in the main window", async () => {
    const { shared } = await boot(() => import("./shared"));
    const make = counter();
    const useMain = shared("counter", make);
    expect(make).toHaveBeenCalledTimes(1);
    expect(useMain).toBe(make.mock.results[0].value);
  });

  it("gives a widget window the main window's store, without making one", async () => {
    const main = (await boot(() => import("./shared"))).shared("counter", counter());
    becomeWidget();
    localStorage.clear();
    const make = counter();
    const child = (await boot(() => import("./shared"))).shared("counter", make);

    expect(make).not.toHaveBeenCalled();
    expect(win.__vellum).toBeUndefined();
    expect(localStorage.length).toBe(0);
    child.setState({ n: 2 });
    expect(main.getState().n).toBe(2);
    main.setState({ n: 3 });
    expect(child.getState().n).toBe(3);
    expect(child.persist).toBe(main.persist);
  });

  it("renders changes of the main window through the widget window's React", async () => {
    const main = (await boot(() => import("./shared"))).shared("counter", counter());
    becomeWidget();
    const useChild = (await boot(() => import("./shared"))).shared("counter", counter());
    const div = document.createElement("div");
    const root = createRoot(div);
    const View = () => createElement("i", null, `${useChild((s) => s.n)}/${useChild().n}`);
    await act(async () => root.render(createElement(View)));
    expect(div.textContent).toBe("1/1");
    await act(async () => main.setState({ n: 5 }));
    expect(div.textContent).toBe("5/5");
    await act(async () => root.unmount());
  });

  it("stops listening once the widget window is closed", async () => {
    const main = (await boot(() => import("./shared"))).shared("counter", counter());
    const off = vi.fn();
    const subscribe = main.subscribe;
    main.subscribe = (l) => { const un = subscribe(l); return () => { off(); un(); }; };
    becomeWidget();
    const child = (await boot(() => import("./shared"))).shared("counter", counter());
    const listener = vi.fn();
    child.subscribe(listener);
    main.setState({ n: 2 });
    expect(listener).toHaveBeenCalledTimes(1);

    vi.stubGlobal("closed", true);
    main.setState({ n: 3 });
    main.setState({ n: 4 });
    vi.unstubAllGlobals();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(off).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["closed", { closed: true, __vellum: { counter: {} } }],
    ["another page", { closed: false }],
    ["another origin", { closed: false, get __vellum() { throw new DOMException("Blocked", "SecurityError"); } }],
  ])("creates its own store when the opener is %s", async (_, opener) => {
    win.opener = opener;
    const { shared, hasMain } = await boot(() => import("./shared"));
    const make = counter();
    shared("counter", make);
    expect(make).toHaveBeenCalledTimes(1);
    expect(hasMain()).toBe(false);
  });

  it("refuses to make what the main window should have had", async () => {
    win.opener = { closed: false, __vellum: {} };
    const { shared, hasMain } = await boot(() => import("./shared"));
    const make = counter();
    expect(hasMain()).toBe(true);
    expect(() => shared("counter", make)).toThrow("counter");
    expect(make).not.toHaveBeenCalled();
  });
});

describe("openWidget", () => {
  it("still opens a window after the notes editor took over window.open", async () => {
    const open = (window.open = vi.fn(() => null)) as any;
    const { openWidget } = await boot(() => import("./shared"));
    const editors = (window.open = vi.fn(() => null)) as any;
    openWidget("todo", "width=400,height=300");
    expect(open.mock.calls).toEqual([["/?w=todo", "w-todo", "width=400,height=300"]]);
    expect(open.mock.contexts[0]).toBe(window);
    expect(editors).not.toHaveBeenCalled();
  });
});

describe("Vellum's own stores in a widget window", () => {
  const all = () => boot(async () => ({
    app: (await import("./useAppStore")).useAppStore,
    focus: (await import("./useFocusStore")).useFocusStore,
    sound: (await import("./useSoundStore")).useSoundStore,
    albums: (await import("./useAlbumStore")).useAlbumStore,
    chime: await import("../utils/chime"),
    pill: await import("../utils/useMiniSync"),
    db: await import("./db"),
    backup: await import("./backupIO"),
  }));

  it("are the main window's, and so are the chime, the pill and the database", async () => {
    const setHandler = vi.fn();
    Object.defineProperty(navigator, "mediaSession", { configurable: true, value: { setActionHandler: setHandler } });
    const main = await all();
    expect(setHandler).toHaveBeenCalledTimes(4);
    const played: string[] = [];
    vi.stubGlobal("Audio", class { constructor(src = "") { if (src) played.push(src); } play = async () => {}; });
    localStorage.clear();
    becomeWidget();
    const child = await all();

    expect(setHandler).toHaveBeenCalledTimes(4); // no second listener for the media keys
    expect(localStorage.length).toBe(0);
    expect(win.__vellum).toBeUndefined();
    for (const k of ["app", "focus", "sound", "albums"] as const) expect(child[k].getState()).toBe(main[k].getState());
    expect(child.chime.playChime).toBe(main.chime.playChime);
    expect(child.pill.shrinkToPill).toBe(main.pill.shrinkToPill);

    child.chime.playChime("focus-done", "bell");
    expect(played).toHaveLength(1);
    await child.db.fetchTaskTitlesByDate("2026-12-01", "deadline");
    await main.db.fetchTaskTitlesByDate("2026-12-01", "deadline");
    expect(load).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("download a song once, also when Sound is closed and opened again meanwhile", async () => {
    const main = await all();
    let finish = (_folder: string) => {};
    invoke.mockImplementation(async (cmd) => cmd === "download_song" ? new Promise((r) => { finish = r; })
      : cmd === "list_audio" ? [{ name: "Free", path: "music/free", tracks: [{ name: "One", path: "music/free/1.m4a", bytes: 1 }] }] : null);
    const downloads = () => invoke.mock.calls.filter(([cmd]) => cmd === "download_song").length;
    const { id, tracks: [{ title }] } = FREE_ALBUMS[0];
    becomeWidget();
    (await all()).albums.getState().download(id, [title]);
    const again = await all(); // the same window name, a new page
    expect(again.albums.getState().jobs[id]).toMatchObject({ state: "downloading" });
    again.albums.getState().download(id, [title]);
    await vi.waitFor(() => expect(downloads()).toBeGreaterThan(0));
    finish("music/free");
    await vi.waitFor(() => expect(main.albums.getState().jobs[id]).toBeUndefined());
    expect(downloads()).toBe(1);
    expect(main.sound.getState().folders).toEqual(["music/free"]);
    expect(again.sound.getState().albums).toHaveLength(1);
    invoke.mockReset();
  });

  it("import a backup in the main window, so closing Settings halfway can't leave half the data", async () => {
    const main = await all();
    becomeWidget();
    const child = await all();
    expect(child.backup.importBackup).toBe(main.backup.importBackup);

    main.app.setState({ activeCategoryFilter: "gone", highlightedNoteId: "n9" });
    const empty = { categories: [], tasks: [], taskTags: [], notes: [], noteTaskTags: [], logs: [] };
    const path = await child.backup.importBackup({ app: "vellum", version: 1, exportedAt: "", ...empty } as any);
    expect(path).toMatch(/^app\/backups\//);
    expect(main.app.getState()).toMatchObject({ activeCategoryFilter: "", highlightedNoteId: null, dataEpoch: 1 });
  });
});

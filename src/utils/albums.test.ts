import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { albumBytes, albumFolder, albumSongs, downloadSong, FREE_ALBUMS, freeTrack, LICENCE_URLS, RELEASED, removeSongs, type AlbumTrack, type FreeAlbum } from "./albums";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

const track: AlbumTrack = { title: "Rain", artist: "Some One", file: "a.m4a", bytes: 1500, sha256: "0".repeat(64), licence: "CC BY 4.0", source: "https://example.com/rain" };

describe("albumBytes", () => {
  it("adds up the tracks", () => {
    const album: FreeAlbum = { id: "x", name: "X", artist: "Y", tracks: [track, { ...track, bytes: 500 }] };
    expect(albumBytes(album)).toBe(2000);
    expect(albumBytes({ ...album, tracks: [] })).toBe(0);
  });
});

describe("FREE_ALBUMS", () => {
  const tracks = FREE_ALBUMS.flatMap((a) => a.tracks);
  const unique = (values: string[]) => new Set(values.map((v) => v.toLowerCase())).size === values.length;

  it("has the twelve albums, each with tracks", () => {
    expect(FREE_ALBUMS.map((a) => a.name)).toEqual(["Lounge", "Late Night Lounge", "Sunny Beats", "City Nights", "Acoustic Morning", "Deep Focus", "Quiet Piano", "Cafe Jazz", "Lo-Fi", "Lo-Fi Chill", "Piano", "Christmas"]);
    for (const a of FREE_ALBUMS) {
      expect(a.id).toMatch(/^[a-z0-9-]+$/);
      expect(a.artist.trim()).not.toBe("");
      expect(a.tracks.length).toBeGreaterThan(0);
    }
  });

  it("uses every id and file name once", () => {
    expect(unique(FREE_ALBUMS.map((a) => a.id))).toBe(true);
    expect(unique(tracks.map((t) => t.file))).toBe(true);
    // The title is the file name on disk, so a repeat would overwrite its twin.
    for (const a of FREE_ALBUMS) expect(unique(a.tracks.map((t) => t.title))).toBe(true);
  });

  it("never forgets a released song, with its credit", () => {
    // After a change of the list by hand: add the new songs to released-songs.json and take none out.
    for (const a of FREE_ALBUMS) {
      for (const { title, artist, licence, source } of a.tracks) expect(RELEASED[a.id]).toContainEqual({ title, artist, licence, source });
      expect(unique(RELEASED[a.id].map((t) => t.title))).toBe(true);
    }
  });

  it("names the composer of classical pieces and keeps notes out of titles", () => {
    const classical = tracks.filter((t) => /Goldberg|Nocturne|Prelude|Gnossienne|Gymnopedie|Clair de lune|Beethoven|Schumann|Canon|Boat Song|Child Falling|Poet Speaks/.test(t.title));
    expect(classical).toHaveLength(28);
    expect(classical.filter((t) => !/; composer (J\.S\. Bach|Frédéric Chopin|Erik Satie|Claude Debussy|Ludwig van Beethoven|Robert Schumann|Felix Mendelssohn|Johann Pachelbel)$/.test(t.artist))).toEqual([]);
    expect(FREE_ALBUMS.find((a) => a.id === "piano")?.artist).toBe("Various artists");
    expect(tracks.filter((t) => t.title.includes("single file"))).toEqual([]);
  });

  it("links the artist's page where a copy elsewhere names another licence", () => {
    const at = (title: string) => tracks.find((t) => t.title === title)?.source;
    expect(at("Night Owl")).toBe("https://brokeforfree.bandcamp.com/album/directionless-ep");
    expect(at("Crazy Cat Lady")).toBe("https://popoi.bandcamp.com/track/crazy-cat-lady");
    expect(at("Easy nostalgia with melodica !")).toBe("https://chezmonplaisir.bandcamp.com/album/animal-summer-music-camp");
  });

  it.each(tracks.map((t) => [t.file, t] as const))("%s is complete", (_, t) => {
    // GitHub renames uploads with other characters, so the URL would not match.
    expect(t.file).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]*\.m4a$/);
    expect(t.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(t.sha256).not.toBe("0".repeat(64));
    expect(Number.isSafeInteger(t.bytes) && t.bytes > 100_000).toBe(true);
    expect(Object.keys(LICENCE_URLS)).toContain(t.licence);
    expect(t.source).toMatch(/^https:\/\/\S+$/);
    expect(t.title.trim() && t.artist.trim()).toBeTruthy();
  });
});

describe("the Rust commands", () => {
  let send: (id: string, title: string, done: number) => void;
  const unlisten = vi.fn();
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(listen).mockImplementation(async (name, handler) => {
      expect(name).toBe("album-progress");
      send = (id, title, done) => handler({ event: name, id: 0, payload: { id, title, done } } as never);
      return unlisten;
    });
  });

  const never = new AbortController().signal;

  it("downloads and passes on only its own progress", async () => {
    const progress = vi.fn();
    vi.mocked(invoke).mockImplementation(async () => {
      send("other", "Rain", 1);
      send("lofi", "Wind", 10); // a late one of the song before
      send("lofi", "Rain", 5);
      return "C:\\music\\Lo-Fi";
    });
    await expect(downloadSong("lofi", "Rain", progress, never)).resolves.toBe("C:\\music\\Lo-Fi");
    expect(invoke).toHaveBeenCalledWith("download_song", { id: "lofi", title: "Rain" });
    expect(progress.mock.calls).toEqual([[5]]);
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("rejects with the message itself and stops listening", async () => {
    vi.mocked(invoke).mockRejectedValue("No connection");
    await expect(downloadSong("lofi", "Rain", vi.fn(), never)).rejects.toBe("No connection");
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("an abort cancels the running download, and stops one that has not begun", async () => {
    let stop = (_: string) => {};
    vi.mocked(invoke).mockImplementation((cmd) => (cmd === "download_song" ? new Promise((_, reject) => { stop = reject; }) : Promise.resolve(stop("Cancelled"))) as never);
    const running = new AbortController(), early = new AbortController();
    const first = downloadSong("lofi", "Rain", vi.fn(), running.signal);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    running.abort();
    await expect(first).rejects.toBe("Cancelled");
    expect(invoke).toHaveBeenLastCalledWith("cancel_download", { id: "lofi" });
    vi.mocked(invoke).mockClear();
    const second = downloadSong("lofi", "Rain", vi.fn(), early.signal);
    early.abort();
    await expect(second).rejects.toBe("Cancelled");
    expect(vi.mocked(invoke).mock.calls.map((c) => c[0])).not.toContain("download_song");
  });

  it("removes songs and finds the folder by id", async () => {
    vi.mocked(invoke).mockResolvedValue("C:\\music\\Piano");
    await removeSongs("piano");
    await removeSongs("piano", ["Rain"]);
    await expect(albumFolder("piano")).resolves.toBe("C:\\music\\Piano");
    expect(vi.mocked(invoke).mock.calls).toEqual([
      ["remove_songs", { id: "piano", titles: null }],
      ["remove_songs", { id: "piano", titles: ["Rain"] }],
      ["album_folder", { id: "piano" }],
    ]);
  });
});

describe("albumSongs", () => {
  const t = (title: string, bytes: number) => ({ ...track, title, bytes });
  const album: FreeAlbum = { id: "x", name: "X", artist: "Y", tracks: [t("One?", 10), t("Two...", 20), t("Three", 30), t("Four", 40), t("Five", 50)] };
  const file = (name: string, bytes: number) => ({ name, path: `X\\${name}`, bytes });

  it("gives every song its state, whatever its number on disk", () => {
    const files = [file("07 One_", 10), file("02 Two", 19), file("99 Other", 5)];
    const songs = albumSongs(album, files, {
      "One?": { state: "done", message: "" }, Three: { state: "queued", message: "" }, Four: { state: "failed", message: "No connection" }, Five: { state: "done", message: "" },
    });
    expect(songs.map((s) => [s.title, s.state, s.path, s.message, s.listed, s.ours])).toEqual([
      ["One?", "here", "X\\07 One_", undefined, true, true],
      ["Two...", "missing", "X\\02 Two", undefined, true, true], // another size
      ["Three", "queued", undefined, undefined, true, true],
      ["Four", "failed", undefined, "No connection", true, true],
      ["Five", "missing", undefined, undefined, true, true],
      ["99 Other", "here", "X\\99 Other", undefined, false, false],
    ]);
    expect(songs.map((s) => s.bytes)).toEqual([10, 20, 30, 40, 50, 5]);
  });

  it("knows a song that left the list", () => {
    const real = FREE_ALBUMS[0];
    const [gone, ...tracks] = real.tracks;
    const songs = albumSongs({ ...real, tracks }, [file(`01 ${gone.title}`, 7)]);
    expect(songs).toHaveLength(real.tracks.length);
    expect(songs[songs.length - 1]).toMatchObject({ title: gone.title, artist: gone.artist, bytes: 7, state: "here", listed: false, ours: true });
  });
});

describe("freeTrack", () => {
  const [a, b] = FREE_ALBUMS[0].tracks;
  it("finds a downloaded song by folder name and number or title", () => {
    for (const name of [`01 ${a.title}`, `12 ${a.title}`, a.title]) expect(freeTrack(FREE_ALBUMS[0].name, name)).toBe(a);
    expect(freeTrack(FREE_ALBUMS[0].name, `02 ${b.title}`)).toBe(b);
  });
  it("knows nothing about the user's own files", () => {
    expect(freeTrack("My mix", `01 ${a.title}`)).toBeUndefined();
    expect(freeTrack(FREE_ALBUMS[0].name, "01 Something else")).toBeUndefined();
  });
});

describe("LICENCE_URLS", () => {
  it("links each licence to its own deed", () => {
    expect(LICENCE_URLS).toEqual({
      "Public domain": "https://creativecommons.org/publicdomain/mark/1.0/",
      "CC0": "https://creativecommons.org/publicdomain/zero/1.0/",
      "CC BY 2.5": "https://creativecommons.org/licenses/by/2.5/",
      "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
      "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
    });
  });
});

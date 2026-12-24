import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { albumBytes, albumFolder, cancelDownload, deleteAlbum, downloadAlbum, FREE_ALBUMS, freeTrack, LICENCE_URLS, type AlbumTrack, type FreeAlbum } from "./albums";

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

  it("names the composer of classical pieces and keeps notes out of titles", () => {
    const classical = tracks.filter((t) => /Goldberg|Nocturne|Prelude|Gnossienne|Gymnopedie|Clair de lune/.test(t.title));
    expect(classical).toHaveLength(15);
    expect(classical.filter((t) => !/; composer (J\.S\. Bach|Frédéric Chopin|Erik Satie|Claude Debussy)$/.test(t.artist))).toEqual([]);
    expect(FREE_ALBUMS.find((a) => a.id === "piano")?.artist).toBe("Kimiko Ishizaka, Musopen");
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
  let send: (id: string, done: number, total: number) => void;
  const unlisten = vi.fn();
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(listen).mockImplementation(async (name, handler) => {
      expect(name).toBe("album-progress");
      send = (id, done, total) => handler({ event: name, id: 0, payload: { id, done, total } } as never);
      return unlisten;
    });
  });

  it("downloads and passes on only its own progress", async () => {
    const progress = vi.fn();
    vi.mocked(invoke).mockImplementation(async () => {
      send("other", 1, 2);
      send("lofi", 5, 10);
      return "C:\\music\\Lo-Fi";
    });
    await expect(downloadAlbum("lofi", progress)).resolves.toBe("C:\\music\\Lo-Fi");
    expect(invoke).toHaveBeenCalledWith("download_album", { id: "lofi" });
    expect(progress.mock.calls).toEqual([[5, 10]]);
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("rejects with the message itself and stops listening", async () => {
    vi.mocked(invoke).mockRejectedValue("No connection");
    await expect(downloadAlbum("lofi", vi.fn())).rejects.toBe("No connection");
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("cancels, deletes and finds the folder by id", async () => {
    vi.mocked(invoke).mockResolvedValue("C:\\music\\Piano");
    await cancelDownload("piano");
    await deleteAlbum("piano");
    await expect(albumFolder("piano")).resolves.toBe("C:\\music\\Piano");
    expect(vi.mocked(invoke).mock.calls).toEqual([
      ["cancel_download", { id: "piano" }],
      ["delete_album", { id: "piano" }],
      ["album_folder", { id: "piano" }],
    ]);
  });
});

describe("freeTrack", () => {
  const [a, b] = FREE_ALBUMS[0].tracks;
  it("finds a downloaded song by folder name and number or title", () => {
    expect(freeTrack(FREE_ALBUMS[0].name, `01 ${a.title}`)).toBe(a);
    expect(freeTrack(FREE_ALBUMS[0].name, b.title)).toBe(b);
  });
  it("knows nothing about the user's own files", () => {
    expect(freeTrack("My mix", `01 ${a.title}`)).toBeUndefined();
    expect(freeTrack(FREE_ALBUMS[0].name, "01 Something else")).toBeUndefined();
  });
});

describe("LICENCE_URLS", () => {
  it("links each licence to its own deed", () => {
    expect(LICENCE_URLS).toEqual({
      "CC0": "https://creativecommons.org/publicdomain/zero/1.0/",
      "CC BY 2.5": "https://creativecommons.org/licenses/by/2.5/",
      "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
      "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
    });
  });
});

import { useShallow } from "zustand/react/shallow";
import { songsOf, useAlbumStore } from "../../store/useAlbumStore";
import { albumList, FAVORITES, inside, useSoundStore, type Track } from "../../store/useSoundStore";
import { useTagStore } from "../../store/useTagStore";
import { FREE_ALBUMS, freeTrack, songName, totalBytes, type AlbumSong } from "../../utils/albums";

/** An album as the player shows it, downloaded or not. */
export type Entry = {
  /** FAVORITES, the id of a free album, or a path. */
  id: string;
  name: string;
  songs: AlbumSong[];
  /** What the player calls it; undefined while there is nothing to play. */
  path?: string;
  free?: boolean;
  /** The user's folder it comes from, and how many albums that one holds. */
  folder?: string;
  siblings?: number;
  gone?: boolean;
};

export const folderName = (path: string) => path.replace(/\\+$/, "").split(/[\\/]/).pop() || path;
export const playable = (e: Entry) => e.songs.filter((s) => s.path);
export const absent = (e: Entry) => e.songs.filter((s) => s.listed && s.state !== "here");
export const megabytes = (bytes: number) => `${bytes ? Math.max(1, Math.round(bytes / 1e6)) : 0} MB`;
export const count = (n: number, what = "song") => `${n} ${n === 1 ? what : `${what}s`}`;
/** What stands under the name of an album. */
export function about(e: Entry): string {
  if (e.gone) return "Not found";
  const here = playable(e).length;
  if (e.free && here === 0) return megabytes(totalBytes(e.songs));
  return here < e.songs.length ? `${here} of ${count(e.songs.length)}` : count(here);
}

/** `free`: the name of the free album it was downloaded with, if it was. `tags`: what the user's own songs say. */
const known = (t: Track, tags: ReturnType<typeof useTagStore.getState>["songs"], free?: string): AlbumSong => {
  const song = free === undefined ? undefined : freeTrack(free, t.name), own = free === undefined ? tags[t.path] : undefined;
  const title = song?.title ?? own?.title ?? t.name;
  return { title, name: song ? songName(song) : title, artist: own?.artist ?? undefined, bytes: t.bytes, state: "here", path: t.path, listed: false, ours: false };
};

/** Every album once: the favourites, the free albums, and what is the user's own. */
export function useLibrary() {
  const player = useSoundStore(useShallow(({ albums, folders, missing, starred, checked, trackPath }) => ({ albums, folders, missing, starred, checked, trackPath })));
  const work = useAlbumStore(useShallow(({ jobs, paths }) => ({ jobs, paths })));
  const tags = useTagStore((s) => s.songs);
  const { albums, folders, missing, checked, trackPath } = player;
  const ours = Object.values(work.paths);
  const freeAlbumOf = (path: string) => albums.find((a) => ours.includes(a.path) && a.tracks.some((t) => t.path === path))?.name;

  const favorites: Entry = {
    id: FAVORITES, name: "Favorites", path: FAVORITES,
    songs: albumList(player)[0].tracks.map((t) => known(t, tags, freeAlbumOf(t.path))),
  };
  const genres = FREE_ALBUMS.map(({ id, name }): Entry =>
    ({ id, name, free: true, songs: songsOf(id, work, player), path: albums.find((a) => a.path === work.paths[id])?.path }));
  const own = folders.filter((f) => !ours.includes(f)).flatMap((folder): Entry[] => {
    const held = albums.filter((a) => inside(folder, a.path) && !ours.includes(a.path));
    if (held.length === 0) return [{ id: folder, name: folderName(folder), songs: [], folder, siblings: 0, gone: missing.includes(folder) }];
    return held.map((a) => ({ id: a.path, name: a.name, path: a.path, songs: a.tracks.map((t) => known(t, tags)), folder, siblings: held.length }));
  }).filter((e, i, list) => list.findIndex((o) => o.id === e.id) === i);

  const every = [favorites, ...genres, ...own];
  const on = (e: Entry) => e.path !== undefined && checked.includes(e.path) && playable(e).length > 0;
  /** The album the song in the player comes from. */
  const current = trackPath === null ? undefined : [...genres, ...own].find((e) => e.songs.some((s) => s.path === trackPath));
  const song = current?.songs.find((s) => s.path === trackPath);
  /** Instead of a title. */
  const silent = albums.length > 0 ? "Nothing playing" : "No music yet";
  return { favorites, genres, own, every, on, current, song, silent, main: current ?? every.find(on) };
}
export type Library = ReturnType<typeof useLibrary>;

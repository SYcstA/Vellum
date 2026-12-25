import { useEffect } from "react";
import { FAVORITES, useSoundStore } from "../../store/useSoundStore";
import { firstPicture, useTagStore } from "../../store/useTagStore";
import type { Entry, Library } from "./library";

/** The user's own album: the only kind with a picture. */
export const isOwn = (e?: Entry) => e?.path !== undefined && !e.free && e.path !== FAVORITES;

/** The chosen picture of the user's own album, or the first one in its songs. */
export function useAlbumPicture(entry?: Entry) {
  const album = isOwn(entry) ? entry!.path! : "";
  const first = useTagStore((s) => (album ? firstPicture(entry!.songs.map((x) => x.path), s.songs) : ""));
  useEffect(() => { if (album) void useTagStore.getState().showAlbum(album); }, [album, first]);
  return useTagStore((s) => s.albums[album]);
}

/** The picture for the player: the album's chosen one, or the one in the song itself. */
export function usePlayerPicture({ current }: Library): string | undefined {
  const album = useAlbumPicture(current);
  const path = useSoundStore((s) => s.trackPath);
  const from = useTagStore((s) => firstPicture([path ?? undefined], s.songs));
  const url = useTagStore((s) => s.player.url);
  useEffect(() => { void useTagStore.getState().showSong(path); }, [path, from]);
  return album?.chosen ? album.url : isOwn(current) && from ? url : undefined;
}

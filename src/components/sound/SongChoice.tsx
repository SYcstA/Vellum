import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useAlbumStore } from "../../store/useAlbumStore";
import { useAppStore } from "../../store/useAppStore";
import { FREE_ALBUMS, totalBytes } from "../../utils/albums";
import { glassStyle } from "../../utils/glass";
import Cover from "./Cover";
import { count, megabytes } from "./library";
import { Box, IconButton, RING, usePrimary } from "./parts";

/** The first start of a new install: which free songs to download. Shows while useAlbumStore says so. */
function SongChoice() {
  const open = useAlbumStore((s) => s.songChoice === "open");
  return open ? <Screen /> : null;
}

function Screen() {
  const theme = useAppStore((s) => s.widgetThemeColor);
  const opacity = useAppStore((s) => s.widgetOpacity);
  const primary = usePrimary();
  const dialog = useRef<HTMLDialogElement>(null);
  const [left, setLeft] = useState<Record<string, string[]>>({});
  const [album, setAlbum] = useState<(typeof FREE_ALBUMS)[number] | null>(null);
  const came = useRef<string | null>(null);

  useEffect(() => {
    dialog.current!.showModal();
    dialog.current!.querySelector<HTMLElement>("[data-start]")?.focus();
  }, []);
  useEffect(() => {
    if (album) dialog.current!.querySelector<HTMLElement>("button")?.focus();
    else if (came.current) dialog.current!.querySelector<HTMLElement>(`[data-album="${came.current}"]`)?.focus();
    came.current = album?.id ?? null;
  }, [album]);

  const chosen = (a: (typeof FREE_ALBUMS)[number]) => a.tracks.filter((t) => !left[a.id]?.includes(t.title));
  const bytes = totalBytes(FREE_ALBUMS.flatMap(chosen));
  const { closeSongChoice, download } = useAlbumStore.getState();
  const start = () => {
    for (const a of FREE_ALBUMS) {
      const songs = chosen(a);
      if (songs.length > 0) download(a.id, songs.length < a.tracks.length ? songs.map((t) => t.title) : undefined);
    }
    closeSongChoice();
    // Where the progress is.
    useAppStore.setState({ isSoundOpen: true, raised: { name: "sound" } });
  };
  const row = "flex items-center gap-3 rounded-lg hover:bg-white/5 transition-colors";

  return (
    <dialog ref={dialog} data-widget="sound" aria-label="Choose your music" onCancel={(e) => { e.preventDefault(); if (album) setAlbum(null); else closeSongChoice(); }}
      className="glass-noise m-auto w-[min(600px,calc(100vw-32px))] h-[min(532px,calc(100vh-32px))] rounded-2xl p-0 overflow-hidden open:flex flex-col select-none backdrop:bg-black/40 backdrop:backdrop-blur-sm"
      style={glassStyle(theme, Math.max(opacity, 0.96))}>
      <div className="shrink-0 flex items-center gap-2.5 h-16 px-5">
        {album && <IconButton icon={ChevronLeft} name="Back" size={18} className="-ml-2" onClick={() => setAlbum(null)} />}
        {album && <Cover id={album.id} className="w-9 h-9 rounded-lg" />}
        <h2 className="flex-1 min-w-0 truncate text-lg font-semibold tracking-tight text-white/90">{album ? album.name : "Choose your music"}</h2>
        {album && <span className="shrink-0 text-xs tabular-nums text-white/60">{chosen(album).length} of {count(album.tracks.length)}</span>}
      </div>
      <ul key={album?.id} className={`sound-page sound-scroll flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable] pl-3 pr-1 pb-4 grid content-start ${album ? "" : "gap-y-0.5 sm:grid-cols-2 gap-x-2"}`}>
        {album ? album.tracks.map((t) => (
          <li key={t.title}>
            <label className={`${row} px-2 py-1.5 cursor-pointer`}>
              <Box look="strong" checked={chosen(album).includes(t)} aria-label={t.title} onChange={() => {
                const now = left[album.id] ?? [];
                setLeft({ ...left, [album.id]: now.includes(t.title) ? now.filter((x) => x !== t.title) : [...now, t.title] });
              }} />
              <span className="flex-1 min-w-0">
                <span className="block truncate text-[13px] text-white/90">{t.title}</span>
                <span className="block truncate text-[11px] text-white/60">{t.artist}</span>
              </span>
              <span className="shrink-0 text-[11px] tabular-nums text-white/60">{megabytes(t.bytes)}</span>
            </label>
          </li>
        )) : FREE_ALBUMS.map((a) => {
          const n = chosen(a).length;
          return (
            <li key={a.id} className={row}>
              <label className="self-stretch pl-2 flex items-center cursor-pointer">
                <Box look="strong" checked={n === a.tracks.length} aria-label={a.name} ref={(el) => { if (el) el.indeterminate = n > 0 && n < a.tracks.length; }}
                  onChange={() => setLeft({ ...left, [a.id]: n === a.tracks.length ? a.tracks.map((t) => t.title) : [] })} />
              </label>
              <button data-album={a.id} aria-label={`Open ${a.name}`} onClick={() => setAlbum(a)} className={`flex-1 min-w-0 flex items-center gap-3 pr-2 py-1.5 text-left rounded-lg cursor-pointer ${RING}`}>
                <Cover id={a.id} faded={n === 0} className="w-[52px] h-[52px] rounded-xl" />
                <span className="flex-1 min-w-0">
                  <span className={`block truncate text-sm font-medium leading-snug ${n ? "text-white/90" : "text-white/60"}`}>{a.name}</span>
                  <span className="block truncate text-xs text-white/60">{n === a.tracks.length || n === 0 ? count(a.tracks.length) : `${n} of ${count(a.tracks.length)}`}, {megabytes(totalBytes(n ? chosen(a) : a.tracks))}</span>
                </span>
                <ChevronRight size={15} strokeWidth={1.75} className="shrink-0 text-white/50" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="shrink-0 flex items-center justify-end gap-2 px-5 py-3.5 border-t border-white/8">
        <button className={`px-4 py-2 rounded-lg text-[13px] font-medium text-white/60 hover:text-white/90 hover:bg-white/10 transition-colors cursor-pointer ${RING}`} onClick={closeSongChoice}>Skip</button>
        <button data-start className={`${primary} px-5 py-2 rounded-lg text-[13px] font-medium tabular-nums`} disabled={bytes === 0} onClick={start}>Download {megabytes(bytes)}</button>
      </div>
    </dialog>
  );
}

export default SongChoice;

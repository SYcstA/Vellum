import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useAlbumStore } from "../../store/useAlbumStore";
import { useAppStore } from "../../store/useAppStore";
import { FREE_ALBUMS, songName, totalBytes } from "../../utils/albums";
import { glassStyle } from "../../utils/glass";
import { Box, CheckAll, IconButton, MAIN, PLAIN, RING } from "../ui";
import Cover from "./Cover";
import { count, megabytes } from "./library";

/** The first start of a new install: Dashboard or Floating, then which free songs to download. Shows while useAlbumStore says so. */
function SongChoice() {
  const open = useAlbumStore((s) => s.songChoice === "open");
  return open ? <Screen /> : null;
}

type Mode = ReturnType<typeof useAppStore.getState>["displayMode"];

const ASK = "How do you want to use Vellum?";

/** A screen with the widgets and the Dock on it: in one window, or each in its own. */
function Drawing({ mode }: { mode: Mode }) {
  const own = mode === "floating";
  const widgets = own ? [[14, 14, 46, 60], [68, 24, 38, 34], [114, 12, 32, 72]] : [[31, 21, 31, 47], [66, 21, 29, 22], [66, 47, 29, 21], [99, 21, 30, 47]];
  return (
    <svg viewBox="0 0 160 100" fill="currentColor" className="shrink-0 w-28 sm:w-full text-white/60" aria-hidden="true">
      <rect x="1" y="1" width="158" height="98" rx="8" fillOpacity=".08" stroke="currentColor" strokeOpacity=".35" />
      {!own && <rect x="23" y="13" width="114" height="74" rx="6" fillOpacity=".12" stroke="currentColor" strokeOpacity=".7" />}
      {widgets.map(([x, y, w, h]) => (
        <g key={`${x} ${y}`}>
          <rect x={x} y={y} width={w} height={h} rx="4" fillOpacity={own ? 0.12 : 0.22} stroke="currentColor" strokeOpacity={own ? 0.7 : 0} />
          <rect x={x + 5} y={y + 5} width={w * 0.45} height="3" rx="1.5" fillOpacity=".7" />
        </g>
      ))}
      <rect x="58" y={own ? 84 : 74} width="44" height="8" rx="4" className="text-indigo-300" />
    </svg>
  );
}

function Screen() {
  const theme = useAppStore((s) => s.widgetThemeColor);
  const opacity = useAppStore((s) => s.widgetOpacity);
  const dialog = useRef<HTMLDialogElement>(null);
  const [left, setLeft] = useState<Record<string, string[]>>({});
  const [album, setAlbum] = useState<(typeof FREE_ALBUMS)[number] | null>(null);
  const came = useRef<string | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);

  useEffect(() => { dialog.current!.showModal(); }, []);
  // Neither way of using Vellum is the marked one.
  useEffect(() => { (dialog.current!.querySelector<HTMLElement>("[data-start]") ?? dialog.current!).focus(); }, [mode]);
  useEffect(() => {
    if (album) dialog.current!.querySelector<HTMLElement>("button")?.focus();
    else if (came.current) dialog.current!.querySelector<HTMLElement>(`[data-album="${came.current}"]`)?.focus();
    came.current = album?.id ?? null;
  }, [album]);

  const shown = album ? [album] : FREE_ALBUMS;
  const chosen = (a: (typeof FREE_ALBUMS)[number]) => a.tracks.filter((t) => !left[a.id]?.includes(t.title));
  const bytes = totalBytes(FREE_ALBUMS.flatMap(chosen));
  const { closeSongChoice, download } = useAlbumStore.getState();
  const start = () => {
    for (const a of FREE_ALBUMS) {
      const songs = chosen(a);
      if (songs.length > 0) download(a.id, songs.length < a.tracks.length ? songs.map((t) => t.title) : undefined);
    }
    // Where the progress is.
    useAppStore.setState({ isSoundOpen: true, raised: { name: "sound" } });
    close();
  };
  /** Only now to Floating mode: this window hides then, with the choice in it. */
  const close = () => {
    closeSongChoice();
    if (mode === "floating") useAppStore.getState().setDisplayMode(mode);
  };
  const row = "flex items-center gap-3 rounded-lg hover:bg-white/5 transition-colors";

  return (
    <dialog ref={dialog} data-widget="sound" tabIndex={-1} aria-label={mode ? "Choose your music" : ASK} onCancel={(e) => { e.preventDefault(); if (!mode) setMode("dashboard"); else if (album) setAlbum(null); else close(); }}
      className="outline-none glass-noise m-auto w-[min(600px,calc(100vw-32px))] h-[min(532px,calc(100vh-32px))] rounded-2xl p-0 overflow-hidden open:flex flex-col select-none backdrop:bg-black/40 backdrop:backdrop-blur-sm"
      style={glassStyle(theme, Math.max(opacity, 0.96))}>
      {!mode ? (
        <div className="flex-1 min-h-0 overflow-y-auto fade-end p-5 pb-4 flex flex-col sm:justify-center gap-5 sm:gap-7">
          <h2 className="mt-0.5 sm:text-center text-lg font-semibold tracking-tight text-balance text-white/90">{ASK}</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {([["dashboard", "Dashboard", "All widgets in one window"], ["floating", "Floating", "Each widget in its own window"]] as const).map(([m, name, about]) => (
              <button key={m} onClick={() => setMode(m)} className={`p-4 flex sm:flex-col items-center gap-4 text-left sm:text-center rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 transition-colors cursor-pointer ${RING}`}>
                <Drawing mode={m} />
                <span>
                  <span className="block text-[15px] font-semibold leading-snug text-white/90">{name}</span>
                  <span className="block mt-0.5 text-xs text-white/60">{about}</span>
                </span>
              </button>
            ))}
          </div>
          <p className="sm:text-center text-xs text-white/60">Switch anytime from the Dock</p>
        </div>
      ) : <>
      <div className="shrink-0 flex items-center gap-2.5 h-16 px-5">
        {album && <IconButton icon={ChevronLeft} name="Back" size={18} className="-ml-2" onClick={() => setAlbum(null)} />}
        {album && <Cover id={album.id} className="w-9 h-9 rounded-lg" />}
        <h2 className="flex-1 min-w-0 truncate text-lg font-semibold tracking-tight text-white/90" title={album?.name}>{album ? album.name : "Choose your music"}</h2>
        <CheckAll what="songs" checked={shown.flatMap(chosen).length} of={shown.flatMap((a) => a.tracks).length}
          onChange={(on) => setLeft({ ...left, ...Object.fromEntries(shown.map((a) => [a.id, on ? [] : a.tracks.map((t) => t.title)])) })} />
      </div>
      <ul key={album?.id} className={`sound-page fade-end flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable] pl-3 pr-1 pb-4 grid content-start ${album ? "" : "gap-y-0.5 sm:grid-cols-2 gap-x-2"}`}>
        {album ? album.tracks.map((t) => (
          <li key={t.title}>
            <label className={`${row} px-2 py-1.5 cursor-pointer`}>
              <Box look="strong" checked={chosen(album).includes(t)} aria-label={songName(t)} onChange={() => {
                const now = left[album.id] ?? [];
                setLeft({ ...left, [album.id]: now.includes(t.title) ? now.filter((x) => x !== t.title) : [...now, t.title] });
              }} />
              <span title={songName(t)} className="flex-1 min-w-0 line-clamp-2 text-[13px] text-white/90">{songName(t)}</span>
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
        <button className={`${PLAIN} px-4 py-2 rounded-lg text-[13px]`} onClick={close}>Skip</button>
        <button data-start className={`${MAIN} px-5 py-2 rounded-lg text-[13px] tabular-nums`} disabled={bytes === 0} onClick={start}>Download {megabytes(bytes)}</button>
      </div>
      </>}
    </dialog>
  );
}

export default SongChoice;

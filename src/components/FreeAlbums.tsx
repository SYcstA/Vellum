import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Download, Play, Trash2 } from "lucide-react";
import { useAlbumStore } from "../store/useAlbumStore";
import { useAppStore } from "../store/useAppStore";
import { useSoundStore } from "../store/useSoundStore";
import { albumBytes, creditLine, FREE_ALBUMS, type FreeAlbum } from "../utils/albums";

const RING = "outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";
const SMALL = `shrink-0 flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-lg transition-colors cursor-pointer ${RING}`;
const QUIET = `${SMALL} bg-white/5 border border-white/10 text-white/70 hover:bg-white/10`;
const ICON = `shrink-0 flex items-center justify-center w-6 h-6 rounded-lg transition-colors cursor-pointer hover:bg-white/10 ${RING}`;

const size = (a: FreeAlbum) => `${a.tracks.length} ${a.tracks.length === 1 ? "song" : "songs"}, ${Math.max(1, Math.round(albumBytes(a) / 1e6))} MB`;

function Row({ album, onPlay }: { album: FreeAlbum; onPlay: () => void }) {
  const { id, name, artist } = album;
  const job = useAlbumStore((s) => s.jobs[id]);
  const folder = useAlbumStore((s) => s.paths[id]);
  const present = useSoundStore((s) => !!folder && s.folders.includes(folder) && !s.missing.includes(folder));
  const isLight = useAppStore((s) => s.widgetThemeColor) === "light";
  const [asking, setAsking] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  const primary = `${SMALL} text-white ${isLight ? "bg-indigo-600 hover:bg-indigo-700" : "bg-indigo-500/60 hover:bg-indigo-500/80"}`;
  const { download, cancel, remove, play } = useAlbumStore.getState();
  const percent = job?.total ? Math.floor((job.done / job.total) * 100) : 0;

  /** The pressed button is usually gone afterwards; a keyboard user stays on this row. */
  const act = (e: React.MouseEvent, change: () => void, to = "button") => {
    // The second click of a double click lands on whatever took the button's place.
    if (e.detail > 1) return;
    change();
    if (e.detail === 0) requestAnimationFrame(() => row.current?.querySelector<HTMLElement>(to)?.focus());
  };

  let actions;
  if (job?.state === "waiting" || job?.state === "downloading") {
    actions = <>
      {job.state === "waiting" && <span className="shrink-0 text-[10px] text-white/60">Waiting</span>}
      <button key="cancel" className={QUIET} aria-label={`Cancel ${name}`} onClick={(e) => act(e, () => cancel(id))}>Cancel</button>
    </>;
  } else if (job?.state === "removing") {
    actions = <span className="shrink-0 text-[10px] text-white/60">Removing</span>;
  } else if (job?.state === "error") {
    actions = <button key="retry" className={QUIET} aria-label={`Retry ${name}`} onClick={(e) => act(e, () => (job.op === "remove" ? void remove(id) : download(id)))}>Retry</button>;
  } else if (present && asking) {
    actions = (
      <div role="group" aria-label={`Remove ${name}?`} className="shrink-0 flex items-center gap-1"
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setAsking(false); requestAnimationFrame(() => row.current?.querySelector<HTMLElement>("[data-remove]")?.focus()); } }}>
        <span className="text-[11px] text-white/80">Remove?</span>
        <button className={`${SMALL} bg-red-500/20 border border-red-500/30 text-red-300 hover:bg-red-500/30`} onClick={(e) => act(e, () => { setAsking(false); void remove(id); })}>Yes</button>
        <button autoFocus className={QUIET} onClick={(e) => act(e, () => setAsking(false), "[data-remove]")}>No</button>
      </div>
    );
  } else if (present) {
    actions = <>
      <button key="play" className={primary} aria-label={`Play ${name}`} onClick={(e) => { if (e.detail > 1) return; play(id); onPlay(); }}>
        <Play size={12} strokeWidth={2} />Play
      </button>
      <button key="remove" data-remove className={`${ICON} text-white/50 hover:text-red-300`} aria-label={`Remove ${name}`} title="Remove" onClick={(e) => { if (e.detail <= 1) setAsking(true); }}>
        <Trash2 size={13} strokeWidth={1.75} />
      </button>
    </>;
  } else {
    actions = (
      <button key="download" className={primary} aria-label={`Download ${name}`} onClick={(e) => act(e, () => { setAsking(false); download(id); })}>
        <Download size={12} strokeWidth={2} />Download
      </button>
    );
  }

  return (
    <li ref={row} className="py-1.5 border-t border-white/10 first:border-t-0">
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <p className="truncate text-xs font-medium text-white/90" title={name}>{name}</p>
          {/* Wraps in a narrow widget rather than cutting the artist off. */}
          <p className="flex flex-wrap gap-x-2 text-[10px] leading-snug text-white/60">
            <span className="max-w-full truncate" title={artist}>{artist}</span>
            <span className="shrink-0">{size(album)}</span>
          </p>
        </div>
        {actions}
      </div>
      {job?.state === "downloading" && (
        <div className="flex items-center gap-2 mt-1">
          <div role="progressbar" aria-label={`Downloading ${name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
            className="flex-1 h-1 rounded-full overflow-hidden" style={{ background: isLight ? "rgb(0 0 0 / 0.15)" : "rgb(255 255 255 / 0.15)" }}>
            <div className={`h-full rounded-full ${isLight ? "bg-indigo-600" : "bg-indigo-400"}`} style={{ width: `${percent}%` }} />
          </div>
          <span className="w-7 shrink-0 text-right text-[10px] font-mono text-white/60">{percent}%</span>
        </div>
      )}
      {job?.state === "error" && <p className="mt-0.5 text-[11px] leading-snug text-red-300 [overflow-wrap:anywhere] line-clamp-2" title={job.message}>{job.message}</p>}
    </li>
  );
}

/** The free albums, in place of the player until Back or Play. */
function FreeAlbums({ onBack }: { onBack: () => void }) {
  const [credits, setCredits] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    back.current?.focus({ preventScroll: true });
    void useAlbumStore.getState().locate();
  }, []);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="shrink-0 flex items-center gap-1.5 pb-1">
        <button ref={back} className={`${ICON} -ml-1 text-white/70`} aria-label="Back" title="Back" onClick={onBack}>
          <ChevronLeft size={15} strokeWidth={2} />
        </button>
        <h3 className="flex-1 min-w-0 truncate text-xs font-semibold text-white/90">Free albums</h3>
        <button className={`${SMALL} ${credits ? "bg-white/10 text-white/90" : "text-white/60 hover:bg-white/10"}`} aria-pressed={credits} onClick={() => setCredits(!credits)}>Credits</button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto -mx-1 px-1">
        {credits ? (
          <div className="select-text cursor-text text-[10px] leading-snug text-white/70 [overflow-wrap:anywhere]" tabIndex={0} aria-label="Credits">
            {FREE_ALBUMS.map((a) => (
              <section key={a.id} className="pb-2">
                <h4 className="font-semibold text-white/90">{a.name}</h4>
                <ul>{a.tracks.map((t) => <li key={t.file} className="pt-0.5">{creditLine(t)}</li>)}</ul>
              </section>
            ))}
          </div>
        ) : (
          <ul>{FREE_ALBUMS.map((a) => <Row key={a.id} album={a} onPlay={onBack} />)}</ul>
        )}
      </div>
    </div>
  );
}

export default FreeAlbums;

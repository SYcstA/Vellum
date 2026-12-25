import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Download, ImagePlus, LoaderCircle, Play, RotateCw, Trash2 } from "lucide-react";
import { useAlbumStore } from "../../store/useAlbumStore";
import { FAVORITES, useSoundStore } from "../../store/useSoundStore";
import { useTagStore } from "../../store/useTagStore";
import { totalBytes, type AlbumSong } from "../../utils/albums";
import { Box, CheckAll, IconButton, MAIN, PLAIN, QUIET, RING, SMALL, SOFT, SOFT_DANGER } from "../ui";
import Cover from "./Cover";
import { about, absent, count, folderName, megabytes, playable, type Entry, type Library } from "./library";
import { KeepFocus, Playing, StarButton } from "./parts";
import { isOwn, useAlbumPicture } from "./pictures";

/** Only there when the row is pointed at or has the keyboard, over the end of the name (.song in App.css), so the list stays calm. */
const ON_ROW = "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity";

function Song({ song, entry, locked, keepFocus }: { song: AlbumSong; entry: Entry; locked: boolean; keepFocus: (e: React.MouseEvent) => void }) {
  const { title, name, artist, path, state } = song;
  const current = useSoundStore((s) => path !== undefined && s.trackPath === path);
  const loved = useSoundStore((s) => path !== undefined && s.starred.includes(path));
  const on = useSoundStore((s) => path !== undefined && !s.skipped.includes(path));
  const { download, remove } = useAlbumStore.getState();
  const player = useSoundStore.getState();
  const away = song.listed && state !== "here" && state !== "queued" && state !== "loading";
  const removable = path !== undefined && song.ours && !away;
  const hidden = Number(removable) + Number(path !== undefined && !loved);
  const text = <>
    <span className={`song-name ${artist ? "block truncate" : "line-clamp-2 break-words"} text-xs ${current ? "font-medium text-indigo-200" : on ? "text-white/90" : "text-white/60"}`}>{name}</span>
    {artist && <span className="song-name block truncate text-[11px] leading-tight text-white/60">{artist}</span>}
  </>;
  return (
    <li style={{ "--over": `${26 * hidden + 8}px` } as React.CSSProperties} className={`${hidden ? "song" : ""} group -mx-2 px-2 flex items-center gap-2.5 rounded-lg transition-colors [content-visibility:auto] [contain-intrinsic-size:auto_30px] ${current ? "bg-white/10" : "hover:bg-white/5"}`}>
      {path ? <Box checked={on} onChange={() => player.toggleSong(path)} aria-label={`Include ${name}`} title="Play" /> : <span className="w-4 shrink-0" />}
      {path ? (
        <button aria-current={current} title={name} onClick={() => player.selectTrack(path, entry.path)}
          className={`flex-1 min-w-0 min-h-[30px] py-1 text-left rounded cursor-pointer ${RING} focus-visible:ring-inset`}>{text}</button>
      ) : <span title={name} className="flex-1 min-w-0 min-h-[30px] py-1 flex flex-col justify-center">{text}</span>}
      {/* First those that show on hover, then those that stay. */}
      <span className="song-buttons relative shrink-0 flex items-center gap-0.5 -mr-1">
        {state === "queued" && <span className="px-1 text-[11px] text-white/60">Waiting</span>}
        {state === "loading" && <LoaderCircle size={13} strokeWidth={2} className="m-1.5 text-white/60 animate-spin motion-reduce:animate-none" role="img" aria-label="Downloading" />}
        {away && !path && <span className="px-0.5 text-[11px] tabular-nums text-white/60">{megabytes(song.bytes)}</span>}
        {away && <IconButton icon={state === "failed" ? RotateCw : Download} name={`Download ${name}`} title={song.message ?? "Download"} aria-description={song.message} small size={13}
          tone={state === "failed" ? "text-red-300" : undefined}
          onClick={(e) => { keepFocus(e); download(entry.id, [title]); }} />}
        {removable && <IconButton icon={Trash2} name={`Remove ${name}`} title="Remove" small size={13} disabled={locked} tone="text-white/60 enabled:hover:text-red-300"
          className={`${ON_ROW} disabled:!opacity-0 group-hover:disabled:!opacity-40`} onClick={(e) => { keepFocus(e); void remove(entry.id, [title]); }} />}
        {path && <StarButton path={path} title={name} className={loved ? "" : ON_ROW}
          onClick={(e) => { if (entry.id === FAVORITES) keepFocus(e); player.toggleStar(path); }} />}
        {current && <Playing className="mx-1.5 text-indigo-300" />}
      </span>
    </li>
  );
}

/** The question before something leaves; the answer replaces the button. */
function Leave({ entry, locked, toHeading, onGone }: { entry: Entry; locked: boolean; toHeading: () => void; onGone: () => void }) {
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const own = !entry.free;
  const several = own && (entry.siblings ?? 0) > 1;
  const stop = () => { setAsking(false); requestAnimationFrame(() => button.current?.focus()); };
  if (!asking) {
    return (
      <button ref={button} disabled={locked} onClick={() => setAsking(true)}
        className={`${PLAIN} ${SMALL} self-center mt-2 enabled:hover:!text-red-300`}>
        {own ? "Remove from Vellum" : "Remove album"}
      </button>
    );
  }
  const what = several ? `${folderName(entry.folder!)}, ${count(entry.siblings!, "album")}` : entry.name;
  return (
    <div role="group" aria-label={`Remove ${what}?`} className="self-center max-w-full mt-1 flex items-center gap-1.5"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); stop(); } }}>
      <span className="min-w-0 truncate text-[11px] text-white/80" title={entry.folder}>Remove {what}?</span>
      <button className={`${SOFT_DANGER} ${SMALL} shrink-0`}
        onClick={() => {
          setAsking(false);
          if (!own) { toHeading(); return void useAlbumStore.getState().remove(entry.id); }
          void useSoundStore.getState().removeFolder(entry.folder!);
          onGone();
        }}>Remove</button>
      <button autoFocus className={`${QUIET} ${SMALL}`} onClick={stop}>Cancel</button>
    </div>
  );
}

/** What the cover of an own album offers once it is pressed. */
function CoverChoice({ album, chosen, onDone }: { album: string; chosen: boolean; onDone: () => void }) {
  const [error, setError] = useState("");
  const run = async (job: () => Promise<unknown>) => {
    setError("");
    try { if ((await job()) !== null) onDone(); } catch (err) { setError(String(err)); }
  };
  const { choose, reset } = useTagStore.getState();
  return (
    <div role="group" aria-label="Cover" className="flex items-center gap-1.5 pb-2" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onDone(); } }}>
      <button autoFocus className={`${QUIET} ${SMALL}`} onClick={() => void run(async () => {
        const file = await open({ filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "webp"] }] });
        return typeof file === "string" ? choose(album, file) : null;
      })}>Choose image</button>
      {chosen && <button className={`${QUIET} ${SMALL}`} onClick={() => void run(() => reset(album))}>Reset</button>}
      {error && <span role="alert" title={error} className="min-w-0 truncate text-[11px] text-red-300">{error}</span>}
    </div>
  );
}

function SongCheck({ songs }: { songs: AlbumSong[] }) {
  const paths = songs.map((s) => s.path!);
  const left = useSoundStore((s) => paths.filter((p) => s.skipped.includes(p)).length);
  return <CheckAll what="songs" checked={paths.length - left} of={paths.length} onChange={(on) => useSoundStore.getState().checkSongs(paths, on)} />;
}

/** `onStay`: from the first press on, the page no longer follows the player to another album. */
function AlbumPage({ entry, lib, onStay, onGone }: { entry: Entry; lib: Library; onStay: () => void; onGone: () => void }) {
  const job = useAlbumStore((s) => (entry.free ? s.jobs[entry.id] : undefined));
  const page = useRef<HTMLDivElement>(null);
  const picture = useAlbumPicture(entry);
  const coverButton = useRef<HTMLButtonElement>(null);
  const [changing, setChanging] = useState(false);
  const { download, cancel } = useAlbumStore.getState();
  const here = playable(entry), rest = absent(entry);
  const locked = job !== undefined && job.state !== "error";
  const downloading = job?.op === "download" && locked;
  const size = megabytes(totalBytes(rest));

  useEffect(() => { page.current?.querySelector("li [aria-current=true]")?.scrollIntoView({ block: "nearest" }); }, [entry.id]);
  const heading = () => page.current?.querySelector<HTMLElement>("[data-heading]");
  /** The pressed button goes away; the keyboard stays on this page. */
  const keepFocus = (e: React.MouseEvent) => {
    const li = e.currentTarget.closest("li"), next = li?.nextElementSibling ?? li?.previousElementSibling;
    if (e.detail === 0) setTimeout(() => { if (document.activeElement === document.body) (((li?.isConnected ? li : next)?.querySelector("button, input") ?? heading()) as HTMLElement | null)?.focus(); }, 50);
  };

  return (
    <div ref={page} className="flex flex-col pb-4" onClick={onStay}>
      {/* Not in the capture phase: rendering there undoes the first press on a checkbox. */}
      <div className="flex items-center gap-2.5 pb-2.5">
        {isOwn(entry) ? (
          <button ref={coverButton} aria-label={`Cover of ${entry.name}`} aria-expanded={changing} title="Change cover" onClick={() => setChanging(!changing)}
            className={`group/cover relative shrink-0 rounded-lg cursor-pointer ${RING}`}>
            <Cover id={entry.id} picture={picture?.url} className="w-11 h-11 rounded-lg" />
            <span aria-hidden="true" style={{ color: "white" }} className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/45 opacity-0 group-hover/cover:opacity-100 group-focus-visible/cover:opacity-100 transition-opacity"><ImagePlus size={16} strokeWidth={1.75} /></span>
          </button>
        ) : <Cover id={entry.id} faded={here.length === 0} className="w-11 h-11 rounded-lg" />}
        <div className="flex-1 min-w-0">
          <h3 data-heading tabIndex={-1} className="truncate text-sm font-semibold leading-snug text-white/90 outline-none" title={entry.folder ?? entry.name}>{entry.name}</h3>
          <p className={`truncate text-[11px] ${entry.gone ? "warn" : "text-white/60"}`}>
            {entry.gone ? "Not found" : here.length > 0 ? `${about(entry)}, ${megabytes(totalBytes(here))}` : `${count(entry.songs.length)}, ${megabytes(totalBytes(entry.songs))}`}
          </p>
        </div>
        {here.length > 0 && <>
          <label className="w-6 h-6 flex items-center justify-center cursor-pointer">
            <Box checked={lib.on(entry)} onChange={() => useSoundStore.getState().toggleAlbum(entry.path!)} aria-label={`Include ${entry.name}`} title="Play" />
          </label>
          <button className={`${SOFT} w-8 h-8 rounded-full shrink-0`} aria-label={`Play only ${entry.name}`} title="Play only this" onClick={() => useSoundStore.getState().playAlbum(entry.path!)}>
            <Play size={13} strokeWidth={2} fill="currentColor" className="translate-x-px" />
          </button>
        </>}
      </div>
      {changing && isOwn(entry) && <CoverChoice album={entry.path!} chosen={picture?.chosen ?? false} onDone={() => { setChanging(false); coverButton.current?.focus(); }} />}
      <KeepFocus className="flex flex-col" next={heading}>
        {downloading ? <button className={`${QUIET} ${SMALL} mb-1.5`} onClick={() => cancel(entry.id)}>Cancel</button>
          : rest.length > 0 && !locked && (
            <button className={`${here.length ? `${QUIET} ${SMALL}` : `${MAIN} text-xs rounded-lg py-2`} mb-1.5`} onClick={() => download(entry.id)}>
              <Download size={12} strokeWidth={2} />{here.length ? `Download the rest, ${size}` : `Download ${size}`}
            </button>
          )}
      </KeepFocus>
      {here.length > 0 && <SongCheck songs={here} />}
      <ul>{entry.songs.map((s) => <Song key={s.path ?? s.title} song={s} entry={entry} locked={locked} keepFocus={keepFocus} />)}</ul>
      {(entry.free ? here.some((s) => s.ours) : entry.folder !== undefined) && <Leave key={entry.id} entry={entry} locked={locked} toHeading={() => heading()?.focus()} onGone={onGone} />}
    </div>
  );
}

export default AlbumPage;

import { open } from "@tauri-apps/plugin-dialog";
import { Download, Plus } from "lucide-react";
import { useAlbumStore } from "../../store/useAlbumStore";
import { useSoundStore } from "../../store/useSoundStore";
import { totalBytes } from "../../utils/albums";
import { Box, CheckAll, HEADING, RING } from "../ui";
import Cover from "./Cover";
import { about, absent, megabytes, playable, type Entry, type Library } from "./library";
import { Playing } from "./parts";
import { useAlbumPicture } from "./pictures";

async function pickFolder(): Promise<void> {
  try {
    const picked = await open({ directory: true });
    if (typeof picked === "string") await useSoundStore.getState().addFolder(picked);
  } catch (err) {
    console.error("Picking a music folder failed:", err);
  }
}

const include = (e: Entry, lib: Library, look?: "cover") => (
  <Box look={look} checked={lib.on(e)} onChange={() => useSoundStore.getState().toggleAlbum(e.path!)} aria-label={`Include ${e.name}`} title="Play" />
);

function Tile({ entry, lib, onOpen }: { entry: Entry; lib: Library; onOpen: () => void }) {
  const job = useAlbumStore((s) => (entry.free ? s.jobs[entry.id] : undefined));
  const here = playable(entry).length > 0;
  const picture = useAlbumPicture(entry)?.url;
  const busy = job?.state === "downloading" || job?.state === "waiting";
  const plays = lib.current === entry;
  const corner = "absolute top-1.5 right-1.5 w-6 h-6 flex items-center justify-center rounded-full";
  return (
    <li className="relative min-w-0">
      <button data-open onClick={onOpen} aria-label={`${entry.name}, ${about(entry)}`} title={entry.folder ?? entry.name} aria-current={plays}
        className="group block w-full text-left cursor-pointer outline-none">
        <Cover id={entry.id} picture={picture} faded={!here} className="w-full aspect-[4/3] rounded-xl group-focus-visible:ring-2 group-focus-visible:ring-indigo-400" />
        {plays && <span className="absolute top-1.5 left-1.5 w-6 h-6 flex items-center justify-center rounded-full bg-black/50" style={{ color: "white" }}><Playing /></span>}
        <span className={`block truncate mt-1.5 px-0.5 text-[11px] font-medium leading-snug ${plays ? "text-indigo-300" : here ? "text-white/90" : "text-white/70"}`}>{entry.name}</span>
        <span className={`block truncate px-0.5 text-[10px] leading-snug ${entry.gone ? "warn" : "text-white/60"}`}>{about(entry)}</span>
      </button>
      {busy ? (
        <span className={`${corner} w-auto min-w-6 px-1.5 bg-black/60 text-[10px] font-medium tabular-nums`} style={{ color: "white" }} aria-hidden="true">
          {job.state === "waiting" ? "…" : `${Math.floor((job.done / (job.total || 1)) * 100)}%`}
        </span>
      ) : here ? (
        <label className={`${corner} cursor-pointer`}>{include(entry, lib, "cover")}</label>
      ) : entry.free && (
        <button className={`${corner} cursor-pointer bg-black/50 hover:bg-black/75 transition-colors ${RING}`} style={{ color: "white" }} title="Download"
          aria-label={`Download ${entry.name}, ${megabytes(totalBytes(absent(entry)))}`}
          // This button goes away.
          onClick={(e) => { e.currentTarget.parentElement!.querySelector<HTMLElement>("[data-open]")!.focus(); useAlbumStore.getState().download(entry.id); }}>
          <Download size={13} strokeWidth={2} />
        </button>
      )}
    </li>
  );
}

function AlbumGrid({ lib, onOpen, onCredits }: { lib: Library; onOpen: (id: string) => void; onCredits: () => void }) {
  const { favorites, genres, own } = lib;
  const some = favorites.songs.length > 0;
  const here = [...genres, favorites, ...own].filter((e) => playable(e).length > 0);
  const link = `flex items-center gap-1 -mr-1.5 px-1.5 h-6 rounded-md text-[11px] font-medium transition-colors cursor-pointer hover:bg-white/10 ${RING}`;
  const group = (name: string, entries: Entry[], extra: React.ReactNode) => (
    <div role="group" aria-label={name}>
      <div className="flex items-center justify-between h-6 mb-2">
        <h3 className={HEADING}>{name}</h3>
        {extra}
      </div>
      {entries.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-x-2.5 gap-y-3">
          {entries.map((e) => <Tile key={e.id} entry={e} lib={lib} onOpen={() => onOpen(e.id)} />)}
        </ul>
      )}
    </div>
  );
  return (
    <div className="flex flex-col gap-4 pt-0.5 pb-4">
      {here.length > 0 && <CheckAll what="albums" checked={here.filter(lib.on).length} of={here.length} className="-mb-2.5" onChange={(on) => useSoundStore.getState().checkAlbums(here.map((e) => e.path!), on)} />}
      <div className="-mb-1 flex items-center gap-2.5">
        <button data-open disabled={!some} aria-label={`Favorites, ${about(favorites)}`} onClick={() => onOpen(favorites.id)}
          className={`flex-1 min-w-0 flex items-center gap-2.5 rounded-xl text-left enabled:cursor-pointer ${RING}`}>
          <Cover id={favorites.id} faded={!some} className="w-10 h-10 rounded-lg" />
          <span className="min-w-0">
            <span className={`block truncate text-[13px] font-medium leading-snug ${some ? "text-white/90" : "text-white/70"}`}>Favorites</span>
            <span className="block truncate text-[11px] text-white/60">{about(favorites)}</span>
          </span>
        </button>
        {some && <label className="w-6 h-6 mr-1.5 flex items-center justify-center cursor-pointer">{include(favorites, lib)}</label>}
      </div>
      {group("Genres", genres, <button className={`${link} text-white/60 hover:text-white/90`} onClick={onCredits}>Credits</button>)}
      {group("Your music", own, <button className={`${link} text-indigo-300`} onClick={() => void pickFolder()}><Plus size={12} strokeWidth={2} />Add folder</button>)}
    </div>
  );
}

export default AlbumGrid;

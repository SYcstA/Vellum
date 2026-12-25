import { open } from "@tauri-apps/plugin-dialog";
import { Download, Plus } from "lucide-react";
import { useAlbumStore } from "../../store/useAlbumStore";
import { useSoundStore } from "../../store/useSoundStore";
import { totalBytes } from "../../utils/albums";
import Cover from "./Cover";
import { about, absent, megabytes, playable, type Entry, type Library } from "./library";
import { Box, RING } from "./parts";
import { useAlbumPicture } from "./pictures";

async function pickFolder(): Promise<void> {
  try {
    const picked = await open({ directory: true });
    if (typeof picked === "string") await useSoundStore.getState().addFolder(picked);
  } catch (err) {
    console.error("Picking a music folder failed:", err);
  }
}

const include = (e: Entry, lib: Library) => (
  <Box checked={lib.on(e)} onChange={() => useSoundStore.getState().toggleAlbum(e.path!)} aria-label={`Include ${e.name}`} title="Play" />
);

function Tile({ entry, lib, onOpen }: { entry: Entry; lib: Library; onOpen: () => void }) {
  const job = useAlbumStore((s) => (entry.free ? s.jobs[entry.id] : undefined));
  const here = playable(entry).length > 0;
  const picture = useAlbumPicture(entry)?.url;
  const busy = job?.state === "downloading" || job?.state === "waiting";
  const plays = lib.current === entry;
  const corner = "absolute top-1.5 right-1.5 w-6 h-6 flex items-center justify-center rounded-md bg-black/45";
  return (
    <li className="relative min-w-0">
      <button data-open onClick={onOpen} aria-label={`${entry.name}, ${about(entry)}`} title={entry.folder ?? entry.name} aria-current={plays}
        className={`group block w-full text-left rounded-xl cursor-pointer ${RING}`}>
        <Cover id={entry.id} picture={picture} icon={24} faded={!here} className="w-full aspect-[4/3] rounded-xl group-hover:brightness-110" />
        <span className={`block truncate mt-1 px-0.5 text-[11px] font-medium leading-tight ${plays ? "text-indigo-300" : here ? "text-white/90" : "text-white/60"}`}>{entry.name}</span>
        <span className={`block truncate px-0.5 pb-0.5 text-[10px] leading-tight ${entry.gone ? "text-amber-300" : "text-white/50"}`}>{about(entry)}</span>
      </button>
      {busy ? (
        <span className={`${corner} w-auto px-1.5 text-[10px] font-mono`} style={{ color: "white" }} aria-hidden="true">
          {job.state === "waiting" ? "…" : `${Math.floor((job.done / (job.total || 1)) * 100)}%`}
        </span>
      ) : here ? (
        <label className={`${corner} cursor-pointer`}>{include(entry, lib)}</label>
      ) : entry.free && (
        <button className={`${corner} cursor-pointer hover:bg-black/65 transition-colors ${RING}`} style={{ color: "white" }} title="Download"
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
  const link = `flex items-center gap-1 -mr-1.5 px-1.5 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer hover:bg-white/10 ${RING}`;
  const group = (name: string, entries: Entry[], extra: React.ReactNode) => (
    <div role="group" aria-label={name}>
      <div className="flex items-center justify-between h-6 mb-1.5">
        <h3 className="text-xs font-semibold text-white/80">{name}</h3>
        {extra}
      </div>
      {entries.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-x-2.5 gap-y-2">
          {entries.map((e) => <Tile key={e.id} entry={e} lib={lib} onOpen={() => onOpen(e.id)} />)}
        </ul>
      )}
    </div>
  );
  return (
    <div className="flex flex-col gap-3 pb-2">
      <div className="flex items-center gap-2.5">
        <button data-open disabled={!some} aria-label={`Favorites, ${about(favorites)}`} onClick={() => onOpen(favorites.id)}
          className={`flex-1 min-w-0 flex items-center gap-2.5 rounded-xl text-left enabled:cursor-pointer ${RING}`}>
          <Cover id={favorites.id} icon={16} faded={!some} className="w-9 h-9 rounded-lg" />
          <span className="min-w-0">
            <span className={`block truncate text-xs font-medium ${some ? "text-white/90" : "text-white/60"}`}>Favorites</span>
            <span className="block truncate text-[10px] text-white/50">{about(favorites)}</span>
          </span>
        </button>
        {some && <label className="w-6 h-6 mr-1.5 flex items-center justify-center cursor-pointer">{include(favorites, lib)}</label>}
      </div>
      {group("Genres", genres, <button className={`${link} text-white/50`} onClick={onCredits}>Credits</button>)}
      {group("Your music", own, <button className={`${link} text-indigo-300`} onClick={() => void pickFolder()}><Plus size={12} strokeWidth={2} />Add folder</button>)}
    </div>
  );
}

export default AlbumGrid;

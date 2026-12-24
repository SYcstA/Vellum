import { Star } from "lucide-react";
import { albumList, useSoundStore } from "../store/useSoundStore";
import { freeTrack } from "../utils/albums";

const RING = "outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";

export function Box(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input type="checkbox" {...props} className={`w-3.5 h-3.5 shrink-0 rounded-sm accent-indigo-500 [color-scheme:dark] in-data-[theme=light]:[color-scheme:light] cursor-pointer disabled:cursor-default ${RING}`} />;
}

/** The songs of the checked albums under their album's name, in the order they play. `close` shuts the list. */
function SongList({ close }: { close: () => void }) {
  const { albums, starred, checked, skipped, trackPath, toggleSong, toggleStar, selectTrack } = useSoundStore();
  const seen = new Set<string>();
  const groups = albumList({ albums, starred })
    .filter((a) => checked.includes(a.path))
    .map((a) => ({ ...a, tracks: a.tracks.filter((t) => !seen.has(t.path) && seen.add(t.path)) }))
    .filter((a) => a.tracks.length > 0);

  const star = (path: string, e: React.MouseEvent<HTMLButtonElement>) => {
    const stars = [...e.currentTarget.closest("[data-songs]")!.querySelectorAll<HTMLElement>("[data-star]")];
    const i = stars.indexOf(e.currentTarget);
    const near = (stars[i + 1] ?? stars[i - 1])?.id;
    const preventScroll = e.detail > 0;
    toggleStar(path);
    // With Favorites checked the row moves to another group or leaves, and focus would be lost.
    requestAnimationFrame(() => (document.getElementById(`star-${path}`) ?? document.getElementById(near ?? "") ?? document.getElementById("sound-album"))?.focus({ preventScroll }));
  };

  return (
    <div data-songs>
      {groups.map((group) => (
        <div key={group.path} role="group" aria-label={group.name}>
          <p className="px-3 pt-1.5 pb-0.5 text-[10px] font-medium text-white/50 truncate" aria-hidden="true">{group.name}</p>
          {group.tracks.map((t) => {
            const album = albums.find((a) => a.tracks.some((x) => x.path === t.path));
            const free = album && freeTrack(album.name, t.name);
            const title = free?.title ?? t.name;
            const on = !skipped.includes(t.path);
            const current = t.path === trackPath;
            const loved = starred.includes(t.path);
            return (
              <div key={t.path} className={`flex items-center gap-2 pl-3 pr-2 [content-visibility:auto] [contain-intrinsic-size:auto_32px] ${current ? "bg-white/10" : "hover:bg-white/5"}`}>
                <Box checked={on} onChange={() => toggleSong(t.path)} aria-label={`Play ${title}`} />
                <button className={`flex-1 min-w-0 min-h-8 py-0.5 text-left rounded cursor-pointer ${RING} focus-visible:ring-inset`} aria-current={current} title={title}
                  onClick={() => { selectTrack(t.path); close(); }}>
                  <span className={`block truncate text-xs ${current ? `text-indigo-300 font-medium ${on ? "" : "opacity-60"}` : on ? "text-white/80" : "text-white/40"}`}>{title}</span>
                  {free && <span className={`block truncate text-[10px] ${on ? "text-white/50" : "text-white/40"}`}>{free.artist}</span>}
                </button>
                <button id={`star-${t.path}`} data-star aria-pressed={loved} aria-label={`Favorite ${title}`} title="Favorite" onClick={(e) => star(t.path, e)}
                  className={`flex items-center justify-center w-6 h-6 shrink-0 rounded hover:bg-white/10 cursor-pointer ${RING} ${loved ? "text-amber-300" : "text-white/50 hover:text-white/80"}`}>
                  <Star size={13} strokeWidth={1.75} fill={loved ? "currentColor" : "none"} />
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export default SongList;

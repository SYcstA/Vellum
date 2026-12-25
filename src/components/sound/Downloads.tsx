import { X } from "lucide-react";
import { useAlbumStore, type Job } from "../../store/useAlbumStore";
import { useAppStore } from "../../store/useAppStore";
import { FREE_ALBUMS } from "../../utils/albums";
import { count } from "./library";
import { IconButton, KeepFocus, QUIET } from "./parts";

const albumNames = (ids: string[]) => (ids.length === 1 ? FREE_ALBUMS.find((a) => a.id === ids[0])!.name : count(ids.length, "album"));

const inError = (jobs: Record<string, Job>) => Object.keys(jobs).filter((id) => jobs[id].state === "error");
/** What went wrong with the songs, in one line. */
export function failure(jobs: Record<string, Job>): string | undefined {
  const ids = inError(jobs);
  return ids.length ? `${albumNames(ids)}: ${jobs[ids[0]].message}` : undefined;
}

/** All downloads together; stands above every view, so it can't scroll away. */
function Downloads() {
  const jobs = useAlbumStore((s) => s.jobs);
  const progress = useAlbumStore((s) => s.progress);
  const isLight = useAppStore((s) => s.widgetThemeColor) === "light";
  const { cancel, retry } = useAlbumStore.getState();
  const active = Object.keys(jobs).filter((id) => ["downloading", "waiting"].includes(jobs[id].state));
  const failed = failure(jobs);
  const done = progress?.total ? Math.floor((progress.done / progress.total) * 100) : 0;

  return (
    <KeepFocus className="shrink-0" next={() => document.querySelector<HTMLElement>("[data-views] [aria-pressed=true]")}>
      {progress ? (
        <div className="px-4 pt-1 pb-2.5">
          <div className="flex items-center gap-2 text-[11px] text-white/70">
            <span className="flex-1 min-w-0 truncate">Downloading {albumNames(active)}</span>
            <span className="shrink-0 font-mono text-[10px]">{done}%</span>
            <IconButton icon={X} name="Cancel download" title="Cancel" size={13} className="!w-6 !h-6 -mr-1.5" onClick={() => cancel()} />
          </div>
          <div role="progressbar" aria-label={`Downloading ${albumNames(active)}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={done}
            className="h-1 rounded-full overflow-hidden" style={{ background: isLight ? "rgb(0 0 0 / 0.12)" : "rgb(255 255 255 / 0.14)" }}>
            <div className={`h-full rounded-full transition-[width] duration-300 ${isLight ? "bg-indigo-600" : "bg-indigo-400"}`} style={{ width: `${done}%` }} />
          </div>
        </div>
      ) : failed && (
        <div className="px-4 py-1.5 flex items-center gap-2">
          <span className="flex-1 min-w-0 truncate text-[11px] text-red-300" title={failed}>{failed}</span>
          <button className={QUIET} onClick={() => retry()}>Retry</button>
          <IconButton icon={X} name="Dismiss" size={13} className="!w-6 !h-6 -mr-1.5" onClick={() => inError(jobs).forEach((id) => cancel(id))} />
        </div>
      )}
    </KeepFocus>
  );
}

export default Downloads;

import Cover from "./Cover";
import Downloads from "./Downloads";
import type { Library } from "./library";
import { Said, Seek, StarButton, Transport, Volume } from "./parts";
import { Content, FocusSwitch, Tabs, type Go, type View } from "./Views";

/** Sound for the side of the screen: the player on top, what it plays from below. */
function Panel({ lib, view, go }: { lib: Library; view: View; go: Go }) {
  const { song, current } = lib;
  return (
    <div className="@container/panel [container-type:size] flex-1 min-h-0 flex flex-col">
      <div className="shrink-0 flex flex-col gap-2 px-4 pt-3 pb-2.5 [@container_(max-height:300px)]:gap-1 [@container_(max-height:300px)]:pt-2 [@container_(max-height:300px)]:pb-1">
        <div className="flex items-center gap-3">
          <Cover id={current?.id} icon={24} className="w-14 h-14 rounded-xl [@container_(max-height:300px)]:hidden" />
          <div className="flex-1 min-w-0">
            <p className="truncate text-sm font-semibold leading-snug text-white/90" title={song?.title}>{song?.title ?? (lib.every.some((e) => e.path && e.songs.length) ? "Nothing playing" : "No music yet")}</p>
            <Said>{current && [current.name, song?.artist].filter(Boolean).join(" · ")}</Said>
          </div>
          {song?.path && <StarButton path={song.path} title="this song" />}
        </div>
        <Seek />
        <div className="flex items-center gap-3">
          <Transport big />
          <Volume className="flex-1" />
        </div>
      </div>
      <Downloads />
      <Tabs view={view} go={go} lib={lib} />
      <Content view={view} go={go} lib={lib} />
      <FocusSwitch />
    </div>
  );
}

export default Panel;

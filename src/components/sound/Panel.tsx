import Cover from "./Cover";
import Downloads from "./Downloads";
import type { Library } from "./library";
import { Said, Seek, ShuffleButton, StarButton, Transport, Volume } from "./parts";
import { usePlayerPicture } from "./pictures";
import { Content, FocusSwitch, Tabs, type Go, type View } from "./Views";

/** Sound for the side of the screen: the player on top, what it plays from below. */
function Panel({ lib, view, go }: { lib: Library; view: View; go: Go }) {
  const { song, current } = lib;
  const picture = usePlayerPicture(lib);
  return (
    <div className="[container-type:size] flex-1 min-h-0 flex flex-col">
      <div className="sound-player shrink-0">
        <div className="[grid-area:head] flex items-center gap-3.5">
          <Cover key={picture ?? current?.id} id={current?.id} picture={picture} className="sound-extra sound-arrives w-[72px] h-[72px] rounded-xl" />
          <div className="flex-1 min-w-0">
            <p className="line-clamp-2 [@container_(max-height:300px)]:line-clamp-1 break-words text-[15px] font-semibold leading-snug text-white/90" title={song?.name}>{song?.name ?? lib.silent}</p>
            <Said>{current?.name}</Said>
          </div>
          <span className="sound-extra">{song?.path && <StarButton path={song.path} title="this song" />}</span>
        </div>
        <div className="[grid-area:seek]"><Seek /></div>
        <div className="[grid-area:mix]"><ShuffleButton /></div>
        <div className="[grid-area:keys]"><Transport big /></div>
        <Volume className="sound-loud [grid-area:volume]" />
      </div>
      <Downloads />
      <Tabs view={view} go={go} lib={lib} />
      <Content view={view} go={go} lib={lib} />
      <FocusSwitch />
    </div>
  );
}

export default Panel;

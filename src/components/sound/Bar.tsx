import { useRef } from "react";
import { CircleAlert, ListMusic } from "lucide-react";
import { useAlbumStore } from "../../store/useAlbumStore";
import { useAppStore } from "../../store/useAppStore";
import { useSoundStore } from "../../store/useSoundStore";
import { BAR } from "../../utils/layout";
import { RING } from "../ui";
import { isFloating, type Mover, WindowButtons } from "../WidgetFrame";
import Cover from "./Cover";
import Downloads, { failure } from "./Downloads";
import type { Library } from "./library";
import { usePlayerPicture } from "./pictures";
import { FormButton, Said, Seek, ShuffleButton, Transport, Volume } from "./parts";
import { Chips, Content, FocusSwitch, type Go, type View } from "./Views";

/** Sound for a corner: one row, and a list that folds out above (`up`) or below it. */
function Bar({ lib, view, go, up, mover }: { lib: Library; view: View; go: Go; up: boolean; mover: Mover }) {
  const open = useSoundStore((s) => s.listOpen);
  const progress = useAlbumStore((s) => s.progress);
  const failed = useAlbumStore((s) => (s.progress ? undefined : failure(s.jobs)));
  const isLight = useAppStore((s) => s.widgetThemeColor) === "light";
  const list = useRef<HTMLButtonElement>(null);
  const setOpen = useSoundStore.getState().setListOpen;
  const { song, current } = lib;
  const picture = usePlayerPicture(lib);
  const floating = isFloating();
  const done = progress && `${progress.total ? Math.floor((progress.done / progress.total) * 100) : 0}%`;

  return (
    <div className="flex-1 min-h-0 flex flex-col"
      onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); list.current?.focus(); } }}>
      <div {...mover} style={{ height: BAR - 2 }}
        className={`drag-header sound-bar ${RING} focus-visible:ring-inset rounded-2xl shrink-0 flex items-stretch gap-2 pl-3 pr-2.5 py-2.5 select-none cursor-move ${up ? "order-last" : ""}`}>
        <div className="sound-bar-grid flex-1 min-w-0">
          <Cover key={picture ?? current?.id} id={current?.id} picture={picture} className="sound-arrives [grid-area:cover] rounded-lg" />
          <div className="[grid-area:top] flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <p className="sound-bar-title truncate text-[13px] font-semibold leading-snug text-white/90" title={song?.name}>{song?.name ?? lib.silent}</p>
              <Said>{current?.name}</Said>
            </div>
            <span className="shrink-0 flex items-center gap-0.5"><Transport /><ShuffleButton /></span>
            <button ref={list} aria-expanded={open} aria-label={done ? `Songs and albums, ${done} downloaded` : failed ? `Songs and albums. ${failed}` : "Songs and albums"} title={failed ?? "Songs and albums"} onClick={() => setOpen(!open)}
              className={`h-7 min-w-7 px-1.5 -ml-1.5 shrink-0 flex items-center justify-center gap-1 rounded-lg transition-colors cursor-pointer hover:bg-white/10 ${RING} ${open ? "bg-white/10 text-white/90" : "text-white/60"}`}>
              <ListMusic size={15} strokeWidth={1.75} />
              {done && <span className={`text-[11px] font-medium tabular-nums ${isLight ? "text-indigo-700" : "text-indigo-300"}`}>{done}</span>}
              {failed && <CircleAlert size={13} strokeWidth={2} className="text-red-300" />}
            </button>
            <span className="-ml-1.5 flex"><FormButton /></span>
          </div>
          <div className="[grid-area:seek] flex items-center gap-3">
            <div className="flex-1 min-w-0"><Seek /></div>
            <Volume className="w-20 shrink-0" />
          </div>
        </div>
        {floating && <div className="shrink-0 flex flex-col-reverse items-center justify-end gap-0.5 -mt-[3px] -mx-[5px]"><WindowButtons name="sound" /></div>}
      </div>
      {open && (
        <div className={`flex-1 min-h-0 flex flex-col border-white/8 ${up ? "border-b" : "border-t"}`}>
          <Chips view={view} go={go} lib={lib} />
          <Downloads />
          <Content view={view} go={go} lib={lib} />
          <FocusSwitch />
        </div>
      )}
    </div>
  );
}

export default Bar;

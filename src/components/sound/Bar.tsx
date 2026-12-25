import { useRef } from "react";
import { ListMusic } from "lucide-react";
import { useAlbumStore } from "../../store/useAlbumStore";
import { useAppStore } from "../../store/useAppStore";
import { useSoundStore } from "../../store/useSoundStore";
import { BAR } from "../../utils/layout";
import { dragWindow, isFloating, WindowButtons } from "../WidgetFrame";
import Cover from "./Cover";
import Downloads from "./Downloads";
import type { Library } from "./library";
import { FormButton, RING, Said, Seek, Transport, Volume } from "./parts";
import { Chips, Content, FocusSwitch, type Go, type View } from "./Views";

/** Sound for a corner: one row, and a list that folds out above (`up`) or below it. */
function Bar({ lib, view, go, up }: { lib: Library; view: View; go: Go; up: boolean }) {
  const open = useSoundStore((s) => s.listOpen);
  const progress = useAlbumStore((s) => s.progress);
  const isLight = useAppStore((s) => s.widgetThemeColor) === "light";
  const list = useRef<HTMLButtonElement>(null);
  const setOpen = useSoundStore.getState().setListOpen;
  const { song, current } = lib;
  const floating = isFloating();
  const done = progress && `${progress.total ? Math.floor((progress.done / progress.total) * 100) : 0}%`;

  return (
    <div className="flex-1 min-h-0 flex flex-col"
      onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); list.current?.focus(); } }}>
      <div onMouseDown={floating ? dragWindow : undefined} style={{ height: BAR - 2 }}
        className={`drag-header shrink-0 flex items-stretch gap-2 pl-3 pr-2.5 py-2.5 select-none cursor-move ${up ? "order-last" : ""}`}>
        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <div className="flex items-center gap-2.5">
            <Cover id={current?.id} icon={18} className="w-10 h-10 rounded-lg" />
            <div className="flex-1 min-w-0">
              <p className="truncate text-xs font-semibold text-white/90" title={song?.title}>{song?.title ?? (lib.every.some((e) => e.path && e.songs.length) ? "Nothing playing" : "No music yet")}</p>
              <Said>{current?.name}</Said>
            </div>
            <Transport shuffleLast />
            <button ref={list} aria-expanded={open} aria-label={done ? `Songs and albums, ${done} downloaded` : "Songs and albums"} title="Songs and albums" onClick={() => setOpen(!open)}
              className={`h-7 min-w-7 px-1.5 -ml-1.5 shrink-0 flex items-center justify-center gap-1 rounded-lg transition-colors cursor-pointer hover:bg-white/10 ${RING} ${open ? "bg-white/10 text-white/90" : "text-white/60"}`}>
              <ListMusic size={15} strokeWidth={1.75} />
              {done && <span className={`text-[10px] font-mono ${isLight ? "text-indigo-700" : "text-indigo-300"}`}>{done}</span>}
            </button>
          </div>
          <div className="flex items-center gap-3">
            <Seek />
            <Volume className="w-20 shrink-0" />
          </div>
        </div>
        <div className="shrink-0 flex flex-col items-center justify-between -my-0.5">
          {floating ? <span className="flex flex-col-reverse items-center gap-1.5"><WindowButtons name="sound" /></span> : null}
          <FormButton />
        </div>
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

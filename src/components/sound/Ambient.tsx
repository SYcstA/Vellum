import { useEffect, useRef, useState } from "react";
import {
  AirVent, AudioLines, Bird, CarFront, ChevronDown, CloudLightning, CloudRain, Coffee, Droplets, Flame, House, Keyboard, MoonStar, Shell, Tent, TrainFront, Waves, Wind, X, type LucideIcon,
} from "lucide-react";
import { useSoundStore } from "../../store/useSoundStore";
import { AMBIENT } from "../../utils/ambientSounds";
import { percent, RING, Slider } from "./parts";

/** Found at a glance; the noises share the last one. */
const ICONS: Record<string, LucideIcon> = {
  "rain": CloudRain, "rain-indoors": House, "rain-car": CarFront, "rain-tent": Tent, "thunder": CloudLightning, "waves": Waves, "seagulls": Shell, "stream": Droplets,
  "wind": Wind, "birds": Bird, "night": MoonStar, "fire": Flame, "cafe": Coffee, "train": TrainFront, "ac": AirVent, "typing": Keyboard,
};

/** Chips that never move, and under them one row for each sound that is on. */
function Ambient() {
  const ambient = useSoundStore((s) => s.ambient);
  const setAmbient = useSoundStore((s) => s.setAmbient);
  const setAmbientLevel = useSoundStore((s) => s.setAmbientLevel);
  const mixer = useRef<HTMLDivElement>(null);
  /* A click adds or removes a row, so things would shift under the mouse. Until
   * it leaves the panel the mixer doesn't shrink (the chips can't slide), and for
   * a moment the mixer takes no clicks (a double click can't hit another row). */
  const [floor, setFloor] = useState(0);
  const [shield, setShield] = useState(false);
  const shieldTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(shieldTimer.current), []);
  const still = (e: React.MouseEvent) => {
    if ((e.nativeEvent as PointerEvent).pointerType !== "mouse") return;
    setFloor(mixer.current?.offsetHeight ?? 0);
    setShield(true);
    clearTimeout(shieldTimer.current);
    shieldTimer.current = setTimeout(() => setShield(false), 500);
  };
  const playing = AMBIENT.filter(({ id }) => ambient[id].on);
  const turnOff = (e: React.MouseEvent<HTMLButtonElement>, id: string) => {
    still(e);
    // Focus moves on before its row is gone: the next row, the one above, or the chip.
    const i = playing.findIndex((s) => s.id === id);
    const near = playing[i + 1] ?? playing[i - 1];
    document.getElementById(near ? `ambient-off-${near.id}` : `ambient-chip-${id}`)?.focus({ preventScroll: e.detail > 0 });
    setAmbient(id, false);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col" onPointerLeave={() => setFloor(0)}>
      <div className="flex-1 min-h-0 overflow-y-auto -mx-1 p-1">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-[5px]">
          {AMBIENT.map(({ id, name }) => {
            const { on } = ambient[id];
            const Icon = ICONS[id] ?? AudioLines;
            return (
              <button key={id} id={`ambient-chip-${id}`} role="switch" aria-checked={on}
                onClick={(e) => {
                  still(e);
                  setAmbient(id, !on);
                  // The growing mixer may cover the chip that has the keyboard.
                  const chip = e.currentTarget;
                  if (e.detail === 0) requestAnimationFrame(() => chip.scrollIntoView({ block: "nearest" }));
                }}
                className={`sound-chip min-w-0 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${RING} ${on ? "text-emerald-300 bg-emerald-500/20 border-emerald-500/30" : "bg-white/5 text-white/70 border-white/8 hover:bg-white/10"}`}>
                <Icon size={15} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
                <span className="truncate max-w-full">{name}</span>
              </button>
            );
          })}
        </div>
      </div>
      {(playing.length > 0 || floor > 0) && (
        <div ref={mixer} role="group" aria-label="Sounds that are on" style={{ minHeight: floor || undefined }}
          className={`shrink-0 max-h-[calc(round(down,55%,28px)+5px)] overflow-y-auto -mx-1 px-1 py-0.5 border-t border-white/8 ${shield ? "pointer-events-none" : ""}`}>
          {playing.map(({ id, name, levels }) => {
            const { volume, level } = ambient[id];
            return (
              <div key={id} className="grid grid-cols-[84px_82px_minmax(0,1fr)_20px] items-center gap-1.5 h-7">
                <span className="truncate text-[11px] font-medium text-white/80">{name}</span>
                {levels.length > 1 ? (
                  <span className={`relative flex items-center rounded-md border border-white/10 bg-white/5 text-indigo-300 hover:bg-white/10 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-400`}>
                    <select aria-label={`${name} level`} value={level} onChange={(e) => setAmbientLevel(id, Number(e.target.value))}
                      className="w-full appearance-none bg-transparent text-[11px] font-medium pl-1.5 pr-4 h-6 truncate outline-none cursor-pointer [&>option]:bg-zinc-900 [&>option]:text-white in-data-[theme=light]:[&>option]:bg-white in-data-[theme=light]:[&>option]:text-gray-900">
                      {levels.map((l, i) => <option key={l.file} value={i}>{l.name}</option>)}
                    </select>
                    <ChevronDown size={10} strokeWidth={2} className="absolute right-1 pointer-events-none" aria-hidden="true" />
                  </span>
                ) : <span />}
                <Slider className="sound-level w-full" min={0.05} max={1} step={0.05} value={volume}
                  aria-label={`${name} volume`} aria-valuetext={percent(volume)} onChange={(e) => setAmbient(id, true, Number(e.target.value))} />
                <button id={`ambient-off-${id}`} aria-label={`Turn off ${name}`} title="Turn off" onClick={(e) => turnOff(e, id)}
                  className={`flex items-center justify-center w-6 h-6 -mx-0.5 rounded text-white/60 hover:text-white/90 hover:bg-white/10 transition-colors cursor-pointer ${RING}`}>
                  <X size={13} strokeWidth={1.75} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default Ambient;

import {
  Building2, CassetteTape, Coffee, Disc3, Feather, Guitar, Headphones, Leaf, Martini, Moon, Piano, Star, Sun, TreePine, type LucideIcon,
} from "lucide-react";
import { FAVORITES } from "../../store/useSoundStore";

/** By album id. Mid tones: white on them reads in every theme, and so do they on black and on white. */
const COVERS: Record<string, [string, LucideIcon]> = {
  [FAVORITES]: ["#a9803a", Star],
  "lounge": ["#8f5a6b", Martini],
  "late-night-lounge": ["#4b5080", Moon],
  "sunny-beats": ["#b0803c", Sun],
  "city-nights": ["#3f6684", Building2],
  "acoustic-morning": ["#8a6a48", Guitar],
  "deep-focus": ["#3b7670", Headphones],
  "quiet-piano": ["#6a7090", Feather],
  "cafe-jazz": ["#7d5646", Coffee],
  "lofi": ["#77598f", CassetteTape],
  "lofi-chill": ["#587a60", Leaf],
  "piano": ["#566273", Piano],
  "christmas": ["#94504d", TreePine],
};
const OTHERS = ["#5d6b8c", "#7a6384", "#4f7680", "#80684f", "#5f7a5c", "#86596a"];

/** `picture`, or without one a calm colour and an icon that always stay the same for an album. `id` may be a path. */
function Cover({ id, className = "", icon = 20, faded = false, picture }: { id?: string; className?: string; icon?: number; faded?: boolean; picture?: string }) {
  const [color, Icon] = COVERS[id ?? ""] ?? [OTHERS[[...(id ?? "")].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % OTHERS.length], Disc3];
  return (
    <span aria-hidden="true" className={`relative overflow-hidden shrink-0 flex items-center justify-center transition-opacity ${faded ? "opacity-45" : ""} ${className}`}
      style={{ background: `linear-gradient(145deg, rgb(255 255 255 / 0.16), transparent 65%), ${color}`, color: "rgb(255 255 255 / 0.92)" }}>
      {picture ? <img src={picture} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover" /> : <Icon size={icon} strokeWidth={1.6} />}
    </span>
  );
}

export default Cover;

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Rnd } from "react-rnd";
import { open } from "@tauri-apps/plugin-dialog";
import { Check, ChevronDown, Download, Pause, Play, Plus, Shuffle, SkipBack, SkipForward, Volume2, X } from "lucide-react";
import FreeAlbums from "./FreeAlbums";
import SongList, { Box } from "./SongList";
import { useAlbumStore } from "../store/useAlbumStore";
import { useAppStore } from "../store/useAppStore";
import { albumList, currentSong, FAVORITES, songList, useSoundStore } from "../store/useSoundStore";
import { freeTrack } from "../utils/albums";
import { AMBIENT } from "../utils/ambientSounds";
import { glassStyle } from "../utils/glass";
import { clampWidgetPosition, useWidgetBoundaryClamp } from "../utils/window";

const RING = "outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";
/** Solid, or the controls underneath show through the list. */
const MENU_BG: Record<string, string> = { dark: "#1e2030", light: "#ffffff", "pure-black": "#0c0c0e" };
/** For an upgrade from v0.3: free of that version's own default places, else over Settings, which is mostly closed. */
const upgradePlace = () => ({ x: window.innerWidth >= 1720 ? 1330 : 100, y: 470, width: 360, height: 300 });
const TABS = ["Music", "Ambient"] as const;
type Tab = (typeof TABS)[number];

/** 0:00, and h:mm:ss only past an hour. */
function clock(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
const percent = (v: number) => `${Math.round(v * 100)}%`;
/** In the smallest widget the message is below the fold. */
const reveal = (el: HTMLElement | null) => { el?.scrollIntoView({ block: "nearest" }); };
const folderName = (path: string) => path.replace(/\\+$/, "").split(/[\\/]/).pop() || path;

async function pickFolder(): Promise<void> {
  try {
    const picked = await open({ directory: true });
    if (typeof picked === "string") await useSoundStore.getState().addFolder(picked);
  } catch (err) {
    console.error("Picking a music folder failed:", err);
  }
}

/** Range input whose filled part follows the thumb. */
function Slider({ value, max, className = "", ...rest }: { value: number; max: number } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "max">) {
  return (
    <input type="range" value={value} max={max} {...rest} style={{ "--at": `${(value / max) * 100}%` } as React.CSSProperties}
      className={`vellum-range h-4 min-w-0 cursor-pointer rounded disabled:opacity-40 disabled:cursor-default ${RING} ${className}`} />
  );
}

const ROW = `w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left hover:bg-white/10 transition-colors cursor-pointer ${RING} focus-visible:ring-inset`;

/** A button that opens a list over the panel. `children` gets the function that closes it. */
function ListButton({ button, children, ...rest }: { button: ReactNode; children: (close: () => void) => ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children">) {
  const theme = useAppStore((s) => s.widgetThemeColor);
  const [isOpen, setIsOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    box.current?.querySelector("[aria-current=true]")?.scrollIntoView({ block: "center" });
    const outside = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setIsOpen(false); };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [isOpen]);

  const close = () => { setIsOpen(false); trigger.current?.focus(); };
  return (
    // Not positioned: the list hangs from the widget itself, so the scrolling panel can't clip it.
    <div ref={box} className="min-w-0"
      onKeyDown={(e) => { if (e.key === "Escape" && isOpen) { e.stopPropagation(); close(); } }}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setIsOpen(false); }}>
      <button ref={trigger} onClick={() => setIsOpen(!isOpen)} aria-expanded={isOpen} {...rest}>{button}</button>
      {isOpen && (
        <div className="absolute left-4 right-4 top-[121px] max-h-[calc(100%-129px)] overflow-y-auto rounded-xl z-20 py-1"
          style={{ ...glassStyle(theme, 1), background: MENU_BG[theme] ?? MENU_BG.dark }}>
          {children(close)}
        </div>
      )}
    </div>
  );
}

function AlbumPicker({ onFree }: { onFree: () => void }) {
  const { folders, albums, starred, missing, checked, toggleAlbum, removeFolder } = useSoundStore();
  const list = albumList({ albums, starred });
  // Favorites keeps its check while it has no songs (a missing folder), but doesn't count then.
  const on = list.filter((a) => checked.includes(a.path) && (a.path !== FAVORITES || a.tracks.length > 0));
  const current = on.length > 2 ? `${on.length} albums` : on.map((a) => a.name).join(" & ") || "No album";
  return (
    <ListButton id="sound-album" aria-label={`Album: ${current}`} title={current}
      className={`w-full flex items-center gap-2 bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white/80 hover:border-white/20 transition-colors cursor-pointer ${RING}`}
      button={<>
        <span className="flex-1 text-left truncate">{current}</span>
        {missing.length > 0 && <span className="text-[10px] text-amber-300 shrink-0">Folder not found</span>}
        <ChevronDown size={13} strokeWidth={2} className="text-white/50 shrink-0" />
      </>}>
      {(close) => <>
        {list.map((a) => {
          const none = a.path === FAVORITES && a.tracks.length === 0;
          return (
            <label key={a.path} title={a.path === FAVORITES ? undefined : a.path} className={`${ROW} ${none ? "text-white/40 !cursor-default" : "text-white/80"}`}>
              <Box checked={on.includes(a)} disabled={none} onChange={() => toggleAlbum(a.path)} aria-label={`${a.name}, ${a.tracks.length} ${a.tracks.length === 1 ? "song" : "songs"}`} />
              <span className="flex-1 truncate">{a.name}</span>
              <span className="text-[10px] text-white/50 shrink-0">{a.tracks.length}</span>
            </label>
          );
        })}
        <p className="px-3 pt-1.5 pb-0.5 mt-1 border-t border-white/10 text-[10px] font-medium text-white/50">Folders</p>
        {folders.map((folder) => (
          <div key={folder} className="flex items-center gap-2 px-3 py-1">
            <span className="flex-1 min-w-0 truncate text-xs text-white/60" title={folder}>{folderName(folder)}</span>
            {missing.includes(folder) && <span className="text-[10px] text-amber-300 shrink-0">Folder not found</span>}
            <button onClick={() => { void removeFolder(folder); close(); }} aria-label={`Remove folder ${folderName(folder)}`} title="Remove folder"
              className={`shrink-0 p-0.5 rounded text-white/50 hover:text-red-300 hover:bg-white/10 cursor-pointer ${RING}`}>
              <X size={13} strokeWidth={1.75} />
            </button>
          </div>
        ))}
        {/* Stays in view: in a short widget the list is only a few rows high. */}
        <div className="sticky -bottom-1 -mb-1 pb-1 mt-1 flex justify-between border-t border-white/10" style={{ background: "inherit" }}>
          <button className={`${ROW} !w-auto whitespace-nowrap text-indigo-300`} onClick={() => { close(); void pickFolder(); }}>
            <Plus size={13} strokeWidth={2} />Add folder
          </button>
          <button className={`${ROW} !w-auto whitespace-nowrap text-indigo-300`} onClick={() => { close(); onFree(); }}>
            <Download size={13} strokeWidth={2} />Get free albums
          </button>
        </div>
      </>}
    </ListButton>
  );
}

function MusicPanel() {
  const { folders, albums, starred, checked, trackPath, playing, musicOpen, shuffle, volume, position, length, error, play, pause, next, prev, seek, setVolume, setShuffle } = useSoundStore();
  const isLight = useAppStore((s) => s.widgetThemeColor) === "light";
  /** The thumb's place while the pointer holds it, so playback can't pull it away. */
  const [drag, setDrag] = useState<number | null>(null);
  const holding = useRef(false);
  /** The free albums are shown in place of the player. */
  const [free, setFree] = useState(false);
  const wasFree = useRef(false);
  useEffect(() => {
    if (wasFree.current && !free) (document.getElementById("sound-album") ?? document.getElementById("sound-get-free"))?.focus({ preventScroll: true });
    wasFree.current = free;
  }, [free]);

  const alert = error && <p ref={reveal} role="alert" title={error} className="text-[11px] text-red-300 text-center truncate shrink-0">{error}</p>;
  const primary = `flex items-center justify-center text-white transition-colors rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-default ${RING} ${isLight ? "bg-indigo-600 hover:bg-indigo-700" : "bg-indigo-500/60 hover:bg-indigo-500/80"}`;

  if (free) return <FreeAlbums onBack={() => setFree(false)} />;

  if (folders.length === 0) {
    return (
      <div className="my-auto flex flex-col items-center gap-2.5">
        <p className="text-xs text-white/60">No music yet</p>
        <button className={`${primary} gap-1.5 text-xs font-medium px-3 py-2`} onClick={() => void pickFolder()}>
          <Plus size={13} strokeWidth={2} />Add folder
        </button>
        <button id="sound-get-free" className={`flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded-lg text-white/60 hover:text-white/90 hover:bg-white/10 transition-colors cursor-pointer ${RING}`} onClick={() => setFree(true)}>
          <Download size={12} strokeWidth={2} />Get free albums
        </button>
        {alert}
      </div>
    );
  }

  const tracks = songList({ albums, starred, checked });
  const track = currentSong({ albums, trackPath });
  const album = albums.find((a) => a.tracks.some((t) => t.path === trackPath));
  const title = track && ((album && freeTrack(album.name, track.name)?.title) ?? track.name);
  const at = Math.min(drag ?? position, length);
  const sounding = playing && musicOpen;
  const icon = `flex items-center justify-center w-7 h-7 shrink-0 rounded-lg transition-colors cursor-pointer hover:bg-white/10 disabled:opacity-40 disabled:cursor-default ${RING}`;
  const release = () => {
    holding.current = false;
    if (drag !== null) { seek(drag); setDrag(null); }
  };

  return (
    <div className="flex-1 flex flex-col">
      <AlbumPicker onFree={() => setFree(true)} />
      <div className="my-auto pt-1.5 flex flex-col gap-2">
        <ListButton aria-label={`Track: ${title ?? "none"}`} title={title} disabled={tracks.length === 0}
          className={`mx-auto max-w-full flex items-center gap-1 px-1.5 rounded text-[13px] font-medium text-white/90 enabled:hover:text-white enabled:cursor-pointer ${RING}`}
          button={<><span className="truncate">{title ?? "No track"}</span>{tracks.length > 0 && <ChevronDown size={12} strokeWidth={2} className="text-white/50 shrink-0" />}</>}>
          {(close) => <SongList close={close} />}
        </ListButton>
        <div className="flex items-center gap-2 text-[10px] font-mono text-white/60">
          <span>{clock(at)}</span>
          <Slider className="flex-1" min={0} max={length || 1} step="any" value={at} disabled={length === 0}
            aria-label="Seek" aria-valuetext={`${clock(at)} of ${clock(length)}`}
            onPointerDown={() => { holding.current = true; }}
            onPointerUp={release} onPointerCancel={release}
            onKeyDown={(e) => {
              // step="any" would move an arrow key by a hundredth of the track.
              const by = e.key === "ArrowRight" || e.key === "ArrowUp" ? 5 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -5 : 0;
              if (by) { e.preventDefault(); seek(Math.max(0, Math.min(length, position + by))); }
            }}
            onChange={(e) => { const v = Number(e.target.value); if (holding.current) setDrag(v); else seek(v); }} />
          <span>{clock(length)}</span>
        </div>
        <div className="flex items-center gap-1">
          <button className={`${icon} ${shuffle ? "text-emerald-300 bg-emerald-500/20" : "text-white/60"}`} aria-pressed={shuffle} aria-label="Shuffle" title="Shuffle" onClick={() => setShuffle(!shuffle)}>
            <Shuffle size={14} strokeWidth={1.75} />
          </button>
          <button className={`${icon} text-white/80`} disabled={!track} aria-label="Previous track" title="Previous" onClick={prev}>
            <SkipBack size={15} strokeWidth={1.75} />
          </button>
          <button className={`${primary} w-9 h-8 shrink-0`} aria-label={sounding ? "Pause" : "Play"} title={sounding ? "Pause" : "Play"} onClick={sounding ? pause : play}>
            {sounding ? <Pause size={15} strokeWidth={2} /> : <Play size={15} strokeWidth={2} />}
          </button>
          <button className={`${icon} text-white/80`} disabled={!track} aria-label="Next track" title="Next" onClick={next}>
            <SkipForward size={15} strokeWidth={1.75} />
          </button>
          <Volume2 size={14} strokeWidth={1.75} className="ml-2 shrink-0 text-white/50" aria-hidden="true" />
          <Slider className="flex-1" min={0} max={1} step={0.05} value={volume}
            aria-label="Music volume" aria-valuetext={percent(volume)} onChange={(e) => setVolume(Number(e.target.value))} />
        </div>
        {playing && !musicOpen && <p className="text-[11px] text-amber-300 text-center">Waiting for focus</p>}
        {alert}
      </div>
    </div>
  );
}

/** Chips that never move, and under them one row for each sound that is on. */
function AmbientPanel() {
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
        <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-1">
          {AMBIENT.map(({ id, name }) => {
            const { on } = ambient[id];
            return (
              <button key={id} id={`ambient-chip-${id}`} role="switch" aria-checked={on}
                onClick={(e) => {
                  still(e);
                  setAmbient(id, !on);
                  // The growing mixer may cover the chip that has the keyboard.
                  const chip = e.currentTarget;
                  if (e.detail === 0) requestAnimationFrame(() => chip.scrollIntoView({ block: "nearest" }));
                }}
                className={`truncate text-[11px] font-medium px-1 py-1 rounded-lg border transition-colors cursor-pointer ${RING} ${on ? "text-emerald-300 bg-emerald-500/20 border-emerald-500/30" : "bg-white/5 text-white/60 border-white/10 hover:bg-white/10"}`}>
                {name}
              </button>
            );
          })}
        </div>
      </div>
      {(playing.length > 0 || floor > 0) && (
        <div ref={mixer} role="group" aria-label="Sounds that are on" style={{ minHeight: floor || undefined }}
          className={`shrink-0 max-h-[calc(round(down,55%,28px)+5px)] overflow-y-auto -mx-1 px-1 py-0.5 border-t border-white/10 ${shield ? "pointer-events-none" : ""}`}>
          {playing.map(({ id, name, levels }) => {
            const { volume, level } = ambient[id];
            return (
              <div key={id} className="grid grid-cols-[84px_82px_minmax(0,1fr)_20px] items-center gap-1.5 h-7">
                <span className="truncate text-[11px] font-medium text-white/80">{name}</span>
                {levels.length > 1 ? (
                  <span className={`relative flex items-center rounded-md border border-white/10 bg-white/5 text-indigo-300 hover:bg-white/10 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-400`}>
                    <select aria-label={`${name} level`} value={level} onChange={(e) => setAmbientLevel(id, Number(e.target.value))}
                      className="w-full appearance-none bg-transparent text-[10px] font-medium pl-1.5 pr-4 py-0.5 truncate outline-none cursor-pointer [&>option]:bg-zinc-900 [&>option]:text-white in-data-[theme=light]:[&>option]:bg-white in-data-[theme=light]:[&>option]:text-gray-900">
                      {levels.map((l, i) => <option key={l.file} value={i}>{l.name}</option>)}
                    </select>
                    <ChevronDown size={10} strokeWidth={2} className="absolute right-1 pointer-events-none" aria-hidden="true" />
                  </span>
                ) : <span />}
                <Slider className="w-full" min={0.05} max={1} step={0.05} value={volume}
                  aria-label={`${name} volume`} aria-valuetext={percent(volume)} onChange={(e) => setAmbient(id, true, Number(e.target.value))} />
                <button id={`ambient-off-${id}`} aria-label={`Turn off ${name}`} title="Turn off" onClick={(e) => turnOff(e, id)}
                  className={`flex items-center justify-center w-5 h-5 rounded text-white/50 hover:text-white/90 hover:bg-white/10 transition-colors cursor-pointer ${RING}`}>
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

function SoundWidget() {
  const widgetPos = useAppStore((s) => s.widgetPositions.sound) ?? upgradePlace();
  const setWidgetPos = useAppStore((s) => s.setWidgetPosition);
  const widgetThemeColor = useAppStore((s) => s.widgetThemeColor);
  const widgetOpacity = useAppStore((s) => s.widgetOpacity);
  const onlyFocus = useSoundStore((s) => s.onlyFocus);
  const setOnlyFocus = useSoundStore((s) => s.setOnlyFocus);
  const [tab, setTab] = useState<Tab>("Music");
  const note = useAlbumStore((s) => s.note);
  useWidgetBoundaryClamp("sound", widgetPos, setWidgetPos);
  // A drive that was missing at start may be back.
  useEffect(() => { if (useSoundStore.getState().missing.length > 0) void useSoundStore.getState().refresh(); }, []);

  const isLight = widgetThemeColor === "light";
  const save = (x: number, y: number, width: number, height: number) => {
    const c = clampWidgetPosition(x, y, width, height);
    setWidgetPos("sound", { x: c.x, y: c.y, width, height });
  };
  const arrows = (e: React.KeyboardEvent) => {
    const i = TABS.indexOf(tab);
    const to = e.key === "ArrowRight" ? TABS[(i + 1) % TABS.length]
      : e.key === "ArrowLeft" ? TABS[(i + TABS.length - 1) % TABS.length]
      : e.key === "Home" ? TABS[0]
      : e.key === "End" ? TABS[TABS.length - 1]
      : null;
    if (!to) return;
    e.preventDefault();
    setTab(to);
    document.getElementById(`sound-tab-${to}`)?.focus();
  };

  return (
    <Rnd
      position={{ x: widgetPos.x, y: widgetPos.y }}
      size={{ width: widgetPos.width, height: widgetPos.height }}
      minWidth={280} minHeight={260}
      bounds="window"
      dragHandleClassName="drag-header"
      onDragStop={(_e: any, d: { x: number; y: number }) => save(d.x, d.y, widgetPos.width, widgetPos.height)}
      onResizeStop={(_e: any, _dir: any, ref: any, _delta: any, p: { x: number; y: number }) => save(p.x, p.y, parseInt(ref.style.width, 10), parseInt(ref.style.height, 10))}
    >
      <div className="relative glass-noise w-full h-full rounded-2xl overflow-hidden flex flex-col" style={{ ...glassStyle(widgetThemeColor, widgetOpacity), ...(isLight && { "--range-rest": "rgb(0 0 0 / 0.15)" }) } as React.CSSProperties}>
        <p role="status" className="sr-only">{note}</p>
        <div className="drag-header flex items-center justify-between px-4 py-3 bg-transparent border-b border-white/8 select-none cursor-move">
          <span className={`text-[13px] font-semibold tracking-tight ${isLight ? "text-gray-800" : "text-white/90"}`}>Sound</span>
        </div>

        <div role="tablist" aria-label="Sound" className="flex gap-1 px-4 pt-2" onKeyDown={arrows}>
          {TABS.map((t) => (
            <button key={t} id={`sound-tab-${t}`} role="tab" aria-selected={tab === t} aria-controls={`sound-panel-${t}`} tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)}
              className={`flex-1 text-xs font-medium px-3 py-1 rounded-lg transition-colors cursor-pointer ${RING} ${tab === t ? "bg-white/10 text-white/90" : "text-white/50 hover:text-white/80"}`}>
              {t}
            </button>
          ))}
        </div>

        {TABS.map((t) => (
          <div key={t} id={`sound-panel-${t}`} role="tabpanel" aria-labelledby={`sound-tab-${t}`} hidden={tab !== t}
            className={tab === t ? "flex-1 min-h-0 overflow-y-auto px-4 py-1.5 flex flex-col" : ""}>
            {t === "Music" ? <MusicPanel /> : <AmbientPanel />}
          </div>
        ))}

        <div className="px-4 pb-3 pt-1">
          <button role="switch" aria-checked={onlyFocus} onClick={() => setOnlyFocus(!onlyFocus)}
            className={`w-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors px-3 py-1.5 rounded-lg border cursor-pointer ${RING} ${onlyFocus ? "text-emerald-300 bg-emerald-500/20 border-emerald-500/30" : "bg-white/5 text-white/60 border-white/10"}`}>
            {onlyFocus && <Check size={13} strokeWidth={2.5} />}Only while focusing
          </button>
        </div>
      </div>
    </Rnd>
  );
}

export default SoundWidget;

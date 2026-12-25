import { useEffect, useRef } from "react";
import { ChevronLeft } from "lucide-react";
import Credits from "../Credits";
import { useSoundStore } from "../../store/useSoundStore";
import { HEADING, IconButton, Switch, Tab, Tabs as TabRow } from "../ui";
import AlbumGrid from "./AlbumGrid";
import AlbumPage from "./AlbumPage";
import Ambient from "./Ambient";
import { playable, type Entry, type Library } from "./library";

/** What stands under the player. "songs" without an id follows the song that plays. */
export type View = { at: "songs"; id?: string } | { at: "albums" | "ambient" | "credits" };
export type Go = (view: View) => void;

/** The album to show; undefined where another view shows. */
export const shown = (view: View, lib: Library): Entry | undefined =>
  view.at !== "songs" ? undefined : view.id === undefined ? lib.main : lib.every.find((e) => e.id === view.id);
const inAlbums = (view: View, lib: Library) => view.at === "albums" || view.at === "credits" || (view.at === "songs" && !shown(view, lib));

/** The panel's three views. */
export function Tabs({ view, go, lib }: { view: View; go: Go; lib: Library }) {
  const albums = inAlbums(view, lib);
  return (
    <TabRow data-views="" label="View" className="mx-4 mb-2 [@container_(max-height:300px)]:mb-1" value={albums ? "albums" : view.at} onChange={(at) => go({ at } as View)}
      options={[["songs", "Songs"], ["albums", "All albums"], ["ambient", "Ambient"]]} />
  );
}

/** The bar's shortcuts: Favorites, what is checked, what is open. */
export function Chips({ view, go, lib }: { view: View; go: Go; lib: Library }) {
  const open = shown(view, lib);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { row.current?.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [open?.id]);
  const quick = lib.every.filter((e) => e === lib.favorites || lib.on(e) || e === lib.current || e === open);
  return (
    <div data-views role="group" aria-label="View" className="shrink-0 flex items-center gap-1 px-3 py-2">
      <div ref={row} className="sound-chips flex-1 min-w-0 flex gap-1 overflow-x-auto [scrollbar-width:none]" onWheel={(e) => { e.currentTarget.scrollLeft += e.deltaY; }}>
        {quick.map((e) => <Tab key={e.id} on={e === open} onClick={() => go({ at: "songs", id: e.id })}>{e.name}</Tab>)}
      </div>
      <span className="shrink-0 w-px h-4 bg-white/10" />
      <Tab on={inAlbums(view, lib)} onClick={() => go({ at: "albums" })}>All albums</Tab>
      <Tab on={view.at === "ambient"} onClick={() => go({ at: "ambient" })}>Ambient</Tab>
    </div>
  );
}

export function Content({ view, go, lib }: { view: View; go: Go; lib: Library }) {
  const box = useRef<HTMLDivElement>(null);
  const album = shown(view, lib);
  const place = album?.id ?? (view.at === "songs" ? "albums" : view.at);
  const before = useRef(place);
  useEffect(() => {
    if (before.current === place) return;
    const from = before.current;
    before.current = place;
    // What was pressed is gone; the keyboard goes to the new page, or back to where it came from.
    if (document.activeElement !== document.body) return;
    const back = place === "albums" && [...box.current!.querySelectorAll<HTMLElement>("[data-open]")][lib.every.findIndex((e) => e.id === from)];
    (back || box.current!.querySelector<HTMLElement>("[data-heading], [data-open]:enabled") || box.current!.querySelector<HTMLElement>("button:enabled"))?.focus({ preventScroll: !back });
  }, [place]);

  return (
    // A new element per page, so each one starts at its top.
    <div ref={box} key={place} className={`sound-page flex-1 min-h-0 flex flex-col ${view.at === "ambient" ? "px-4" : "fade-end pl-4 pr-2 overflow-y-auto [scrollbar-gutter:stable]"}`}>
      {view.at === "ambient" ? <Ambient />
        : view.at === "credits" ? <>
          <div className="shrink-0 flex items-center gap-1 py-1">
            <IconButton icon={ChevronLeft} name="Back" small size={16} className="-ml-1" onClick={() => go({ at: "albums" })} />
            <h3 className={HEADING}>Credits</h3>
          </div>
          <div className="flex-1 min-h-32"><Credits /></div>
        </>
        : album ? <AlbumPage entry={album} lib={lib} onStay={() => { if (view.at === "songs" && view.id === undefined) go({ at: "songs", id: album.id }); }} onGone={() => go({ at: "albums" })} />
        : <AlbumGrid lib={lib} onOpen={(id) => go({ at: "songs", id })} onCredits={() => go({ at: "credits" })} />}
      {album && !album.free && playable(album).length === 0 && !album.gone && <p className="text-xs text-white/60">No songs</p>}
    </div>
  );
}

export function FocusSwitch() {
  const on = useSoundStore((s) => s.onlyFocus);
  return (
    <div className="shrink-0 px-4 py-1.5 border-t border-white/8 [@container_(max-height:300px)]:py-0">
      <Switch on={on} onChange={useSoundStore.getState().setOnlyFocus}>Only while focusing</Switch>
    </div>
  );
}

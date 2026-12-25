import { useLayoutEffect, useRef } from "react";
import type { WidgetName } from "../store/shared";
import { useAppStore, zoomedPlaces, type AppState } from "../store/useAppStore";
import { useSoundStore } from "../store/useSoundStore";
import { dashboardRoom, freePlace, MIN, RANK, tidyLayout, type PlaceName, type WidgetName as AnyWidget } from "./layout";
import { inView, isFakeMaximized } from "./window";
import { ROUNDING } from "./zoom";

export type Widget = Exclude<WidgetName, "dock">;
export const FLAGS = {
  todo: "isToDoOpen", calendar: "isCalendarOpen", notes: "isNotesOpen", log: "isLogOpen",
  focus: "isFocusOpen", sound: "isSoundOpen", settings: "isSettingsOpen",
} as const satisfies Record<Widget, keyof AppState>;

export const openWidgets = (s: AppState): Widget[] => (Object.keys(FLAGS) as Widget[]).filter((n) => s[FLAGS[n]]);

/** Under which name the place of a widget is kept: each form of Sound has its own. */
export const placeName = <N extends string>(name: N): N | "soundBar" => (name === "sound" && useSoundStore.getState().form === "bar" ? "soundBar" : name);

/** The window's size, the one it has at 1x, and whether those are the same. If not,
 *  the current Size gets places of its own, so that 1x stays right. */
function rooms(s: AppState) {
  const now = [window.innerWidth, window.innerHeight];
  const at1 = isFakeMaximized() ? now.map((v) => v * s.uiSize)
    : [s.dashboardPlace?.width, s.dashboardPlace?.height].map((v, i) => Math.min(v ?? Infinity, now[i] * Math.max(s.uiSize, 1)));
  return { now, at1, same: at1.every((v, i) => Math.abs(v - now[i]) <= ROUNDING) };
}

/** Tidies the open widgets, the least relevant ones in front. */
export function tidyDashboard(): void {
  const s = useAppStore.getState();
  const names = openWidgets(s).map(placeName);
  const { now, at1, same } = rooms(s);
  useAppStore.setState({
    widgetPositions: { ...s.widgetPositions, ...tidyLayout(at1[0], at1[1], names) },
    zoomed: { ...s.zoomed, dashboard: same ? undefined : { size: s.uiSize, places: { ...zoomedPlaces(s, "dashboard"), ...tidyLayout(now[0], now[1], names) } } },
    stack: RANK.filter((n): n is AnyWidget => n !== "soundBar"),
  });
}

/** Main window: a widget that was just opened or asked for comes to the front, beside the others if there is room. */
export function useDashboardWidgets(dashboard: boolean): void {
  const open = useAppStore((s) => openWidgets(s).join());
  const raised = useAppStore((s) => s.raised);
  const form = useSoundStore((s) => s.form);
  const known = useRef(open), knownForm = useRef(form);

  useLayoutEffect(() => {
    if (!dashboard) return;
    const before = known.current.split(",");
    known.current = open;
    const switched = knownForm.current !== form;
    knownForm.current = form;
    // The bar may have been open in Floating only, and then has no place here yet.
    const now = useAppStore.getState();
    const lost = (n: Widget) => placeName(n) === "soundBar" && !(zoomedPlaces(now, "dashboard")?.soundBar ?? now.widgetPositions.soundBar);
    for (const name of openWidgets(now).filter((n) => !before.includes(n) || (n === "sound" && switched) || lost(n))) {
      const s = useAppStore.getState();
      const zoomed = zoomedPlaces(s, "dashboard"), places = { ...s.widgetPositions, ...zoomed };
      const key = placeName(name);
      const drawn = (n: PlaceName) => places[n] && inView(places[n], ...MIN[n]);
      const others = openWidgets(s).filter((n) => n !== name).map(placeName);
      const tidy = () => tidyLayout(window.innerWidth, window.innerHeight, [...others, key])[key]!;
      const own = drawn(key) ?? (key === "soundBar" ? tidy() : undefined);
      const taken = others.flatMap((n) => drawn(n) ?? []);
      const free = own && (freePlace(own, taken, dashboardRoom(window.innerWidth, window.innerHeight)) ?? (places[key] ? null : own));
      if (free) {
        if (!zoomed && !rooms(s).same) useAppStore.setState({ zoomed: { ...s.zoomed, dashboard: { size: s.uiSize, places: {} } } });
        s.setWidgetPosition(key, free);
      }
      s.toFront(name);
    }
  }, [open, dashboard, form]);

  useLayoutEffect(() => { if (raised) useAppStore.getState().toFront(raised.name); }, [raised]);
}

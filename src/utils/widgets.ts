import { useLayoutEffect, useRef } from "react";
import type { WidgetName } from "../store/shared";
import { useAppStore, zoomedPlaces, type AppState } from "../store/useAppStore";
import { dashboardRoom, freePlace, MIN, RANK, tidyLayout } from "./layout";
import { isFakeMaximized } from "./window";
import { ROUNDING } from "./zoom";

export type Widget = Exclude<WidgetName, "dock">;
export const FLAGS = {
  todo: "isToDoOpen", calendar: "isCalendarOpen", notes: "isNotesOpen", log: "isLogOpen",
  focus: "isFocusOpen", sound: "isSoundOpen", settings: "isSettingsOpen",
} as const satisfies Record<Widget, keyof AppState>;

export const openWidgets = (s: AppState): Widget[] => (Object.keys(FLAGS) as Widget[]).filter((n) => s[FLAGS[n]]);

/** Tidies the open widgets, the least relevant ones in front. A bigger or smaller Size changes
 *  the room for them; then that gets a layout of its own, so that 1x stays right. */
export function tidyDashboard(): void {
  const s = useAppStore.getState();
  const names = openWidgets(s);
  const now = [window.innerWidth, window.innerHeight];
  const at1 = isFakeMaximized() ? now.map((v) => v * s.uiSize)
    : [s.dashboardPlace?.width, s.dashboardPlace?.height].map((v, i) => Math.min(v ?? Infinity, now[i] * Math.max(s.uiSize, 1)));
  const same = at1.every((v, i) => Math.abs(v - now[i]) <= ROUNDING);
  useAppStore.setState({
    widgetPositions: { ...s.widgetPositions, ...tidyLayout(at1[0], at1[1], names) },
    zoomed: { ...s.zoomed, dashboard: same ? undefined : { size: s.uiSize, places: tidyLayout(now[0], now[1], names) } },
    stack: [...RANK],
  });
}

/** Main window: a widget that was just opened or asked for comes to the front, beside the others if there is room. */
export function useDashboardWidgets(dashboard: boolean): void {
  const open = useAppStore((s) => openWidgets(s).join());
  const raised = useAppStore((s) => s.raised);
  const known = useRef(open);

  useLayoutEffect(() => {
    if (!dashboard) return;
    const before = known.current.split(",");
    known.current = open;
    for (const name of openWidgets(useAppStore.getState()).filter((n) => !before.includes(n))) {
      const s = useAppStore.getState();
      const places = { ...s.widgetPositions, ...zoomedPlaces(s, "dashboard") };
      const taken = openWidgets(s).filter((n) => n !== name).flatMap((n) => places[n] ?? []);
      const own = places[name];
      const free = own && freePlace(own, MIN[name], taken, dashboardRoom(window.innerWidth, window.innerHeight));
      if (free) s.setWidgetPosition(name, free);
      s.toFront(name);
    }
  }, [open, dashboard]);

  useLayoutEffect(() => { if (raised) useAppStore.getState().toFront(raised.name); }, [raised]);
}

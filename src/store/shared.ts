import { useStore, type StoreApi, type UseBoundStore } from "zustand";

/* Floating mode: each widget is a window of its own, opened by the main window.
 * The main window alone owns data, timers and audio. A widget window runs the same
 * code, but reaches the main window's objects through window.opener. */

/** Same list as WIDGETS in src-tauri/src/lib.rs, which refuses any other name. */
export const WIDGETS = ["todo", "calendar", "notes", "log", "focus", "sound", "settings", "dock"] as const;
export type WidgetName = (typeof WIDGETS)[number];

/** The widget this window shows, or null in the main window. */
export const floating: WidgetName | null = WIDGETS.find((w) => window.location.search === `?w=${w}`) ?? null;

type Registry = Record<string, unknown>;
type Realm = Window & { __vellum?: Registry };

function mainRegistry(): Registry | undefined {
  try {
    const opener = window.opener as Realm | null;
    return opener && !opener.closed ? opener.__vellum : undefined;
  } catch {
    return undefined; // a page of another origin
  }
}
export const hasMain = (): boolean => mainRegistry() !== undefined;

/** One object for all windows: made in the main window, borrowed everywhere else. */
export function fromMain<T>(name: string, make: () => T): T {
  const main = mainRegistry();
  if (main) {
    // A second one here would write the same storage and play the same sounds.
    if (!(name in main)) throw new Error(`The main window has no "${name}"`);
    return main[name] as T;
  }
  const made = make();
  ((window as Realm).__vellum ??= {})[name] = made;
  return made;
}

/** `fromMain` for a store: the hook that comes back runs on this window's React. */
export function shared<S extends UseBoundStore<StoreApi<any>>>(name: string, make: () => S): S {
  const store = fromMain(name, make);
  if (!hasMain()) return store;
  // Closing a window doesn't unmount its page, so a dead listener has to drop itself.
  const subscribe: S["subscribe"] = (listener) => {
    const off = store.subscribe((state, prev) => { if (window.closed) off(); else listener(state, prev); });
    return off;
  };
  const api = { ...store, subscribe };
  return Object.assign((selector = (s: unknown) => s) => useStore(api, selector), api) as unknown as S;
}

// The notes editor replaces window.open to send links to the browser.
const nativeOpen = window.open;
/** Main window only. The window stays hidden until `show_widget` (see utils/floatWindows.ts). */
export const openWidget = (name: WidgetName, features: string): Window | null =>
  nativeOpen.call(window, `/?w=${name}`, `w-${name}`, features);

import { useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useAppStore } from "../store/useAppStore";
import { downloadUpdate, installUpdate, useUpdateStore } from "../store/useUpdateStore";
import { useLocalToday } from "../utils/date";
import { RELEASE_PAGE } from "../utils/update";
import { useSheet } from "./Overlay";
import { MAIN, PLAIN, QUIET, SMALL } from "./ui";

const NOTE = "text-[11px] leading-snug text-white/60";
const LATER = [["Tomorrow", 1], ["In 3 days", 3], ["In a week", 7]] as const;

/** The new version and what can be done about it. In the Dashboard's card (`away` from Settings) and in Settings. */
export function UpdateOffer({ away = false }: { away?: boolean }) {
  const { found, done, ready, failed } = useUpdateStore();
  const told = useAppStore((s) => s.tellUpdates);
  const { remindUpdate, setTellUpdates } = useAppStore.getState();
  const box = useRef<HTMLDivElement>(null);
  if (!found) return null;
  const close = () => useUpdateStore.setState({ ready: false, failed: "" });
  /** The pressed button goes away; the keyboard stays here. */
  const stay = (run: () => unknown) => () => { box.current?.focus(); void run(); };
  const later = (days: number) => { close(); remindUpdate(days); };
  const percent = Math.floor((done ?? 0) * 100);
  return (
    <div ref={box} tabIndex={-1} data-update className="space-y-2 outline-none">
      <div>
        <p role="status" className="text-xs font-medium text-white/90">{done !== null ? `Downloading version ${found.version}…` : ready ? `Version ${found.version} is ready.` : `Version ${found.version} is available.`}</p>
        <p className={`${NOTE} mt-0.5`}>{done !== null ? "You can go on meanwhile." : ready ? "Vellum closes for a moment. Finish what you are typing first." : "Your tasks, notes and settings stay as they are."}</p>
      </div>
      {failed && <p role="alert" className="text-[11px] leading-snug text-red-300 break-words">{`Could not update: ${failed}`}</p>}
      {done !== null ? (
        <div className="flex items-center gap-2.5">
          <div role="progressbar" aria-label="Download" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="flex-1 h-1 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full rounded-full bg-indigo-400" style={{ width: `${percent}%` }} />
          </div>
          <span aria-hidden="true" className={`${NOTE} tabular-nums`}>{percent}%</span>
          <button onClick={stay(() => invoke("cancel_update"))} className={`${QUIET} ${SMALL}`}>Cancel</button>
        </div>
      ) : ready ? (
        <div className="flex gap-1.5">
          <button onClick={stay(installUpdate)} className={`${MAIN} ${SMALL}`}>Restart now</button>
          <button onClick={() => later(1)} className={`${PLAIN} ${SMALL}`}>Later</button>
        </div>
      ) : <>
        <div className="flex flex-wrap gap-1.5">
          {found.sha256 && <button onClick={stay(downloadUpdate)} className={`${MAIN} ${SMALL}`}>{failed ? "Try again" : "Update now"}</button>}
          {(failed || !found.sha256) && <button onClick={() => { openUrl(RELEASE_PAGE).catch((err) => console.error("openUrl failed:", err)); }} className={`${QUIET} ${SMALL}`}>Open download page</button>}
          {told ? <button onClick={() => { close(); setTellUpdates(false); }} className={`${PLAIN} ${SMALL} !px-2 ml-auto`}>Don't remind me</button>
            : failed && <button onClick={close} className={`${PLAIN} ${SMALL} !px-2 ml-auto`}>Close</button>}
        </div>
        {told && <div className="pt-1.5 border-t border-white/8">
          <div role="group" aria-label="Remind me" className="flex flex-wrap items-center gap-x-0.5">
            <span aria-hidden="true" className={`${NOTE} mr-1`}>Remind me</span>
            {LATER.map(([name, days]) => <button key={name} onClick={() => later(days)} className={`${PLAIN} ${SMALL} !px-2`}>{name}</button>)}
          </div>
          {away && <p className={`${NOTE} mt-0.5`}>You can change this in Settings → General.</p>}
        </div>}
      </>}
    </div>
  );
}

/** Over the Dashboard, until one of its buttons is pressed. */
export default function UpdateCard() {
  const sheet = useSheet();
  const today = useLocalToday();
  const due = useAppStore((s) => s.tellUpdates && today >= s.updatesQuietUntil);
  const shown = useUpdateStore((s) => s.found !== null && (due || s.done !== null || s.ready || s.failed !== ""));
  if (!shown) return null;
  return (
    <section aria-label="New version" style={sheet} className="glass-noise fixed top-4 left-1/2 -translate-x-1/2 z-[998] w-[340px] max-w-[calc(100vw-2rem)] rounded-xl p-3">
      <UpdateOffer away />
    </section>
  );
}

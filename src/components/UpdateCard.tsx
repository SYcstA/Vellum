import { openUrl } from "@tauri-apps/plugin-opener";
import { useAppStore } from "../store/useAppStore";
import { updateNow, useUpdateStore } from "../store/useUpdateStore";
import { useLocalToday } from "../utils/date";
import { RELEASE_PAGE } from "../utils/update";
import { useSheet } from "./Overlay";
import { MAIN, PLAIN, QUIET, SMALL } from "./ui";

const NOTE = "text-[11px] leading-snug text-white/60";
const LATER = [["Tomorrow", 1], ["In 3 days", 3], ["In a week", 7]] as const;

/** The new version and what can be done about it. In the Dashboard's card (`away` from Settings) and in Settings. */
export function UpdateOffer({ away = false }: { away?: boolean }) {
  const { found, done, failed } = useUpdateStore();
  const told = useAppStore((s) => s.tellUpdates);
  const { remindUpdate, setTellUpdates } = useAppStore.getState();
  if (!found) return null;
  if (done !== null) return (
    <div data-update>
      <p role="status" className="text-xs tabular-nums text-white/90">{`Downloading version ${found.version}… ${Math.floor(done * 100)}%`}</p>
      <p className={`${NOTE} mt-1`}>Vellum then closes, updates and opens again.</p>
    </div>
  );
  return (
    <div data-update className="space-y-2">
      <div>
        <p role="status" className="text-xs font-medium text-white/90">{`Version ${found.version} is available.`}</p>
        <p className={`${NOTE} mt-0.5`}>Your tasks, notes and settings stay as they are.</p>
      </div>
      {failed && <p role="alert" className="text-[11px] leading-snug text-red-300 break-words">{`Could not update: ${failed}`}</p>}
      <div className="flex flex-wrap gap-1.5">
        {found.sha256 && <button onClick={() => void updateNow()} className={`${MAIN} ${SMALL}`}>{failed ? "Try again" : "Update now"}</button>}
        {(failed || !found.sha256) && <button onClick={() => { openUrl(RELEASE_PAGE).catch((err) => console.error("openUrl failed:", err)); }} className={`${QUIET} ${SMALL}`}>Open download page</button>}
        {told && <button onClick={() => setTellUpdates(false)} className={`${PLAIN} ${SMALL} !px-2 ml-auto`}>Don't remind me</button>}
      </div>
      {told && <div className="pt-1.5 border-t border-white/8">
        <div role="group" aria-label="Remind me" className="flex flex-wrap items-center gap-x-0.5">
          <span aria-hidden="true" className={`${NOTE} mr-1`}>Remind me</span>
          {LATER.map(([name, days]) => <button key={name} onClick={() => remindUpdate(days)} className={`${PLAIN} ${SMALL} !px-2`}>{name}</button>)}
        </div>
        {away && <p className={`${NOTE} mt-0.5`}>You can change this in Settings → General.</p>}
      </div>}
    </div>
  );
}

/** Over the Dashboard, until one of its buttons is pressed. */
export default function UpdateCard() {
  const sheet = useSheet();
  const today = useLocalToday();
  const due = useAppStore((s) => s.tellUpdates && today >= s.updatesQuietUntil);
  const shown = useUpdateStore((s) => s.found !== null && (due || s.done !== null));
  if (!shown) return null;
  return (
    <section aria-label="New version" style={sheet} className="glass-noise fixed top-4 left-1/2 -translate-x-1/2 z-[998] w-[340px] max-w-[calc(100vw-2rem)] rounded-xl p-3">
      <UpdateOffer away />
    </section>
  );
}

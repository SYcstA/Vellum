import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { dayName, fullDay, useLocalToday } from "../utils/date";
import { EMPTY, IconButton, QUIET, RING, SMALL, Tabs } from "./ui";
import WidgetFrame, { isFloating } from "./WidgetFrame";

/** Only what is done or gone for good has a colour; the rest reads as one quiet column. */
const TONE: Record<string, string> = {
  TASK_COMPLETED: "text-emerald-300",
  FOCUS_COMPLETED: "text-emerald-300",
  TASK_DELETED: "text-red-300",
  NOTE_DELETED: "text-red-300",
  CATEGORY_DELETED: "text-red-300",
};

/** "NOTE_EDITED" as "Note edited". */
const nameOf = (actionType: string) => actionType.charAt(0) + actionType.slice(1).toLowerCase().replace(/_/g, " ");

/** Lines at first, and for every "Show older". */
const PAGE = 300;

function LogWidget() {
  const logs = useAppStore((s) => s.logs);
  const older = useAppStore((s) => s.olderLogs);
  const loaded = useAppStore((s) => s.loaded);
  const today = useLocalToday();
  const toggleLog = useAppStore((s) => s.toggleLog);
  const refreshLogs = useAppStore((s) => s.refreshLogs);

  // What is logged from here on, the store shows by itself.
  const [lines, setLines] = useState(PAGE);
  const [read, setRead] = useState<"no" | "yes" | "failed">("no");
  useEffect(() => {
    if (loaded) refreshLogs(lines).then(() => setRead("yes"), (err) => { console.error("Reading the log failed:", err); setRead("failed"); });
  }, [refreshLogs, loaded, lines]);

  const [advanced, setAdvanced] = useState(false);

  // One heading per day, so the rows only need the time.
  const days = useMemo(() => {
    const out: { day: string; entries: typeof logs; key: string }[] = [];
    for (const entry of logs) {
      const day = entry.timestamp.split(" ")[0];
      if (out[out.length - 1]?.day !== day) out.push({ day, entries: [], key: "" });
      out[out.length - 1].entries.push(entry);
    }
    // The same when new lines come on top, as the rows below must stay. A day can be there twice, if the clock was set back.
    for (const [i, d] of out.entries()) d.key = `${d.day} ${out.slice(i).filter((later) => later.day === d.day).length}`;
    return out;
  }, [logs]);

  return (
    <WidgetFrame name="log" title="Activity Log" minWidth={300} minHeight={200} fallback={{ x: 500, y: 470, width: 380, height: 300 }}
      headerExtra={<>
        <Tabs label="Detail" className="!auto-cols-auto [&>button]:!px-1.5" value={advanced ? "advanced" : "simple"} onChange={(m) => setAdvanced(m === "advanced")} options={[["simple", "Simple"], ["advanced", "Advanced"]]} />
        {/* A floating window already has its own Close button. */}
        {!isFloating() && <IconButton icon={X} name="Close" small onClick={toggleLog} />}
      </>}>
        <div className={`flex-1 overflow-y-auto pl-4 pr-2 py-3 pb-4 space-y-3 [scrollbar-gutter:stable] fade-end ${RING} focus-visible:ring-inset`}>
          {logs.length === 0 && read !== "no" && <p className={EMPTY}>{read === "yes" ? "No activity yet." : "The log could not be read."}</p>}
          {days.map(({ day, entries, key }) => (
            <section key={key}>
              <h3 title={fullDay(day)} className="text-[11px] font-medium tabular-nums text-white/60">{dayName(day, today)}</h3>
              <ul>
                {entries.map((entry) => {
                  // Detail is "·"-separated: first segment = summary (Simple), the rest
                  // are the delta (Advanced only).
                  const [summary, ...extra] = entry.detail.split(" · ");
                  return (
                    <li key={entry.id} className="py-1.5">
                      <div className="flex items-baseline gap-3">
                        <p className="flex-1 min-w-0 break-words text-xs text-white/90">{summary}</p>
                        <time title={entry.timestamp} className="shrink-0 text-[11px] tabular-nums text-white/60">{entry.timestamp.slice(day.length + 1)}</time>
                      </div>
                      <p className={`text-[11px] ${TONE[entry.actionType] ?? "text-white/60"}`}>{nameOf(entry.actionType)}</p>
                      {advanced && extra.length > 0 && (
                        <ul className="mt-0.5 text-[11px] tabular-nums break-words text-white/80">
                          {extra.map((e, i) => <li key={i}>{e}</li>)}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {older && <button onClick={() => setLines(lines + PAGE)} className={`${QUIET} ${SMALL}`}>Show older</button>}
        </div>
    </WidgetFrame>
  );
}

export default LogWidget;
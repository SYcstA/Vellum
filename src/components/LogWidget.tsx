import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import WidgetFrame, { isFloating } from "./WidgetFrame";

function LogWidget() {
  const logs = useAppStore((s) => s.logs);
  const toggleLog = useAppStore((s) => s.toggleLog);
  const refreshLogs = useAppStore((s) => s.refreshLogs);
  const widgetThemeColor = useAppStore((s) => s.widgetThemeColor);

  // Logged mutations always change one of these slices; refetch so the log stays live.
  const tasks = useAppStore((s) => s.tasks);
  const notes = useAppStore((s) => s.notes);
  const noteTaskLinks = useAppStore((s) => s.noteTaskLinks);
  const tags = useAppStore((s) => s.tags);

  useEffect(() => {
    refreshLogs();
  }, [refreshLogs, tasks, notes, noteTaskLinks, tags]);

  const isLight = widgetThemeColor === "light";
  const textSecondary = isLight ? "text-gray-500" : "text-white/50";
  const textTertiary = isLight ? "text-gray-600" : "text-white/30";
  const hoverBg = isLight ? "hover:bg-black/5" : "hover:bg-white/10";

  const [advanced, setAdvanced] = useState(false);

  const actionColor: Record<string, string> = {
    TASK_CREATED: isLight ? "text-emerald-600" : "text-emerald-300",
    TASK_COMPLETED: isLight ? "text-sky-600" : "text-sky-300",
    TASK_REOPENED: isLight ? "text-amber-600" : "text-amber-300",
    TASK_EDITED: isLight ? "text-indigo-600" : "text-indigo-300",
    TASK_DELETED: isLight ? "text-red-600" : "text-red-300",
    NOTE_CREATED: isLight ? "text-emerald-600" : "text-emerald-300",
    NOTE_EDITED: isLight ? "text-indigo-600" : "text-indigo-300",
    NOTE_DELETED: isLight ? "text-red-600" : "text-red-300",
    NOTE_LINKED: isLight ? "text-sky-600" : "text-sky-300",
    CATEGORY_CREATED: isLight ? "text-emerald-600" : "text-emerald-300",
    CATEGORY_RENAMED: isLight ? "text-amber-600" : "text-amber-300",
    CATEGORY_DELETED: isLight ? "text-red-600" : "text-red-300",
    FOCUS_COMPLETED: isLight ? "text-indigo-600" : "text-indigo-300",
    FOCUS_STOPPED: isLight ? "text-amber-600" : "text-amber-300",
    SYSTEM: textTertiary,
  };

  return (
    <WidgetFrame name="log" title="Activity Log" minWidth={300} minHeight={200} fallback={{ x: 500, y: 470, width: 380, height: 300 }}
      headerExtra={<div className="flex items-center gap-2.5">
        <div className="flex gap-0.5 rounded-lg p-0.5 bg-white/5">
          {(["simple", "advanced"] as const).map((m) => {
            const active = (m === "advanced") === advanced;
            return (
              <button key={m} onClick={() => setAdvanced(m === "advanced")}
                className={`text-[10px] font-medium px-2 py-0.5 rounded-md transition-colors ${active ? "bg-indigo-500/30 text-indigo-200" : `${textSecondary} hover:text-white/80`}`}>
                {m === "simple" ? "Simple" : "Advanced"}
              </button>
            );
          })}
        </div>
        {/* A floating window already has its own Close button. */}
        {!isFloating() && (
          <button aria-label="Close" title="Close" onClick={toggleLog} className="flex items-center rounded text-white/50 hover:text-white/80 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
            <X size={14} strokeWidth={2} />
          </button>
        )}
      </div>}>
        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {logs.length === 0 && (
            <p className={`text-sm text-center pt-4 ${textTertiary}`}>No activity yet.</p>
          )}
          {logs.map((entry) => {
            // Detail is "·"-separated: first segment = summary (Simple), the rest
            // are the delta (Advanced only).
            const segments = entry.detail.split(" · ");
            const summary = segments[0];
            const extra = segments.slice(1);
            return (
              <div key={entry.id} className={`p-2 rounded-lg bg-white/5 ${hoverBg} transition-colors`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[10px] font-semibold uppercase tracking-wider ${actionColor[entry.actionType] || textSecondary}`}>
                    {entry.actionType.replace(/_/g, " ")}
                  </span>
                  <span className={`text-[10px] font-mono ${textTertiary} shrink-0`}>{entry.timestamp}</span>
                </div>
                <p className={`text-xs ${isLight ? "text-gray-600" : "text-white/70"} mt-0.5`}>{summary}</p>
                {advanced && extra.length > 0 && (
                  <ul className={`mt-1 space-y-0.5 border-l-2 ${isLight ? "border-indigo-200" : "border-indigo-400/30"} pl-2`}>
                    {extra.map((e, i) => (
                      <li key={i} className={`text-[11px] font-mono ${isLight ? "text-gray-500" : "text-white/50"}`}>{e}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
    </WidgetFrame>
  );
}

export default LogWidget;
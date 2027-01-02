import { useState, useEffect, useLayoutEffect, useRef, useMemo } from "react";
import { flushSync } from "react-dom";
import { useAppStore } from "../store/useAppStore";
import { dayName, fullDay, useLocalToday } from "../utils/date";
import { lateCompletionDates, lateItemLabel, taskTiming } from "../utils/taskTiming";
import { ChevronLeft, ChevronRight, Check, X, Clock, type LucideIcon } from "lucide-react";
import { stepDay } from "../utils/popup";
import { useSheet } from "./Overlay";
import { IconButton, QUIET, RING, Select, SMALL } from "./ui";
import WidgetFrame from "./WidgetFrame";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/* The marks of a day, the same in the legend. */
const Done = ({ late }: { late?: boolean }) => (
  <span className="relative inline-flex">
    <Check size={12} strokeWidth={2.5} className="text-emerald-300" />
    {late && <span className="absolute -top-px -right-1 w-[5px] h-[5px] rounded-full bg-current text-amber-300" />}
  </span>
);
const DUE = "w-1.5 h-1.5 rounded-full bg-current text-amber-300";
const OVERDUE = "w-1.5 h-1.5 rounded-[1px] rotate-45 bg-current text-red-400 in-data-[theme=light]:text-red-700";

type Row = { id: string; text: string };

function PopupGroup({ name, icon: Icon, tone, items }: { name: string; icon: LucideIcon; tone: string; items: Row[] }) {
  const openTask = useAppStore((s) => s.openTask);
  if (items.length === 0) return null;
  return (
    <div>
      <h3 className={`flex items-center gap-1.5 text-[11px] font-medium ${tone}`}><Icon size={12} strokeWidth={2.5} /> {name}</h3>
      <ul className="mt-0.5 text-xs text-white/80">
        {items.map((t) => (
          <li key={t.id}>
            <button data-row onClick={(e) => openTask(t.id, e.detail === 0)} title="Open in To-Do"
              className={`w-full min-h-6 py-0.5 pl-[18px] pr-1 rounded-md text-left break-words hover:bg-white/10 transition-colors cursor-pointer ${RING} focus-visible:ring-inset`}>
              {t.text}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CalendarWidget() {
  const tasks = useAppStore((s) => s.tasks);
  const activeDateFilter = useAppStore((s) => s.activeDateFilter);
  const setActiveDateFilter = useAppStore((s) => s.setActiveDateFilter);
  const today = useLocalToday();
  const sheet = useSheet();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  /** The day whose card is open, else "". Its lists come from the tasks as they are now. */
  const [shown, setShown] = useState("");
  /** The day that had the keyboard last. */
  const [cursor, setCursor] = useState(today);
  const popupRef = useRef<HTMLDivElement>(null);
  const weeksRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Element;
      // Pressing another day replaces the card. Closing it first would move that day away under the pointer.
      if (!popupRef.current?.contains(target) && !(weeksRef.current?.contains(target) && target.closest("button"))) {
        setShown("");
      }
    };
    if (shown) {
      document.addEventListener("mousedown", handler);
      return () => document.removeEventListener("mousedown", handler);
    }
  }, [shown]);

  // Where the weeks do not all fit above the card, the chosen one is the last to be seen.
  useLayoutEffect(() => {
    const weeks = weeksRef.current, chosen = weeks?.querySelector<HTMLElement>("[aria-pressed='true']");
    if (shown && weeks && chosen) weeks.scrollTop = chosen.offsetTop + chosen.offsetHeight - weeks.clientHeight;
  }, [shown]);

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const prevMonth = () => {
    if (month === 0) { setYear((y) => y - 1); setMonth(11); }
    else { setMonth((m) => m - 1); }
  };

  const nextMonth = () => {
    if (month === 11) { setYear((y) => y + 1); setMonth(0); }
    else { setMonth((m) => m + 1); }
  };

  // Calendar indicators are derived directly from the SQL-backed task list
  // (single source of truth) and recompute reactively when tasks OR today change.
  // A deadline is "overdue" using the same rule as the To-Do list: not completed
  // and past today. Completed tasks show only their ✓ (deadline is resolved).
  const { completionDates, lateDates, overdueDates, deadlineDates } = useMemo(() => {
    const completion = new Set<string>();
    const overdue = new Set<string>();
    const deadline = new Set<string>();
    for (const t of tasks) {
      if (t.completionDate) completion.add(t.completionDate);
      if (t.deadlineDate && !t.completed) {
        if (t.deadlineDate < today) overdue.add(t.deadlineDate);
        else deadline.add(t.deadlineDate);
      }
    }
    return { completionDates: completion, lateDates: lateCompletionDates(tasks, today), overdueDates: overdue, deadlineDates: deadline };
  }, [tasks, today]);

  const done = tasks.filter((t) => t.completionDate === shown);
  const completions = done.filter((t) => taskTiming(t, today) !== "done-late");
  // A late task also tells when it should have been finished.
  const lates = done.filter((t) => taskTiming(t, today) === "done-late").map((t) => ({ id: t.id, text: lateItemLabel(t.text, dayName(t.deadlineDate!, today)) }));
  const deadlines = tasks.filter((t) => t.deadlineDate === shown && !t.completed);

  /** Back to the day, as its month may have been left. */
  const closeCard = () => {
    const weeks = weeksRef.current;
    (weeks?.querySelector<HTMLElement>(`[data-day='${shown}']`) ?? weeks?.querySelector<HTMLElement>("button"))?.focus();
    setShown("");
  };
  const onEscape = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape" || !shown) return;
    e.preventDefault();
    e.stopPropagation();
    closeCard();
  };

  const onArrow = (e: React.KeyboardEvent) => {
    const from = (e.target as HTMLElement).dataset.day, to = from && stepDay(from, e.key);
    if (!to) return;
    e.preventDefault();
    flushSync(() => {
      setCursor(to); // the same number in another month is the same button, which gets no new focus
      setYear(Number(to.slice(0, 4)));
      setMonth(Number(to.slice(5, 7)) - 1);
    });
    weeksRef.current?.querySelector<HTMLElement>(`[data-day='${to}']`)?.focus();
  };

  const handleDateClick = (day: number, byKeyboard: boolean) => {
    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    // Drive the To-Do widget to focus this date (opens it + clears category filter),
    // and show the in-calendar preview popup.
    setActiveDateFilter(dateStr);
    flushSync(() => setShown(dateStr));
    // The card comes after all the days, so the keyboard is taken to it.
    if (byKeyboard) (popupRef.current?.querySelector<HTMLElement>("[data-row]") ?? popupRef.current?.querySelector("button"))?.focus();
  };

  // One day of the month is a Tab stop, the arrows reach the others.
  const inMonth = `${year}-${String(month + 1).padStart(2, "0")}-`;
  const stop = [cursor, activeDateFilter, today].find((day) => day?.startsWith(inMonth)) ?? `${inMonth}01`;
  const cells: React.ReactNode[] = [];

  for (let i = 0; i < firstDay; i++) {
    cells.push(<div key={`empty-${i}`} />);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const hasCompletion = completionDates.has(dateStr);
    const hasLate = lateDates.has(dateStr);
    const hasOverdue = overdueDates.has(dateStr);
    const hasDeadline = deadlineDates.has(dateStr);
    const isToday = day === now.getDate() && month === now.getMonth() && year === now.getFullYear();
    const isSelected = dateStr === activeDateFilter;

    const marks = [hasCompletion && (hasLate ? "Completed (a task was finished late)" : "Completed"), hasOverdue && "Overdue", hasDeadline && "Deadline"].filter(Boolean);

    cells.push(
      <button
        key={day}
        // Not the second press of a double click: the card has moved the weeks by then.
        onClick={(e) => { if (e.detail < 2) handleDateClick(day, e.detail === 0); }}
        data-day={dateStr}
        tabIndex={dateStr === stop ? 0 : -1}
        aria-label={[`${day} ${MONTHS[month]} ${year}`, ...marks].join(", ")}
        aria-pressed={isSelected}
        aria-current={isToday ? "date" : undefined}
        title={marks.join(", ") || undefined}
        className={`min-h-8 flex flex-col items-center justify-center rounded-lg transition-colors cursor-pointer ${RING} ${
          isToday ? "bg-indigo-400/20 hover:bg-indigo-400/30" : isSelected ? "bg-white/10" : "hover:bg-white/10"
        } ${isSelected ? "inset-ring inset-ring-indigo-400" : ""}`}
      >
        <span className={`text-xs leading-4 tabular-nums ${isToday ? "text-indigo-200 font-semibold" : isSelected ? "text-white/90 font-semibold" : "text-white/80"}`}>
          {day}
        </span>
        {/* Always there, so that the numbers stand in one line. */}
        <span className="h-3 flex items-center justify-center gap-1">
          {hasCompletion && <Done late={hasLate} />}
          {hasOverdue && <span className={OVERDUE} />}
          {hasDeadline && <span className={DUE} />}
        </span>
      </button>
    );
  }

  const viewingToday = today.startsWith(inMonth);
  const showToday = () => {
    flushSync(() => {
      setYear(Number(today.slice(0, 4)));
      setMonth(Number(today.slice(5, 7)) - 1);
    });
    // The button is gone, so the keyboard goes on from today.
    weeksRef.current?.querySelector<HTMLElement>(`[data-day='${today}']`)?.focus();
  };

  // Centered on the viewed year so any year stays reachable via the dropdown.
  const yearOptions = Array.from({ length: 21 }, (_, i) => year - 10 + i);

  return (
    <WidgetFrame name="calendar" title="Calendar" minWidth={300} minHeight={340} fallback={{ x: 500, y: 50, width: 360, height: 390 }}>

        {/* Month nav — arrows + instant jump-to selectors */}
        <div onKeyDown={onEscape} className="shrink-0 flex items-center justify-between px-3 pt-2 pb-1">
          <IconButton icon={ChevronLeft} name="Previous month" onClick={prevMonth} />
          <div className="flex items-center gap-1">
            <Select look="bare" value={month} onChange={(e) => setMonth(Number(e.target.value))} title="Jump to month" aria-label="Month" className="!text-[13px]">
              {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
            </Select>
            <Select look="bare" value={year} onChange={(e) => setYear(Number(e.target.value))} title="Jump to year" aria-label="Year" className="!text-[13px] tabular-nums">
              {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
            </Select>
            {!viewingToday && <button onClick={showToday} className={`${QUIET} ${SMALL} !px-1.5`}>Today</button>}
          </div>
          <IconButton icon={ChevronRight} name="Next month" onClick={nextMonth} />
        </div>

        {/* Calendar grid: the weeks share the height, up to six of them, and with the card of a day what it leaves them. */}
        <div className="flex-1 min-h-14 px-3 flex flex-col">
          <div className="shrink-0 grid grid-cols-7 gap-0.5">
            {DAYS.map((d) => (
              <div key={d} className="text-center text-[11px] text-white/60 py-0.5">{d}</div>
            ))}
          </div>
          <div className="flex-1 min-h-0" onKeyDown={onEscape}>
            <div ref={weeksRef} onKeyDown={onArrow} onFocus={(e) => setCursor(e.target.dataset.day ?? cursor)} style={{ "--weeks": Math.ceil(cells.length / 7) } as React.CSSProperties}
              className={`relative h-full grid grid-cols-7 auto-rows-fr gap-0.5 ${shown ? "calendar-weeks" : ""}`}>{cells}</div>
          </div>
        </div>

        {/* What happened on the chosen day. */}
        {shown && (
          <div ref={popupRef} data-popup onKeyDown={onEscape} tabIndex={-1} role="dialog" aria-label={fullDay(shown)} style={{ ...sheet, boxShadow: "none" }}
            className="glass-noise relative min-h-0 mx-2 mt-1.5 rounded-xl p-3 pr-2 flex flex-col break-words outline-none">
            <div className="shrink-0 flex items-center justify-between mb-1">
              <span title={fullDay(shown)} className="text-[13px] font-semibold tabular-nums text-white/90">{dayName(shown, today)}</span>
              <IconButton icon={X} name="Close" small onClick={closeCard} />
            </div>
            <div className="min-h-0 overflow-y-auto space-y-2.5">
              {completions.length === 0 && lates.length === 0 && deadlines.length === 0 && (
                <p className="text-white/60 text-xs">No task activity on this date.</p>
              )}
              <PopupGroup name="Completed" icon={Check} tone="text-emerald-300" items={completions} />
              <PopupGroup name="Completed late" icon={Check} tone="warn" items={lates} />
              <PopupGroup name="Deadlines" icon={Clock} tone="warn" items={deadlines} />
            </div>
          </div>
        )}

        {/* Legend: the same distance from every mark to its word, and more between them. */}
        <div className="shrink-0 w-full max-w-[340px] mx-auto px-2 pt-1.5 pb-2.5 flex items-center justify-between text-[11px] text-white/60">
          <span className="flex items-center gap-[3px]"><Done />Completed</span>
          <span className="flex items-center gap-[9px]"><Done late />Finished late</span>
          <span className="flex items-center gap-[5px]"><span className={DUE} />Deadline</span>
          <span className="flex items-center gap-1.5"><span className={OVERDUE} />Overdue</span>
        </div>
    </WidgetFrame>
  );
}

export default CalendarWidget;
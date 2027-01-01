import { useState, useRef, useEffect, useLayoutEffect } from "react";
import { addDays, dayName, fullDay, useLocalToday } from "../utils/date";
import { createPortal, flushSync } from "react-dom";
import { stepDay, usePlacedPopup } from "../utils/popup";
import { POPUP, useSheet } from "./Overlay";
import { IconButton, PLAIN, RING, Select, SMALL } from "./ui";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

type DatePickerProps = {
  value: string;
  onChange: (date: string) => void;
  /** Text shown when empty (default "Deadline"). */
  placeholder?: string;
  /** What the date is for, read aloud with it (default: the placeholder). */
  label?: string;
  /** Earlier days (YYYY-MM-DD) are greyed out and cannot be picked. */
  minDate?: string;
};

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function DatePicker({ value, onChange, placeholder = "Deadline", label = placeholder, minDate }: DatePickerProps) {
  const sheet = useSheet();
  const [open, setOpen] = useState(false);
  const todayStr = useLocalToday();
  /** The day the keys are on. Its month is the one that opens. */
  const [cursor, setCursor] = useState(value || todayStr);
  const [year, setYear] = useState(Number(cursor.slice(0, 4)));
  const [month, setMonth] = useState(Number(cursor.slice(5, 7)) - 1);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (popupRef.current && !popupRef.current.contains(e.target as Node) &&
          btnRef.current && !btnRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const prevMonth = () => {
    if (month === 0) { setYear((y) => y - 1); setMonth(11); }
    else setMonth((m) => m - 1);
  };
  const nextMonth = () => {
    if (month === 11) { setYear((y) => y + 1); setMonth(0); }
    else setMonth((m) => m + 1);
  };

  const blocked = (day: string) => !!minDate && day < minDate;
  const goTo = (day: string) => {
    setCursor(day);
    setYear(Number(day.slice(0, 4)));
    setMonth(Number(day.slice(5, 7)) - 1);
  };
  const toggle = () => {
    if (!open) goTo(blocked(value || todayStr) ? minDate! : value || todayStr);
    setOpen(!open);
  };
  /** Back to the field: what had the keyboard leaves with the picker. */
  const close = () => { setOpen(false); btnRef.current?.focus(); };
  const pick = (day: string) => { onChange(day); close(); };

  usePlacedPopup(open, btnRef, panelRef, { minWidth: 220 }, [month, year, value]);

  const dayButton = (day: string) => panelRef.current?.querySelector<HTMLElement>(`[data-day='${day}']`);
  useLayoutEffect(() => {
    if (open) dayButton(cursor)?.focus();
  }, [open]);

  // On the field and, through the portal, in the picker.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      // Only the picker closes, not the dialog it stands in.
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    const target = e.target as HTMLElement;
    const to = target.dataset.day && stepDay(target.dataset.day, e.key);
    if (to) {
      e.preventDefault();
      const day = blocked(to) ? minDate! : to;
      flushSync(() => goTo(day));
      dayButton(day)?.focus();
    } else if (e.key === "Tab" && panelRef.current?.contains(target)) {
      // The picker sits at the end of <body>, so Tab has to be brought back to its field.
      const all = [...panelRef.current.querySelectorAll<HTMLElement>("button:not([tabindex='-1']):not(:disabled), select")];
      if (target !== (e.shiftKey ? all[0] : all[all.length - 1])) return;
      if (e.shiftKey) e.preventDefault();
      close();
    }
  };

  // Year range centered on the viewed year so any year stays reachable.
  const yearOptions = Array.from({ length: 21 }, (_, i) => year - 10 + i);

  const displayValue = value ? dayName(value, todayStr) : placeholder;
  const inMonth = `${year}-${String(month + 1).padStart(2, "0")}-`;
  // One day of the month is a Tab stop, the arrows reach the others.
  const stop = [cursor, value, todayStr].find((day) => day.startsWith(inMonth) && !blocked(day))
    ?? (minDate?.startsWith(inMonth) ? minDate : `${inMonth}01`);
  const cells: React.ReactNode[] = [];
  for (let i = 0; i < firstDay; i++) cells.push(<div key={`e-${i}`} />);
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const isSel = dateStr === value;
    const isToday = dateStr === todayStr;
    const past = blocked(dateStr);
    cells.push(
      <button key={d} aria-pressed={isSel} onClick={() => pick(dateStr)} disabled={past} title={past ? "Already passed" : isToday ? "Today" : undefined}
        data-day={dateStr} tabIndex={dateStr === stop ? 0 : -1} aria-label={fullDay(dateStr)} aria-current={isToday ? "date" : undefined}
        className={`h-7 text-xs tabular-nums rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${RING} ${isSel ? "bg-(--main) text-white font-semibold focus-visible:inset-ring-2 focus-visible:inset-ring-white/60" : `enabled:hover:bg-white/10 ${isToday ? "text-indigo-300 font-semibold" : "text-white/80"}`}`}>
        {d}
      </button>
    );
  }

  return (
    <div className="relative" ref={popupRef} onKeyDown={onKeyDown}>
      <button ref={btnRef} onClick={toggle} aria-expanded={open} aria-label={value || label !== placeholder ? `${label}: ${displayValue}` : undefined}
        title={value ? fullDay(value) : undefined}
        className={`w-full h-8 flex items-center gap-1.5 px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-left text-[13px] whitespace-nowrap transition-colors cursor-pointer ${RING} ${value ? "text-white/90" : "text-white/60"}`}
      >
        <CalendarDays size={13} strokeWidth={1.75} className="shrink-0" />
        <span className="truncate">{displayValue}</span>
      </button>
      {open && createPortal(
        <div
          ref={panelRef}
          data-popup
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          className={`${POPUP} p-2 overflow-y-auto outline-none`}
          style={sheet}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-1">
            <IconButton icon={ChevronLeft} name="Previous month" small onClick={prevMonth} />
            <div className="flex items-center">
              <Select look="bare" value={month} onChange={(e) => setMonth(Number(e.target.value))} title="Jump to month" aria-label="Month">
                {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
              </Select>
              <Select look="bare" value={year} onChange={(e) => setYear(Number(e.target.value))} title="Jump to year" aria-label="Year">
                {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
              </Select>
            </div>
            <IconButton icon={ChevronRight} name="Next month" small onClick={nextMonth} />
          </div>
          <div className="grid grid-cols-7 gap-0.5 mb-1">
            {["Su","Mo","Tu","We","Th","Fr","Sa"].map((d) => (
              <div key={d} className="py-0.5 text-center text-[11px] text-white/60">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5">{cells}</div>
          <div className="flex gap-1 mt-1">
            {[["Today", todayStr], ["Tomorrow", addDays(todayStr, 1)]].map(([word, day]) => (
              <button key={word} onClick={() => pick(day)} disabled={blocked(day)} className={`${PLAIN} ${SMALL} grow`}>{word}</button>
            ))}
            {value && <button onClick={() => pick("")} className={`${PLAIN} ${SMALL} grow`}>Clear</button>}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export default DatePicker;
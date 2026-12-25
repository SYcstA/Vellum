import { useState, useRef, useEffect } from "react";
import { useLocalToday } from "../utils/date";
import { createPortal } from "react-dom";
import { usePlacedPopup } from "../utils/popup";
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
  const now = value ? new Date(value) : new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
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

  const handleSelect = (day: number) => {
    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    onChange(dateStr);
    setOpen(false);
  };

  const clearDate = () => { onChange(""); setOpen(false); };

  usePlacedPopup(open, btnRef, panelRef, { minWidth: 220 }, [month, year, value]);

  const displayValue = value
    ? `${value.slice(8, 10)} ${MONTHS[parseInt(value.slice(5, 7), 10) - 1].slice(0, 3)} ${value.slice(0, 4)}`
    : placeholder;

  // Year range centered on the viewed year so any year stays reachable.
  const yearOptions = Array.from({ length: 21 }, (_, i) => year - 10 + i);

  const todayStr = useLocalToday();
  const cells: React.ReactNode[] = [];
  for (let i = 0; i < firstDay; i++) cells.push(<div key={`e-${i}`} />);
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const isSel = dateStr === value;
    const isToday = dateStr === todayStr;
    const blocked = !!minDate && dateStr < minDate;
    cells.push(
      <button key={d} aria-pressed={isSel} onClick={() => handleSelect(d)} disabled={blocked} title={blocked ? "Already passed" : isToday ? "Today" : undefined}
        className={`h-7 text-xs tabular-nums rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${RING} ${isSel ? "bg-(--main) text-white font-semibold focus-visible:inset-ring-2 focus-visible:inset-ring-white/60" : `enabled:hover:bg-white/10 ${isToday ? "text-indigo-300 font-semibold" : "text-white/80"}`}`}>
        {d}
      </button>
    );
  }

  return (
    <div className="relative" ref={popupRef}>
      <button ref={btnRef} onClick={() => setOpen(!open)} aria-expanded={open} aria-label={value || label !== placeholder ? `${label}: ${displayValue}` : undefined}
        className={`w-full h-8 flex items-center gap-1.5 px-2.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-left text-[13px] whitespace-nowrap transition-colors cursor-pointer ${RING} ${value ? "text-white/90" : "text-white/60"}`}
      >
        <CalendarDays size={13} strokeWidth={1.75} className="shrink-0" />
        <span className="truncate">{displayValue}</span>
      </button>
      {open && createPortal(
        <div
          ref={panelRef}
          className={`${POPUP} !z-[9999] p-2 overflow-y-auto`}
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
          {value && (
            <button onClick={clearDate} className={`${PLAIN} ${SMALL} w-full mt-1`}>Clear</button>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}

export default DatePicker;
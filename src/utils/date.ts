import { useState, useEffect } from "react";

/** Local YYYY-MM-DD (matches SQLite date('now','localtime')). */
export function localDateStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "YYYY-MM-DD" plus `n` calendar days (UTC math, so daylight-saving never shifts the day). */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sat 5 Dec 2026", for tooltips and fields. */
export function fullDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]} ${y}`;
}

/** How every window names a day: "Today", "Tomorrow", "Tue 15 Dec", with the year only when it is not this one. */
export function dayName(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === addDays(today, 1)) return "Tomorrow";
  if (day === addDays(today, -1)) return "Yesterday";
  const full = fullDay(day);
  return day.slice(0, 4) === today.slice(0, 4) ? full.slice(0, -5) : full;
}

/**
 * Today's local date string, re-rendering the consumer when the date rolls over
 * (e.g. the app is left open past midnight) so date-derived UI stays accurate.
 */
export function useLocalToday(): string {
  const [today, setToday] = useState(localDateStr);
  useEffect(() => {
    const id = setInterval(() => {
      setToday((prev) => {
        const now = localDateStr();
        return prev === now ? prev : now;
      });
    }, 30000);
    return () => clearInterval(id);
  }, []);
  return today;
}

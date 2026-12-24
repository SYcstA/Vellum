/** How a task repeats. All days are local YYYY-MM-DD strings. */

export type RepeatKind = "daily" | "weekdays" | "weekly" | "monthly" | "yearly";
export const REPEAT_KINDS: RepeatKind[] = ["daily", "weekdays", "weekly", "monthly", "yearly"];

/* Day math runs in UTC, so a clock change can't shift a day. */
const parse = (day: string) => new Date(`${day}T00:00:00Z`);
const format = (d: Date) => d.toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");
function addDays(day: string, n: number): string {
  const d = parse(day);
  d.setUTCDate(d.getUTCDate() + n);
  return format(d);
}
/** `day` in that month (1-based), or the month's last day when it is shorter. */
function dayInMonth(year: number, month: number, day: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(Math.min(day, last))}`;
}

/** Stored form. Monthly and yearly keep the day they started on: Jan 31 → Feb 28 → Mar 31. */
export function makeRepeat(kind: RepeatKind, due: string): string {
  if (kind === "monthly") return `monthly:${due.slice(8)}`;
  if (kind === "yearly") return `yearly:${due.slice(5)}`;
  return kind;
}

export function isRepeat(s: string): boolean {
  if (s === "daily" || s === "weekdays" || s === "weekly") return true;
  if (/^monthly:(0[1-9]|[12]\d|3[01])$/.test(s)) return true;
  const md = /^yearly:(\d{2})-(\d{2})$/.exec(s);
  if (!md) return false;
  const month = Number(md[1]), day = Number(md[2]);
  // 2028 is a leap year, so Feb 29 is allowed.
  return month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(2028, month, 0)).getUTCDate();
}

export function repeatKind(repeat: string): RepeatKind {
  return repeat.split(":")[0] as RepeatKind;
}

export function repeatLabel(repeat: string): string {
  const kind = repeatKind(repeat);
  return kind[0].toUpperCase() + kind.slice(1);
}

/** First repeat day after both the deadline and `today`, so missed ones never pile up. */
export function nextDue(repeat: string, due: string, today: string): string {
  const after = due > today ? due : today;
  const [kind, anchor] = repeat.split(":");
  if (kind === "monthly") {
    let year = Number(after.slice(0, 4)), month = Number(after.slice(5, 7));
    for (;;) {
      const day = dayInMonth(year, month, Number(anchor));
      if (day > after) return day;
      if (++month > 12) { month = 1; year++; }
    }
  }
  if (kind === "yearly") {
    const [month, day] = anchor.split("-").map(Number);
    const year = Number(after.slice(0, 4));
    const next = dayInMonth(year, month, day);
    return next > after ? next : dayInMonth(year + 1, month, day);
  }
  if (kind === "weekly") {
    const days = (parse(after).getTime() - parse(due).getTime()) / 86_400_000;
    return addDays(due, (Math.floor(days / 7) + 1) * 7);
  }
  let next = addDays(after, 1);
  if (kind === "weekdays") while ([0, 6].includes(parse(next).getUTCDay())) next = addDays(next, 1);
  return next;
}

/** The reminder keeps its distance to the deadline. */
export function shiftReminder(reminder: string | undefined, due: string, next: string): string | undefined {
  if (!reminder) return undefined;
  return addDays(next, (parse(reminder).getTime() - parse(due).getTime()) / 86_400_000);
}

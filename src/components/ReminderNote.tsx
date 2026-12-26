import { useEffect, useState } from "react";
import { useAppStore } from "../store/useAppStore";
import { lastReminderDay } from "../utils/reminders";
import { notificationsOff } from "../utils/notify";

/** Under "Remind on": what can keep the reminder of that day from coming. Nothing if it will. */
export default function ReminderNote({ date }: { date: string }) {
  const time = useAppStore((s) => s.reminderTime);
  const wakes = useAppStore((s) => s.remindersEnabled && s.reminderWhenClosed);
  const [off, setOff] = useState(false);
  useEffect(() => { if (date) void notificationsOff().then(setOff); }, [date]);

  if (!date || date <= lastReminderDay(new Date(), time) || (wakes && !off)) return null;
  return (
    <p role="status" data-reminder-note className={`text-[11px] leading-snug ${off ? "warn" : "text-white/60"}`}>
      {off ? "Windows shows no notifications from Vellum. Turn them on in Windows Settings → System → Notifications."
        : `Comes at ${time} while Vellum is running (the tray counts), or when it starts next.`}
    </p>
  );
}

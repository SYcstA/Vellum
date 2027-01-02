import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { chooseCopyFolder, dailyCopy, lastSecondCopy } from "../store/backupIO";
import { useAppStore } from "../store/useAppStore";
import { dayName, useLocalToday } from "../utils/date";
import { Message, QUIET, SMALL } from "./ui";

const NOTE = "text-[11px] leading-snug text-white/60 break-words";

/** Settings, Backup: the daily copy also in a folder on another disk. */
export default function SecondCopy() {
  const folder = useAppStore((s) => s.copyFolder);
  const failed = useAppStore((s) => s.secondCopyFailed);
  const made = useAppStore((s) => s.copiesMade);
  const today = useLocalToday();
  const [last, setLast] = useState<{ day: string; time: string } | null>(null);
  const [refused, setRefused] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!busy) void lastSecondCopy().then(setLast);
  }, [folder, failed, busy, made]);

  const choose = async (to: string | null) => {
    setRefused("");
    setBusy(true);
    try { await chooseCopyFolder(to); }
    catch (err) { setRefused(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };
  const pickFolder = async () => {
    const picked = await open({ directory: true }).catch((err) => { setRefused(String(err)); return null; });
    if (typeof picked === "string") await choose(picked);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="text-xs text-white/90">Second copy</span>
        <span className="flex gap-1.5">
          <button onClick={() => void pickFolder()} disabled={busy} className={`${QUIET} ${SMALL}`}>{folder ? "Change…" : "Choose folder…"}</button>
          {folder && <button onClick={() => void choose(null)} disabled={busy} className={`${QUIET} ${SMALL}`}>Turn off</button>}
        </span>
      </div>
      {folder && <p title={folder} className={`${NOTE} !break-all`}>{folder}</p>}
      {folder && failed?.missing && <p role="status" className="text-[11px] leading-snug text-amber-300">Folder not found. Copied once it is back.</p>}
      {folder && failed && !failed.missing && <Message wrong action={["Try again", () => void dailyCopy().catch(() => {})]}>{`No copy could be saved there: ${failed.text}`}</Message>}
      {refused && <p role="alert" className="text-[11px] leading-snug text-red-300 break-words">{refused}</p>}
      {folder && !failed?.missing && <p className={`${NOTE} tabular-nums`}>Last copy there: {busy ? "saving…" : last ? `${dayName(last.day, today)}, ${last.time}` : "none yet"}</p>}
      {!folder && <p className={NOTE}>Puts the daily copy in another folder too, say on a USB drive or in OneDrive, in case this disk fails.</p>}
    </div>
  );
}

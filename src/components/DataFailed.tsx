import { useEffect, useState } from "react";
import { copyToPutBack, putBackCopy } from "../store/backupIO";
import { useAppStore } from "../store/useAppStore";
import { dayName, fullDay, useLocalToday } from "../utils/date";
import ConfirmModal from "./ConfirmModal";
import { QUIET, SMALL, SOFT } from "./ui";

/** In place of the data of a window: a list that could not be read must not look like one that is empty. */
export default function DataFailed() {
  const loading = useAppStore((s) => s.loading);
  const error = useAppStore((s) => s.loadError);
  const openData = useAppStore((s) => s.openData);
  const today = useLocalToday();
  const newer = error?.why === "newer";
  const damaged = error?.why === "damaged";
  /** The copy that can be put back, null without one, undefined while it is not known. */
  const [copy, setCopy] = useState<{ day: string; time: string } | null>();
  const [asking, setAsking] = useState(false);
  const [notPut, setNotPut] = useState("");
  useEffect(() => {
    setCopy(undefined);
    if (damaged) copyToPutBack().then(setCopy, (err) => { console.error("Looking for a copy failed:", err); setCopy(null); });
  }, [damaged]);
  const putBack = () => {
    setAsking(false);
    setNotPut("");
    putBackCopy().catch((err) => setNotPut(`The copy could not be put back: ${err instanceof Error ? err.message : String(err)}`));
  };
  const line = "max-w-full break-words text-[11px] text-white/60";
  return (<>
    <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center px-4 py-4 text-center">
      <div className="my-auto max-w-full flex flex-col items-center gap-3">
        <p role="alert" className="text-xs text-white/90">{newer ? error.text : "Your data could not be opened. Nothing was deleted."}</p>
        {error && !newer && <p className={line}>Reason: {error.text}</p>}
        {damaged && copy !== undefined && <p className={`${line} tabular-nums`}>{copy ? `The newest copy is from ${dayName(copy.day, today)}, ${copy.time}.` : "There is no copy that can be put back."}</p>}
        {notPut && <p role="alert" className="max-w-full break-words text-[11px] text-red-300">{notPut}</p>}
        {/* A newer one this Vellum cannot open, however often it tries. */}
        {!newer && <div className="flex flex-wrap justify-center gap-2">
          <button onClick={() => void openData()} disabled={loading} className={`${QUIET} ${SMALL}`}>Try again</button>
          {copy && <button onClick={() => setAsking(true)} disabled={loading} className={`${SOFT} ${SMALL}`}>Put back a copy</button>}
        </div>}
      </div>
    </div>
    {copy && <ConfirmModal open={asking} title={`Put back the copy of ${fullDay(copy.day)}, ${copy.time}?`} confirmLabel="Put back" confirmTone="primary"
      message="What you changed after that is not in it. The damaged file is kept next to your data." onConfirm={putBack} onCancel={() => setAsking(false)} />}
  </>);
}

import { useAppStore } from "../store/useAppStore";
import { QUIET, SMALL } from "./ui";

/** In place of the data of a window: a list that could not be read must not look like one that is empty. */
export default function DataFailed() {
  const loading = useAppStore((s) => s.loading);
  const openData = useAppStore((s) => s.openData);
  return (
    <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center gap-3 px-4 py-4 text-center">
      <p role="alert" className="text-xs text-white/90">Your data could not be opened. Nothing was deleted.</p>
      <button onClick={() => void openData()} disabled={loading} className={`${QUIET} ${SMALL}`}>Try again</button>
    </div>
  );
}

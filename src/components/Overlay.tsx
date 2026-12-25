import { useId, type ReactNode } from "react";
import { useAppStore } from "../store/useAppStore";
import { sheetStyle } from "../utils/glass";

/** Style of what lies on top of a window. */
export const useSheet = () => sheetStyle(useAppStore((s) => s.widgetThemeColor));

/** Dropdown or date picker next to its button (see utils/popup.ts for its place). */
export const POPUP = "glass-noise fixed z-[1000] rounded-xl";

/** Rows to choose from in a dialog. It runs on into the space above the buttons, where the dialog fades. */
export const DIALOG_LIST = "min-h-0 max-h-[50vh] overflow-y-auto -mx-2 pb-4 -mb-4";

/** A question or a small form over everything. `children` scroll when there is no room; `actions` are buttons, the filled one last. */
export function Dialog({ title, aside, onBackdrop, actions, children }: { title: string; aside?: ReactNode; onBackdrop?: () => void; actions: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 backdrop-blur-sm" onClick={onBackdrop}>
      <div role="dialog" aria-modal="true" aria-labelledby={id} onClick={(e) => e.stopPropagation()} style={useSheet()}
        className="relative glass-noise w-[380px] max-w-[calc(100vw-16px)] max-h-[calc(100vh-16px)] p-5 rounded-2xl flex flex-col select-none">
        <div className="shrink-0 mb-3 flex items-baseline justify-between gap-3">
          <h2 id={id} className="text-[15px] font-semibold leading-snug text-white/90">{title}</h2>
          {aside && <span className="shrink-0 text-[11px] tabular-nums text-white/60">{aside}</span>}
        </div>
        {/* The margins leave room for focus rings and rows. A list in here that scrolls by itself: DIALOG_LIST. */}
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto fade-end -mx-2 px-2 pt-0.5 pb-4 break-words">{children}</div>
        <div className="shrink-0 mt-0.5 flex flex-wrap justify-end gap-2">{actions}</div>
      </div>
    </div>
  );
}

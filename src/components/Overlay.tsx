import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useAppStore } from "../store/useAppStore";
import { sheetStyle } from "../utils/glass";

/** Style of what lies on top of a window. */
export const useSheet = () => sheetStyle(useAppStore((s) => s.widgetThemeColor));

/** Dropdown or date picker next to its button (see utils/popup.ts for its place). It lies over the window buttons and over a Dialog. */
export const POPUP = "glass-noise fixed z-[9999] rounded-xl";

/** A question or a small form over everything. `children` scroll when there is no room; `actions` are buttons, the filled one last.
 *  Escape is `onClose`; `onBackdrop` only a whole click beside it, not a drag that ends there. The keyboard starts on what has `autoFocus`, stays inside, and goes back to where it was. */
export function Dialog({ title, aside, onClose, onBackdrop, actions, children }: { title: string; aside?: ReactNode; onClose: () => void; onBackdrop?: () => void; actions: ReactNode; children: ReactNode }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  // Read before `autoFocus` moves it.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const dialog = box.current!, active = () => document.activeElement;
    if (!dialog.contains(active())) dialog.focus();
    const onKey = (e: KeyboardEvent) => {
      // A popup of the dialog lies outside it, and has its own keys.
      if (e.defaultPrevented || active()?.closest("[data-popup]")) return;
      if (e.key === "Escape") { e.preventDefault(); close.current(); }
      if (e.key !== "Tab") return;
      const all = [...dialog.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], [tabindex]")].filter((el) => !el.matches(":disabled") && el.tabIndex >= 0);
      const end = all[e.shiftKey ? 0 : all.length - 1];
      if (active() !== end && active() !== dialog && dialog.contains(active())) return;
      if (active() === dialog && !e.shiftKey) return;
      e.preventDefault();
      all[e.shiftKey ? all.length - 1 : 0]?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // Not when the answer has put the keyboard somewhere itself.
      if (!active() || active() === document.body) opener?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 backdrop-blur-sm"
      onMouseDown={(e) => { pressed.current = e.target === e.currentTarget; }} onClick={() => { if (pressed.current) onBackdrop?.(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} onClick={(e) => e.stopPropagation()} style={useSheet()}
        className="relative glass-noise outline-none w-[380px] max-w-[calc(100vw-16px)] max-h-[calc(100vh-16px)] p-5 rounded-2xl flex flex-col select-none">
        <div className="shrink-0 mb-3 flex items-baseline justify-between gap-3">
          <h2 id={id} className="text-[15px] font-semibold leading-snug text-white/90">{title}</h2>
          {aside && <span className="shrink-0 text-[11px] tabular-nums text-white/60">{aside}</span>}
        </div>
        {/* The margins leave room for focus rings and rows. */}
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto fade-end -mx-2 px-2 pt-0.5 pb-4 break-words">{children}</div>
        <div className="shrink-0 mt-0.5 flex flex-wrap justify-end gap-2">{actions}</div>
      </div>
    </div>
  );
}

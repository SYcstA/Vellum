import { ChevronDown, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/* The parts every window is made of; docs/DESIGN.md says when to use which.
 * No store in here: the focus pill uses them too, and must never load one. */

export const RING = "outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";
const BUTTON = `flex items-center justify-center gap-1.5 font-medium transition cursor-pointer disabled:opacity-40 disabled:cursor-default ${RING}`;
/** With a white line inside the focus ring, which has the colour of the button. */
const FILLED = "text-white focus-visible:inset-ring-2 focus-visible:inset-ring-white/60";
/** The one thing a window is for. The size comes from SMALL or LARGE, or from the place. */
export const MAIN = `${BUTTON} ${FILLED} bg-(--main) enabled:hover:bg-(--main-hover)`;
/** The same colour, but second to it. */
export const SOFT = `${BUTTON} text-indigo-300 bg-indigo-400/20 enabled:hover:bg-indigo-400/30`;
/** Everything else with words. */
export const QUIET = `${BUTTON} shrink-0 border border-white/10 bg-white/5 text-white/70 enabled:hover:bg-white/10`;
/** Cancel and Skip, next to a filled button. */
export const PLAIN = `${BUTTON} text-white/60 enabled:hover:text-white/90 enabled:hover:bg-white/10`;
/** The button that deletes, in the question before it. */
export const DANGER = `${BUTTON} ${FILLED} bg-(--danger) enabled:hover:bg-(--danger-hover)`;
/** The one that asks that question. */
export const SOFT_DANGER = `${BUTTON} border border-red-500/30 bg-red-500/20 text-red-300 enabled:hover:bg-red-500/30`;
export const SMALL = "h-[26px] text-[11px] px-2.5 rounded-lg";
export const LARGE = "h-8 text-[13px] px-4 rounded-lg";

/** Text input; for a textarea add `!h-auto !py-1.5` and a line height. The browser cuts the bottoms of g and p at 125% and 150%
 *  where the line is only as high as the letters: hence `leading-8`, and the padding for the placeholder. */
export const FIELD = "w-full h-8 leading-8 placeholder:pb-0.5 px-2.5 rounded-lg border border-white/10 bg-white/5 text-[13px] text-white/90 placeholder:text-white/60 transition-colors outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400";
/** A number of two or three digits in a row. */
export const NUMBER = `${FIELD} !w-10 !h-7 !px-1 text-center tabular-nums disabled:opacity-40`;
/** Above a group of controls or rows. */
export const HEADING = "text-[13px] font-semibold text-white/90";
/** Add a colour: `text-<c>-300 bg-<c>-500/15`, or `text-white/60 bg-white/5`. */
export const TAG = "inline-flex items-center gap-1 h-[18px] px-1.5 rounded-md text-[11px] font-medium tabular-nums";
/** One line in place of a list that has nothing to show. */
export const EMPTY = "py-4 text-center text-xs text-white/60";
/** A row to choose in a dropdown or a dialog's list. */
export const choice = (chosen = false) => `w-full min-h-[30px] px-2 py-1 flex items-center gap-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${RING} focus-visible:ring-inset ${chosen ? "bg-white/10 font-medium text-indigo-200" : "text-white/80 hover:bg-white/10"}`;

export const percent = (v: number) => `${Math.round(v * 100)}%`;

/** A line about the last change in a window, under its header or in its dialog. `wrong` in red. `action` is one button, for what can be done about it. */
export function Message({ wrong, action, className = "", children }: { wrong?: boolean; action?: readonly [name: string, onClick: () => void]; className?: string; children: string }) {
  return (
    <div className={`shrink-0 min-h-8 py-[3px] flex items-center justify-between gap-2 text-[11px] leading-snug ${className}`}>
      <span role={wrong ? "alert" : "status"} className={`min-w-0 break-words ${wrong ? "text-red-300" : "text-white/90"}`}>{children}</span>
      {action && <button onClick={action[1]} className={`${QUIET} ${SMALL}`}>{action[0]}</button>}
    </div>
  );
}

/** 28 px, or 24 with `small`. */
export function IconButton({ icon: Icon, name, title = name, small = false, size = small ? 14 : 15, tone = "text-white/60 hover:text-white/90", fill, className = "", ...rest }:
  { icon: LucideIcon; name: string; small?: boolean; size?: number; tone?: string; fill?: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "name">) {
  return (
    <button aria-label={name} title={title} {...rest}
      className={`${small ? "w-6 h-6" : "w-7 h-7"} shrink-0 flex items-center justify-center rounded-lg transition-colors cursor-pointer enabled:hover:bg-white/10 disabled:opacity-40 disabled:cursor-default ${tone} ${RING} ${className}`}>
      <Icon size={size} strokeWidth={1.75} fill={fill ?? "none"} />
    </button>
  );
}

/** Quiet by itself: in a list nearly all are checked, and the ones that are not have to stand out.
 *  "strong" where choosing is what the screen is for, "cover" on top of a picture. */
export function Box({ look = "", ...props }: { look?: "" | "strong" | "cover" } & Omit<React.ComponentProps<"input">, "className">) {
  return <input type="checkbox" {...props} className={`check-box ${look} ${RING}`} />;
}

/** How many boxes of a list are checked, and all or none of them at once. Both words stay; the one with nothing to do is dimmed, and keeps the keyboard. */
export function CheckAll({ what, checked, of, onChange, className = "" }: { what: string; checked: number; of: number; onChange: (on: boolean) => void; className?: string }) {
  const button = (word: string, on: boolean, done: boolean) => (
    <button aria-disabled={done} onClick={() => { if (!done) onChange(on); }}
      className={`h-6 px-1.5 rounded-md font-medium transition ${done ? "opacity-40" : "cursor-pointer hover:bg-white/10 hover:text-white/90"} ${RING}`}>{word}</button>
  );
  return (
    <div role="group" aria-label={`Check ${what}`} className={`shrink-0 flex items-center text-[11px] text-white/60 ${className}`}>
      <span className="mr-1.5 tabular-nums">{checked} of {of}</span>
      {button("All", true, checked === of)}<span aria-hidden="true">·</span>{button("None", false, checked === 0)}
    </div>
  );
}

/** On or off, with its name in front. "row": as one of the rows of a window, whose name stays readable when it is off. */
export function Switch({ on, onChange, row, className = "", children, ...rest }: { on: boolean; onChange: (on: boolean) => void; row?: boolean; children: ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange">) {
  return (
    <button role="switch" aria-checked={on} onClick={() => onChange(!on)} {...rest}
      className={`w-full flex items-center justify-between gap-3 py-1 text-left ${row ? "text-xs" : "text-[11px] font-medium"} rounded cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-default ${RING} ${on || row ? "text-white/90" : "text-white/60 hover:text-white/90"} ${className}`}>
      {children}
      <span aria-hidden="true" className={`switch-track shrink-0 w-7 h-4 p-0.5 rounded-full transition-colors ${on ? "bg-emerald-500" : "bg-zinc-500/50"}`}>
        <span className={`block w-3 h-3 rounded-full transition-transform ${on ? "translate-x-3" : ""}`} style={{ background: "white" }} />
      </span>
    </button>
  );
}

/** One of a few short choices that shows or sets something by itself. In a row of its own: `wide`. */
export function Tab({ on, onClick, wide, children }: { on: boolean; onClick: () => void; wide?: boolean; children: string }) {
  return (
    <button aria-pressed={on} onClick={onClick} title={children}
      className={`${wide ? "" : "shrink-0 max-w-32"} truncate px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${RING} focus-visible:ring-inset ${on ? "bg-white/10 text-white/90" : "text-white/60 hover:text-white/90 hover:bg-white/5"}`}>
      {children}
    </button>
  );
}
export function Tabs<T extends string | number>({ label, value, options, onChange, className = "", ...rest }:
  { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void } & Omit<React.HTMLAttributes<HTMLDivElement>, "onChange">) {
  return (
    <div role="group" aria-label={label} className={`tabs shrink-0 ${className}`} {...rest}>
      {options.map(([v, name]) => <Tab key={v} wide on={v === value} onClick={() => onChange(v)}>{name}</Tab>)}
    </div>
  );
}

const LOOKS = {
  /** Among fields, as high as they are. */
  field: ["h-8 rounded-lg border border-white/10 bg-white/5 text-[13px] text-white/90", "pr-7", 13],
  /** In a row of small things. */
  small: ["h-6 rounded-md border border-white/10 bg-white/5 text-[11px] font-medium text-indigo-300", "pl-1.5 pr-4", 10],
  /** As the title of what stands below it. */
  bare: ["h-6 rounded-md text-xs font-semibold text-white/90", "pl-1.5 pr-5", 12],
} as const;
export function Select({ look = "field", icon: Icon, className = "", ...rest }: { look?: keyof typeof LOOKS; icon?: LucideIcon } & React.ComponentProps<"select">) {
  const [box, inside, arrow] = LOOKS[look];
  return (
    <span className={`relative flex items-center hover:bg-white/10 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-400 ${box} ${className}`}>
      {Icon && <Icon size={13} strokeWidth={1.75} className="shrink-0 ml-2.5 text-white/60" aria-hidden="true" />}
      <select {...rest} className={`${look !== "field" ? "" : Icon ? "pl-1.5" : "pl-2.5"} w-full h-full appearance-none bg-transparent truncate outline-none cursor-pointer [&>option]:bg-zinc-900 [&>option]:text-white in-data-[theme=light]:[&>option]:bg-white in-data-[theme=light]:[&>option]:text-gray-900 ${inside}`} />
      <ChevronDown size={arrow} strokeWidth={2} className={`absolute ${look === "field" ? "right-2.5 text-white/60" : "right-1"} pointer-events-none`} aria-hidden="true" />
    </span>
  );
}

/** Range input whose filled part follows the thumb. "level": without the accent, for how much there is of something. */
export function Slider({ value, max, min = 0, className = "", ...rest }: { value: number; max: number; min?: number } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "max" | "min">) {
  return (
    <input type="range" value={value} max={max} min={min} {...rest} style={{ "--at": `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
      className={`vellum-range h-4 min-w-0 cursor-pointer rounded disabled:opacity-40 disabled:cursor-default ${RING} ${className}`} />
  );
}

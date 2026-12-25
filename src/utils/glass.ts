import type { CSSProperties } from "react";

export type WidgetTheme = "dark" | "light" | "pure-black";

/** Surface of the focus pill. It floats over other apps, which a transparent
 *  window cannot blur, so the glass is nearly solid to stay readable. */
export function pillStyle(theme: WidgetTheme): CSSProperties {
  const light = theme === "light";
  return {
    backgroundColor: light ? "rgba(250, 250, 252, 0.95)" : theme === "pure-black" ? "rgb(9, 9, 11)" : "rgba(14, 15, 18, 0.95)",
    border: light ? "1px solid rgba(0, 0, 0, 0.14)" : "1px solid var(--glass-stroke)",
    boxShadow: light ? "inset 0 1px 0 rgba(255, 255, 255, 0.65)" : "inset 0 1px 0 var(--glass-stroke)",
  };
}

/** Surface of a dialog or dropdown. It lies on text, so nothing shows through at any opacity setting. */
export function sheetStyle(theme: WidgetTheme): CSSProperties {
  const pill = pillStyle(theme);
  return { ...pill, ...(theme !== "pure-black" && { backgroundColor: theme === "light" ? "rgb(250, 250, 252)" : "rgb(21, 22, 27)" }), boxShadow: `0 18px 44px -16px rgba(0, 0, 0, ${theme === "light" ? 0.3 : 0.62}), ${pill.boxShadow}` };
}

/**
 * System-Native Glass surface.
 *
 * Layered translucency + backdrop saturation for a "weighted", premium feel
 * (not flat/plastic): a faint outer hairline, a bright top highlight (light
 * catching the edge), and a deep lifted shadow for mass. Pair the element with
 * the `glass-noise` class (and `relative`) for the subtle grain overlay.
 *
 * Inner children should stay `bg-transparent` so the blur is applied once and
 * never stacks (the cause of the old "muddy glass" look).
 */
export function glassStyle(theme: WidgetTheme, opacity: number): CSSProperties {
  // Below 70% the faintest text gets stronger as the surface gets weaker (`--more` in App.css).
  const more = { "--more": `${Math.max(0, Math.round((0.7 - opacity) * 50))}%` } as CSSProperties;
  if (theme === "pure-black") {
    // Opaque, OLED-friendly: no blur (nothing to see through), pure mass.
    return {
      ...more,
      backgroundColor: `rgba(9, 9, 11, ${opacity})`,
      border: "1px solid rgba(255, 255, 255, 0.07)",
      boxShadow: "var(--glass-shadow)",
    };
  }

  if (theme === "light") {
    return {
      ...more,
      backgroundColor: `rgba(250, 250, 252, ${Math.min(1, opacity * 0.82)})`,
      backdropFilter: "blur(20px) saturate(160%)",
      WebkitBackdropFilter: "blur(20px) saturate(160%)",
      border: "1px solid rgba(0, 0, 0, 0.08)",
      boxShadow:
        "0 18px 44px -16px rgba(0, 0, 0, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.65)",
    };
  }

  // Dark glass (default): the signature look.
  return {
      ...more,
    backgroundColor: `rgba(14, 15, 18, ${Math.min(0.92, opacity * 0.55)})`,
    backdropFilter: "blur(20px) saturate(160%)",
    WebkitBackdropFilter: "blur(20px) saturate(160%)",
    border: "1px solid var(--glass-stroke)",
    boxShadow: "var(--glass-shadow), inset 0 1px 0 var(--glass-stroke-top)",
  };
}

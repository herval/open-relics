import { useLayoutEffect, useState, type RefObject } from "react";
import type { Host } from "./registry.js";

// Whether a color, as a browser says what it computed, is a light one.
export function isLight(color: string) {
  const [a = 0, b = 0, c = 0] = (color.replace(/^color\([\w-]+/, "").match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
  // The first of these is its lightness.
  if (/^(?:ok)?l(?:ab|ch)\(/.test(color)) return a > (color.startsWith("ok") ? 0.6 : 60);
  return 0.2126 * a + 0.7152 * b + 0.0722 * c > (color.startsWith("rgb") ? 140 : 0.55);
}

/**
 * Whether the app is in `light` or `dark`, as the app says, or else by the color it gives a reader's words, which are
 * light on a dark ground. `ref`'s element has it, and a short transition of `color` that tells when it changes. An app may
 * turn transitions off, for good or while it changes, so what's around the reader is watched too.
 */
export function useAppTheme(ref: RefObject<HTMLElement | null>, host?: Host) {
  const said = host?.theme;
  const [seen, setSeen] = useState("light");
  useLayoutEffect(() => {
    const el = ref.current;
    if (said || !el) return;
    const look = () => setSeen(isLight(getComputedStyle(el).color) ? "dark" : "light");
    const changed = (e: TransitionEvent) => e.target === el && look();
    look();
    el.addEventListener("transitionend", changed);
    const watch = new MutationObserver(look);
    for (let at = el.parentElement; at; at = at.parentElement) watch.observe(at, { attributes: true });
    const system = matchMedia("(prefers-color-scheme: dark)");
    system.addEventListener("change", look);
    return () => {
      el.removeEventListener("transitionend", changed);
      watch.disconnect();
      system.removeEventListener("change", look);
    };
  }, [said, ref]);
  return said ?? seen;
}

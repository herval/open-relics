import { useLayoutEffect, useState, type RefObject } from "react";
import { isLight } from "./colors.js";
import type { Host } from "./registry.js";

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

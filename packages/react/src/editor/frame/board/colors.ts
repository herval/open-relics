// A board's colors. A fill or an ink is kept by its name, and the theme says what that looks like: the light one as the
// reader draws it, and the dark one in board.css (--f-blue, --i-blue). One that's #rrggbb is itself, moved only as far as it
// takes to be read.

import { FILLS, INKS } from "../../../board.js";
import type { TableEl } from "../../../board.js";
import { hues, inks, lightness } from "../../../colors.js";

export const LIGHT = `:root{${FILLS.map((c) => `--f-${c}:${hues[c]};`).join("")}${INKS.map((c) => `--i-${c}:${inks[c]};`).join("")}}`;

const named = (c: string): boolean => !c.startsWith("#");
export const fill = (c: string): string => (named(c) ? `var(--f-${c})` : c);
// A shape's outline; "" for one with no fill.
export const edge = (c: string): string =>
  `light-dark(#425258,${c ? `color-mix(in srgb,${fill(c)} 80%,var(--ink))` : "var(--ink)"})`;
export const ink = (c: string): string => {
  if (named(c)) return `var(--i-${c})`;
  const l = lightness(c);
  const dark = l < 0.2 ? `color-mix(in srgb,${c} 45%,#fff)` : c;
  const bright = l > 0.5 ? `color-mix(in srgb,${c} 60%,#000)` : c;
  return dark === c && bright === c ? c : `light-dark(${bright},${dark})`;
};
// A highlighter's, as it is: what's under it is read through it.
export const marker = (c: string): string => (named(c) ? `var(--i-${c})` : c);
// The ink words are in on a fill, when they don't say.
export const on = (c: string): string => (named(c) ? "var(--i-ink)" : lightness(c) > 0.32 ? inks.ink : "#fff");
// What a cell of a table is filled with, and the ink its words are in on that.
export function cellLook(t: TableEl, y: number, x: number): { fill: string; ink: string } {
  const own = t.fills[t.rows[y].id]?.[t.cols[x].id];
  const name = own ?? (t.head && !y ? t.color : "");
  const paint = own || name !== "white" ? name && fill(name) : "var(--head)";
  return { fill: paint || "var(--card)", ink: on(name || "white") };
}
// A section's: what's under it shows through.
export const wash = (c: string): string => `color-mix(in srgb,${fill(c)} 25%,transparent)`;

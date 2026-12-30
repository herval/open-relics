// Colors by name, for the readers and the editors, and what reads on them.

export const hues: Record<string, string> = {
  white: "#ffffff",
  gray: "#e4e8ea",
  red: "#ffd5ce",
  orange: "#ffdcbb",
  yellow: "#fff0a3",
  peach: "#ffdccb",
  pink: "#ffdaec",
  green: "#c6efd7",
  teal: "#c6efef",
  blue: "#cfdefd",
  purple: "#e3d7fb",
};
export const inks: Record<string, string> = {
  ink: "#243336",
  blue: "#2358a7",
  green: "#186245",
  purple: "#7444ab",
  terracotta: "#a74932",
  red: "#a43836",
};
export function color(value: unknown, fallback: string, ink = false) {
  const map = ink ? inks : hues;
  return typeof value === "string"
    ? /^#[a-f0-9]{3,8}$/i.test(value)
      ? value
      : Object.hasOwn(map, value)
        ? map[value]
        : fallback
    : fallback;
}

/* ---------- of #rrggbb ---------- */

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function mix(from: string, to: string, share: number) {
  const other = channels(to);
  const mixed = channels(from).map((c, i) => Math.round(c + (other[i] - c) * share));
  return "#" + mixed.map((c) => c.toString(16).padStart(2, "0")).join("");
}
/** How light one is: 0 to 1. */
export function lightness(hex: string) {
  const [r, g, b] = channels(hex).map((c) => (c <= 10 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string) {
  const [low, high] = [a, b].map((hex) => lightness(hex) + 0.05).sort((x, y) => x - y);
  return high / low;
}

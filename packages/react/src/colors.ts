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
  gray: "#5c686c",
  orange: "#98511b",
  yellow: "#7a5f0a",
  teal: "#10696d",
  pink: "#a03a72",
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

/**
 * An ink of the file's own on the ground that a reader draws on. A name's shade is the reader's, so where the ground is a
 * design system's it leans on the words there, which may be light.
 */
export function inkOn(value: string, usual: string) {
  const ink = color(value, usual, true);
  return Object.hasOwn(inks, value) ? `color-mix(in srgb, ${ink} 62%, var(--or-own-ink, ${ink}))` : ink;
}

// Of #rrggbb, or a shorter one.
const channels = (hex: string) => {
  const digits = hex.length < 6 ? hex.slice(1).replace(/./g, "$&$&") : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16));
};
export function mix(from: string, to: string, share: number) {
  const other = channels(to);
  const mixed = channels(from).map((c, i) => Math.round(c + (other[i] - c) * share));
  return "#" + mixed.map((c) => c.toString(16).padStart(2, "0")).join("");
}

/* ---------- how light one is ---------- */

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const seen = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
// The red, green and blue of a hue at its fullest.
const fullest = (hue: number) =>
  [0, 8, 4].map((n) => {
    const k = (n + hue / 30) % 12;
    return 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  });
/** How light a color is as contrast goes by it, from 0 for black to 1 for white: #rrggbb, or any that CSS says in numbers. */
export function lightness(color: string): number {
  const says = color.toLowerCase().replace(/\bnone\b/g, "0");
  // What one comes to over another, as design-look.ts has it. Close enough for telling which words read there.
  const [, over, share, under] = /^color-mix\(in srgb, (\S+|[^()]+\([^()]*\)) ([\d.]+)%, (.+)\)$/.exec(says) ?? [];
  if (over) {
    const [top, ground] = [over, under].map((one) => lightness(one) ** (1 / 2.2));
    return (ground + ((top - ground) * Number(share)) / 100) ** 2.2;
  }
  if (says.startsWith("#")) return seen(channels(says).map((c) => linear(c / 255)));
  const [name, kind, space = ""] = /^([a-z]+)\((?:([a-z][\w-]*) )?/.exec(says) ?? [];
  if (!name) return says === "white" ? 1 : 0;
  // What 100% is.
  const whole = kind.startsWith("rgb") ? 255 : /^(?:ok|color)/.test(kind) ? 1 : 100;
  const numbers = says.slice(name.length).matchAll(/(-?\d*\.?\d+(?:e[+-]?\d+)?)(%?)/g);
  const [x = 0, y = 0, z = 0] = [...numbers].map(([, n, share]) => Number(n) * (share ? whole / 100 : 1));
  if (kind.startsWith("hsl")) {
    const away = (y / 100) * Math.min(z, 100 - z);
    return seen(fullest(x).map((c) => linear((z + away * (2 * c - 1)) / 100)));
  }
  if (kind === "hwb") return seen(fullest(x).map((c) => linear((y + c * (100 - y - z)) / 100)));
  if (kind === "lab" || kind === "lch") return x > 8 ? ((x + 16) / 116) ** 3 : x / 903.3;
  if (kind.startsWith("ok")) {
    const turn = (z * Math.PI) / 180;
    const [a, b] = kind === "oklch" ? [y * Math.cos(turn), y * Math.sin(turn)] : [y, z];
    const [l, m, s] = [x + 0.3963 * a + 0.2158 * b, x - 0.1056 * a - 0.0639 * b, x - 0.0895 * a - 1.2915 * b];
    return 1.1123 * m ** 3 - 0.0406 * l ** 3 - 0.0717 * s ** 3;
  }
  if (space.startsWith("xyz")) return y;
  const rgb = [x / whole, y / whole, z / whole];
  return seen(space === "srgb-linear" ? rgb : rgb.map(linear));
}
export const isLight = (color: string) => lightness(color) > 0.25;
export function contrast(a: string, b: string) {
  const [low, high] = [a, b].map((color) => lightness(color) + 0.05).sort((x, y) => x - y);
  return high / low;
}
/** What words are in on a fill, when they don't say. One of the three always reads (4.5:1), whatever the fill. */
export const readable = (fill: string, usual = "#1f302e") =>
  [usual, "#ffffff"].find((ink) => contrast(ink, fill) >= 4.5) ?? "#000000";
/** A fill of the file's own, by name or as #rrggbb, with words that read on it. Nothing where it says none. */
export function filled(value: unknown) {
  const backgroundColor = color(value, "");
  return backgroundColor ? { backgroundColor, color: readable(backgroundColor) } : undefined;
}
/** Words in an ink of the file's own. A highlight on them has it too, in the ink's own shade. */
export const inked = (value: string) => ({ color: inkOn(value, "inherit"), "--or-ink": color(value, "initial", true) });
/** A highlight of the file's own under words. */
export function highlit(value: unknown) {
  const look = filled(value);
  return look && { ...look, color: `var(--or-ink, ${look.color})` };
}

import type { Box, Color, Gradient, Point, Shadow } from "./scene.js";

// What a page has worked out for an element, as numbers.
export const px = (value: string) => parseFloat(value) || 0;
/** Pixels, percents of `whole` and sums of both. */
export function length(value: string, whole: number) {
  let sum = 0;
  for (const [, sign, n, unit] of value.matchAll(/([+-] )?(-?[\d.]+(?:e-?\d+)?)(%|px)/g))
    sum += (sign === "- " ? -1 : 1) * Number(n) * (unit === "%" ? whole / 100 : 1);
  return sum;
}
/** Parts between commas, or another sign, that are outside any brackets. */
export function split(value: string, sign = ",") {
  const parts = [""];
  let depth = 0;
  for (const c of value) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === sign && !depth) parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

let pen: CanvasRenderingContext2D | undefined;
export const drawingPen = () =>
  (pen ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D);

const colors = new Map<string, Color>();
/** Any color CSS can name. */
export function color(value: string): Color {
  let known = colors.get(value);
  if (!known) {
    let parts = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/
      .exec(value)
      ?.slice(1)
      .map((n) => Number(n ?? 1));
    if (!parts) {
      const at = drawingPen();
      at.clearRect(0, 0, 1, 1);
      at.fillStyle = "#000";
      at.fillStyle = value;
      at.fillRect(0, 0, 1, 1);
      parts = [...at.getImageData(0, 0, 1, 1).data];
      parts[3] /= 255;
    }
    known = { hex: hex(parts), alpha: parts[3] };
    colors.set(value, known);
  }
  return known;
}
const hex = (parts: number[]) =>
  parts
    .slice(0, 3)
    .map((n) => Math.round(n).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
const channels = ({ hex }: Color) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));

export const mix = (a: Color, b: Color, t: number): Color => {
  const to = channels(b);
  return { hex: hex(channels(a).map((n, i) => n + (to[i] - n) * t)), alpha: a.alpha + (b.alpha - a.alpha) * t };
};
/** A color seen through another. */
export const over = (base: Color, top: Color): Color =>
  base.alpha < 1 ? (top.alpha ? top : base) : { ...mix(base, { ...top, alpha: 1 }, top.alpha), alpha: 1 };
export const fade = (paint: Color, alpha: number): Color =>
  alpha === 1 ? paint : { hex: paint.hex, alpha: paint.alpha * alpha };

const COLOR = /^((?:rgb|hsl|hwb|ok|lab|lch|color)[\w-]*\((?:[^()]|\([^()]*\))*\))\s*(.*)$/;

/** A gradient over a box, or undefined for a kind that a shape can't have. */
export function gradient(value: string, { w, h }: Pick<Box, "w" | "h">): Gradient | undefined {
  const [, kind, list] = /^(linear|radial)-gradient\((.*)\)$/s.exec(value) ?? [];
  if (!kind || !w || !h) return;
  const parts = split(list);
  const lead = COLOR.test(parts[0]) ? "" : parts.shift()!;
  let angle: number | undefined;
  let center: Point | undefined;
  let size: number;
  let share = 1;
  if (kind === "linear") {
    const degrees = /(-?[\d.]+)deg/.exec(lead);
    const x = /left/.test(lead) ? -1 : /right/.test(lead) ? 1 : 0;
    const y = /top/.test(lead) ? -1 : /bottom/.test(lead) || !x ? 1 : 0;
    // Toward a corner, the middle color runs through the two corners beside it.
    const a = degrees ? ((Number(degrees[1]) - 90) * Math.PI) / 180 : Math.atan2(x ? y * w : y, y ? x * h : x);
    angle = ((((a * 180) / Math.PI) % 360) + 360) % 360;
    size = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a));
  } else {
    const [shape, at = ""] = lead.split(/(?:^|\s)at\s/);
    const [x = "50%", y = "50%"] = at.trim().split(" ").filter(Boolean);
    const [cx, cy] = [length(x, w), length(y, h)];
    const far = [Math.max(cx, w - cx), Math.max(cy, h - cy)];
    const near = [Math.min(Math.abs(cx), Math.abs(w - cx)), Math.min(Math.abs(cy), Math.abs(h - cy))];
    const given = shape.match(/[\d.]+(?:px|%)/g);
    const round = /circle/.test(shape) || given?.length === 1;
    const sides = /closest/.test(shape) ? near : far;
    const ends = given
      ? [length(given[0], w), length(given[1] ?? given[0], h)]
      : /side/.test(shape)
        ? round
          ? Array(2).fill(/closest/.test(shape) ? Math.min(...near) : Math.max(...far))
          : sides
        : round
          ? Array(2).fill(Math.hypot(sides[0], sides[1]))
          : sides.map((n) => n * Math.SQRT2);
    size = (ends[0] + ends[1]) / 2;
    share = size / Math.hypot(far[0], far[1]);
    center = [cx / w, cy / h];
  }
  const stops: { at?: number; color: Color }[] = [];
  for (const part of parts) {
    const [, paint, places] = COLOR.exec(part) ?? [];
    if (!paint) continue;
    for (const place of places ? split(places, " ") : [""])
      stops.push({ color: color(paint), at: place ? length(place, size) / (size || 1) : undefined });
  }
  if (stops.length < 2) return;
  stops[0].at ??= 0;
  stops[stops.length - 1].at ??= 1;
  for (let i = 1; i < stops.length; i++) {
    const next = stops.findIndex((stop, j) => j >= i && stop.at !== undefined);
    const from = stops[i - 1].at!;
    stops[i].at = Math.max(from, stops[i].at ?? from + (stops[next].at! - from) / (next - i + 1));
  }
  const placed = stops.map(({ at, color }, i): [number, Color] => {
    // What fades out does so in the color beside it, not by way of black.
    const beside = (stops[i - 1]?.color.alpha ? stops[i - 1] : stops[i + 1])?.color ?? color;
    return [at! * share, color.alpha ? color : { hex: beside.hex, alpha: 0 }];
  });
  return { stops: within(placed), angle, center };
}
/** Stops from 0 to 1, with those beyond cut off where they'd be there. */
function within(stops: [number, Color][]) {
  const colorAt = (at: number) => {
    const i = stops.findIndex(([place]) => place >= at);
    if (i < 0) return stops[stops.length - 1][1];
    if (!i) return stops[0][1];
    const [from, a] = stops[i - 1];
    const [to, b] = stops[i];
    return mix(a, b, to > from ? (at - from) / (to - from) : 1);
  };
  return [
    [0, colorAt(0)] as [number, Color],
    ...stops.filter(([at]) => at > 0.0005 && at < 0.9995),
    [1, colorAt(1)] as [number, Color],
  ];
}

export function shadows(value: string): (Shadow & { spread: number })[] {
  return split(value).flatMap((one) => {
    const [, paint, places] = COLOR.exec(one) ?? [];
    if (!paint || /inset/.test(places) || !color(paint).alpha) return [];
    const [x, y, blur, spread = 0] = places.split(" ").map(px);
    return [{ x, y, blur, spread, color: color(paint) }];
  });
}

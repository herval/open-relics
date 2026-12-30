// A whiteboard's pictures in its frame: how large each is of itself, and one that a person puts on the board, made small
// enough to keep.

import { fetched, forget } from "../files.js";
import { ask } from "../page.js";

export interface Size {
  w: number;
  h: number;
}
const TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"];
const MOST = 10 * 1024 * 1024; // bytes

// By `src`: what the browser shows it from and its size, null when it isn't there, or those to tell once that's known.
const known = new Map<string, ({ url: string } & Size) | null | Set<(src: string) => void>>();
const isData = (src: string): boolean => /^data:/i.test(src);
export const pictureUrl = (src: string): string => {
  const had = known.get(src);
  return had && !(had instanceof Set) ? had.url : isData(src) ? src : "";
};
// How large it is, "lost" when it isn't there, or null until it's known: `then` hears of it.
export function pictureSize(src: string, then: (src: string) => void): Size | "lost" | null {
  const had = known.get(src);
  if (had instanceof Set) had.add(then);
  if (had !== undefined) return had instanceof Set ? null : had || "lost";
  const tell = new Set([then]);
  known.set(src, tell);
  void look(src).then((found) => {
    if (known.get(src) !== tell) return;
    known.set(src, found);
    for (const f of tell) f(src);
  });
  return null;
}
async function look(src: string): Promise<({ url: string } & Size) | null> {
  const url = await fetched(src);
  const img = url && (await opened(url).catch(() => null));
  return url && img ? { url, ...sizeOf(img) } : null;
}
// They're others now.
export function forgetPictures(refs: readonly string[]): void {
  forget(refs);
  for (const ref of refs) known.delete(ref);
}

const opened = (url: string) =>
  new Promise<HTMLImageElement>((done, failed) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = failed;
    img.src = url;
  });
const sizeOf = (img: HTMLImageElement): Size => ({ w: img.naturalWidth || 300, h: img.naturalHeight || 200 });

// A drawing's lines in the board's own ink, whichever theme it's in: an SVG that says currentColor, for light and for dark.
const drawn = new Map<string, [light: string, dark: string] | null>();
export function inInk(src: string): [light: string, dark: string] | null {
  if (!/^data:image\/svg\+xml/i.test(src)) return null;
  let both = drawn.get(src);
  if (both === undefined) {
    const at = src.indexOf(",");
    let svg = "";
    try {
      svg = /;base64$/i.test(src.slice(0, at))
        ? new TextDecoder().decode(Uint8Array.from(atob(src.slice(at + 1)), (c) => c.charCodeAt(0)))
        : decodeURIComponent(src.slice(at + 1));
    } catch {}
    const as = (color: string) => `data:image/svg+xml,${encodeURIComponent(svg.replace(/currentColor/gi, color))}`;
    both = /currentColor/i.test(svg) ? [as("#243336"), as("#e8eaee")] : null;
    if (drawn.size > 400) drawn.clear();
    drawn.set(src, both);
  }
  return both;
}

/* ---------- one a person gives it ---------- */

const SIDE = 2400; // px: the longest side one is kept at
const LIGHT = 1024 * 1024; // under this it's kept as it came
export const isImage = (f: File): boolean =>
  /^image\//.test(f.type) || /\.(png|jpe?g|gif|webp|svg|heic|avif)$/i.test(f.name);

// Put among the package's files, as it came or smaller. -> what an element names it by, what it's of, and how large it is.
export async function taken(file: File): Promise<{ src: string; type: string } & Size> {
  const url = URL.createObjectURL(file);
  try {
    const img = await opened(url).catch(() => {
      throw new Error(`This browser can't open ${file.name || "that picture"}.`);
    });
    const size = sizeOf(img);
    const kept = await small(file, img, size);
    return { src: await ask<string>("picture", kept), type: kept.type, ...size };
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function small(file: File, img: HTMLImageElement, { w, h }: Size): Promise<Blob> {
  const over = () => new Error(`${file.name || "That picture"} is over ${MOST / 1024 / 1024} MB.`);
  const kept = TYPES.includes(file.type);
  // One that moves or is drawn in lines is only ever itself.
  const itself = file.type === "image/gif" || file.type === "image/svg+xml";
  if (itself && file.size > MOST) throw over();
  if (kept && (itself || (file.size <= LIGHT && Math.max(w, h) <= SIDE))) return file;
  const k = Math.min(1, SIDE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const as = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.86));
  // A browser that doesn't write WebP gives a PNG, which is kept where it's small.
  const webp = await as("image/webp");
  const best =
    webp?.type === "image/webp" || (webp && webp.size <= LIGHT)
      ? webp
      : file.type === "image/png"
        ? webp
        : await as("image/jpeg");
  if (!best || best.size > MOST) throw over();
  return kept && k === 1 && file.size <= best.size ? file : best;
}

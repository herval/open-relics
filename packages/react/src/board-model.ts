import { hasBox, LINE, plain, type ArrowEl, type El } from "./board.js";
import type { Rect } from "./board-route.js";
import { jsonObject } from "./files.js";

export function readBoard(source: string) {
  const raw = jsonObject(source);
  if (
    raw.v !== 1 ||
    (raw.order !== undefined && (!Array.isArray(raw.order) || !raw.order.every((id) => typeof id === "string")))
  )
    throw Error("Invalid board.");
  return raw;
}

// About how wide a line is, as only the browser that draws it can tell: a Chinese letter is about twice as wide as others.
const wide = (line: string, size: number) =>
  [...line].reduce((sum, letter) => sum + (letter >= "\u2e80" ? 1 : 0.55), 0) * size;
const high = (words: string, size: number, room: number) =>
  words
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(wide(line, size) / Math.max(size, room))) * size * LINE, 0);
/**
 * The room an element takes. Free words and tables are as large as what they say, so of those it's a guess until a browser
 * has drawn them (whiteboard.tsx).
 */
export function boxOf(el: Exclude<El, ArrowEl>): Rect {
  const { x, y } = el;
  if (hasBox(el)) return { x, y, w: el.w, h: el.h };
  if (el.type === "text") {
    const words = plain(el.text || el.hint);
    const w = el.wrap || Math.max(el.size, ...words.split("\n").map((line) => wide(line, el.size)));
    return { x, y, w, h: high(words, el.size, w) };
  }
  const row = (cells: Record<string, string>) =>
    16 + Math.max(...el.cols.map(({ id, w }) => high(plain(cells[id]), el.size, w - 24)));
  return {
    x,
    y,
    w: el.cols.reduce((sum, col) => sum + col.w, 0),
    h: el.rows.reduce((sum, { cells }) => sum + row(cells), 0),
  };
}

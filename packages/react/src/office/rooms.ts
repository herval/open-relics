import { length, px } from "./css.js";

/** Where lines of text run, from left to right: a box, one of its columns, what's left beside a picture that floats. */
export type Room = [left: number, right: number];

export const inset = (style: CSSStyleDeclaration, side: "Left" | "Right" | "Top" | "Bottom") =>
  px(style[`border${side}Width`]) + px(style[`padding${side}`]);

/** The boxes of an element that's cut between the columns around it, or its only one. */
export function piecesOf(el: Element, style: CSSStyleDeclaration): DOMRect[] {
  const pieces = /^(?:block|flow-root|list-item|flex|grid)$/.test(style.display) ? [...el.getClientRects()] : [];
  return pieces.length > 1 ? pieces : [el.getBoundingClientRect()];
}

/** The columns of an element's own that its content fills. */
export function columnsOf(el: Element, style: CSSStyleDeclaration, scale: number): Room[] {
  const { columnCount: count, columnWidth: least, columnGap: said } = style;
  if ((count === "auto" && least === "auto") || !/^(?:.*block|flow-root|list-item|table-cell)$/.test(style.display))
    return [];
  const box = el.getBoundingClientRect();
  const [left, right] = [box.left + inset(style, "Left") * scale, box.right - inset(style, "Right") * scale];
  const gap = said.includes("%") ? length(said, right - left) : px(said === "normal" ? style.fontSize : said) * scale;
  const fit = least === "auto" ? 100 : Math.floor((right - left + gap) / (px(least) * scale + gap || 1) + 0.001);
  const step = (right - left + gap) / Math.min(100, Math.max(1, fit), count === "auto" ? 100 : Number(count));
  if (step - gap < 1) return [];
  // There are more of them than it asked for when its height is given and its content is longer.
  const content = document.createRange();
  content.selectNodeContents(el);
  const all = content.getBoundingClientRect();
  const rtl = style.direction === "rtl";
  const filled = Math.ceil(((rtl ? right - all.left : all.right - left) + gap) / step - 0.01);
  return Array.from({ length: Math.min(100, Math.max(1, filled)) }, (_, i): Room => {
    const from = rtl ? right - (i + 1) * step + gap : left + i * step;
    return [from, from + step - gap];
  });
}

/** Where the lines of an element's own text run. */
export function roomsOf(el: Element, style: CSSStyleDeclaration, scale: number): Room[] {
  const pieces = piecesOf(el, style);
  const columns = pieces.length > 1 ? [] : columnsOf(el, style, scale);
  if (columns.length) return columns;
  return pieces.map(({ left, right }) => [left + inset(style, "Left") * scale, right - inset(style, "Right") * scale]);
}

/** What a line has of a room, beside what floats there. */
export function beside([left, right]: Room, line: DOMRect, lead: number, floats: Element[], scale: number): Room {
  for (const el of floats) {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const margin = (side: "Left" | "Right" | "Top" | "Bottom") => px(style[`margin${side}`]) * scale;
    if (box.top - margin("Top") > line.bottom + lead - 1 || box.bottom + margin("Bottom") < line.top - lead + 1)
      continue;
    if (box.right <= line.left + 1) left = Math.max(left, box.right + margin("Right"));
    else if (box.left >= line.right - 1) right = Math.min(right, box.left - margin("Left"));
  }
  return [left, right];
}

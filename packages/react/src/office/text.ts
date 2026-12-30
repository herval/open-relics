import { color, drawingPen, fade, gradient, px, shadows } from "./css.js";
import { beside, roomsOf, type Room } from "./rooms.js";
import type { Body, Box, Bullet, Geometry, Paint, Paragraph, Run } from "./scene.js";

/** How things are drawn besides their own CSS: seen through what's around them, larger or smaller, at some click. */
export type Look = { alpha: number; scale: number; enter?: number; leave?: number };
/** A paragraph and where the page has it, which is what decides who it shares a text box with. */
export type Laid = Paragraph & {
  block: Element;
  level: number;
  top: number;
  bottom: number;
  lines: number;
  /** What a line of it takes at PowerPoint's own spacing. */
  natural: number;
  /** The left, the center or the right of its text, whichever stays in place as the text changes. */
  edge: number;
  room: Room;
  /** The widths between which its lines break where they do in the page. */
  least: number;
  most: number;
};
type Piece = { node: Text; el: Element; from: number; to?: number } | "break";
type Row = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Where its letters stand, and the size of the largest. */
  base: number;
  size: number;
  first: number;
  hard: boolean;
};

// PowerPoint gives a line 1.2 times the size of its letters, whatever their font, and ends it this far under where they
// stand. Any more or less room than that goes above the line, the first one's too.
export const LINE = 1.2;
export const UNDER = 0.21;
const metrics = new Map<string, { up: number; down: number; space: number }>();
/** How far a font reaches above and below where its letters stand, and how wide its space is, for a pixel of its size. */
export function reach(style: CSSStyleDeclaration) {
  const face = `${style.fontStyle} ${style.fontWeight} 100px ${style.fontFamily}`;
  let known = metrics.get(face);
  if (!known) {
    const pen = drawingPen();
    pen.font = face;
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText("x");
    known = { up: up / 100, down: down / 100, space: pen.measureText(" ").width / 100 };
    metrics.set(face, known);
  }
  return known;
}

export const isText = (node: Node): node is Text => node.nodeType === 3;
export const isElement = (node: Node): node is Element => node.nodeType === 1;
export const afloat = (style: CSSStyleDeclaration) => /^(?:absolute|fixed)$/.test(style.position);
const sum = (list: number[]) => list.reduce((all, n) => all + n, 0);
const isBold = (style: CSSStyleDeclaration) => Number(style.fontWeight) >= 600;
const unquoted = (family: string) => family.replace(/^"|"$/g, "");

const signs: Record<string, string> = { circle: "◦", square: "▪", "disclosure-closed": "▸", "disclosure-open": "▾" };
const numbering: Record<string, string> = {
  decimal: "arabicPeriod",
  "decimal-leading-zero": "arabicPeriod",
  "lower-alpha": "alphaLcPeriod",
  "lower-latin": "alphaLcPeriod",
  "upper-alpha": "alphaUcPeriod",
  "upper-latin": "alphaUcPeriod",
  "lower-roman": "romanLcPeriod",
  "upper-roman": "romanUcPeriod",
};

/** The margins that PowerPoint keeps inside a shape that isn't square, so that text stays clear of its corners. */
function margins({ w, h, geometry }: Box & { geometry: Geometry }): [across: number, down: number] {
  if ("path" in geometry) return [0, 0];
  if (geometry.preset === "ellipse") return [w * 0.1464, h * 0.1464];
  if (geometry.preset === "diamond") return [w / 4, h / 4];
  const corner = geometry.preset === "roundRect" ? geometry.adjust![0] * Math.min(w, h) * 0.2929 : 0;
  return [corner, corner];
}

/** `isPart` says what in a line of text is drawn on its own: a picture, a pill. `floats` is what text runs around. */
export function createTexts(isPart: (el: Element, style: CSSStyleDeclaration) => boolean, floats: Element[]) {
  const range = document.createRange();

  /** The text of a line that may wrap, as paragraphs around the parts of it that are drawn on their own. */
  function paragraphs(nodes: Node[], block: Element, look: Look): (Laid | Element)[] {
    const apart: Element[] = [];
    const found: (Piece[] | Element)[] = [];
    let open: Piece[] = [];
    const walk = (node: Node) => {
      if (isText(node)) open.push({ node, el: node.parentElement!, from: 0 });
      if (!isElement(node)) return;
      const style = getComputedStyle(node);
      if (style.display === "none") return;
      if (node.localName === "br") open.push("break");
      else if (afloat(style)) apart.push(node);
      else if (isPart(node, style)) {
        found.push(open, node);
        open = [];
      } else node.childNodes.forEach(walk);
    };
    nodes.forEach(walk);
    found.push(open);
    return [
      ...apart,
      ...found.flatMap((part): (Laid | Element)[] => (Array.isArray(part) ? placed(part, block, look) : [part])),
    ];
  }

  /** A paragraph, or its parts when a single text box can't have all of its lines where they are. */
  function placed(pieces: Piece[], block: Element, look: Look): Laid[] {
    const parts = cuts(pieces, block, look);
    const read = (pieces: Piece[], room: Room) => paragraph(pieces, block, look, room) ?? [];
    if (parts.length > 1 && parts.every(({ room }) => room[0] === parts[0].room[0])) {
      // Lines that only end sooner beside something can still break the same in one box.
      const [whole] = [read(pieces, parts.reduce((a, b) => (b.room[1] < a.room[1] ? b : a)).room)].flat();
      if (whole && isLeft(whole) && whole.least + 1 < whole.most) return [whole];
      if (whole?.bullet) delete itemOf(block)!.dataset.orMarked;
    }
    return parts.flatMap(({ pieces, room }) => read(pieces, room));
  }
  /** A paragraph's parts that each have a room of their own: a column, or the lines past what floats beside the first. */
  function cuts(pieces: Piece[], block: Element, look: Look): { pieces: Piece[]; room: Room }[] {
    const style = getComputedStyle(block);
    const rooms = roomsOf(block, style, look.scale);
    const near = floats.filter((el) => !el.contains(block));
    let [column] = rooms;
    if (rooms.length < 2 && !near.length) return [{ pieces, room: column }];
    const parts: { pieces: Piece[]; room: Room }[] = [];
    let last: DOMRect | undefined;
    for (const piece of pieces) {
      let from = 0;
      for (const { index, 0: word } of piece === "break" ? [] : piece.node.data.matchAll(/\S+/g)) {
        const { node } = piece as Exclude<Piece, "break">;
        range.setStart(node, index);
        range.setEnd(node, index + word.length);
        const rects = Array.from(range.getClientRects()).filter((rect) => rect.width);
        const [first] = rects;
        if (!first) continue;
        const middle = (first.left + first.right) / 2;
        const isIn = ([left, right]: Room) => middle > left && middle < right;
        const level = last ? Math.min(first.bottom, last.bottom) - Math.max(first.top, last.top) : 0;
        const apart = last ? Math.max(first.left - last.right, last.left - first.right) : 0;
        last = rects.at(-1);
        // The word after another on its line, even past the end of the column.
        if (level > first.height / 2 && (isIn(column) || apart < first.height * 0.4)) continue;
        column = rooms.find(isIn) ?? column;
        const lead = Math.max(0, (px(style.lineHeight) * look.scale - first.height) / 2);
        const room = beside(column, first, lead, near, look.scale);
        const now = parts.at(-1);
        if (now?.room.every((side, i) => Math.abs(side - room[i]) < 0.5)) continue;
        now?.pieces.push({ ...(piece as Exclude<Piece, "break">), from, to: index });
        parts.push({ pieces: [], room });
        from = index;
      }
      parts.at(-1)?.pieces.push(piece === "break" ? piece : { ...piece, from });
    }
    return parts;
  }

  function paragraph(pieces: Piece[], block: Element, look: Look, room: Room): Laid | undefined {
    const runs: Run[] = [];
    const rows: Row[] = [];
    const stands: { run: Run; row: Row; base: number }[] = [];
    let space = true;
    let hard = true;
    let wraps = false;
    let tab: number | undefined;
    for (const piece of pieces) {
      if (piece === "break") {
        const last = runs.at(-1);
        if (last) last.text = last.text.replace(/ $/, "") + "\n";
        space = hard = true;
        continue;
      }
      const { node, el, from, to } = piece;
      const said = node.data.slice(from, to);
      const style = getComputedStyle(el);
      const size = px(style.fontSize) * look.scale;
      if (style.visibility === "hidden" || !size) continue;
      const kept = /^(?:pre|break-spaces)/.test(style.whiteSpace);
      let words = said.replaceAll("\u00ad", "").replace(kept ? /\r\n?/g : /[ \t\r\n\f]+/g, kept ? "\n" : " ");
      if (style.whiteSpace === "pre-line") words = words.replace(/[ \t]+/g, " ");
      if (space && !kept) words = words.replace(/^ /, "");
      if (!words) continue;
      space = !kept && words.endsWith(" ");
      runs.push(run(words, el, style, block, look));
      if (!/^(?:nowrap|pre)$/.test(style.whiteSpace)) wraps = true;
      const { down: under, space: blank } = reach(style);
      const down = under * size;
      if (words.includes("\t"))
        tab = /px$/.test(style.tabSize) ? px(style.tabSize) * look.scale : Number(style.tabSize) * blank * size;
      let end = 0;
      for (const { index, 0: word } of said.matchAll(/\S+/g)) {
        if (kept && said.slice(end, index).includes("\n")) hard = true;
        end = index + word.length;
        range.setStart(node, from + index);
        range.setEnd(node, from + end);
        for (const rect of range.getClientRects())
          if (rect.width) {
            const row = add(rows, rect, rect.bottom - down, size, hard);
            if (!stands.some((each) => each.run === runs.at(-1)))
              stands.push({ run: runs.at(-1)!, row, base: rect.bottom - down });
            hard = false;
          }
      }
    }
    // Letters that stand higher or lower than the largest of their line, which Office draws at two thirds of their size.
    for (const { run, row, base } of stands)
      if (Math.abs(row.base - base) > run.size * 0.15) {
        run.size = Math.min(row.size, run.size * 1.5);
        run.raise = Math.round(((row.base - base) / run.size) * 100);
      }
    const end = runs.at(-1);
    if (!end || !rows.length) return;
    end.text = end.text.replace(/\s+$/, "");

    const base = getComputedStyle(block);
    const rtl = base.direction === "rtl";
    const said = base.textAlign.replace("-webkit-", "");
    const align = { center: "ctr", justify: "just", right: "r", [rtl ? "start" : "end"]: "r" }[said] ?? "l";
    const left = Math.min(...rows.map((row) => row.left));
    const right = Math.max(...rows.map((row) => row.right));
    const lines = rows.length;
    const natural = LINE * Math.max(...rows.map((row) => row.size));
    const ends = rows.map((row) => row.base + UNDER * row.size);
    const steps = ends.slice(1).map((end, i) => Math.max(1, end - ends[i]));
    // A line without a word in it isn't among the rows, and makes a step twice as long.
    const usual = Math.min(...steps);
    const plain = steps.map((step, i) => LINE * rows[i + 1].size * Math.max(1, Math.round(step / usual)));
    const spacing = lines > 1 ? sum(steps) / sum(plain) : 1;
    // A line takes in the first word of the next one as soon as there's room for it and a space.
    const taken = rows.map((row, i) => {
      if (!i || row.hard || !wraps) return Infinity;
      const before = rows[i - 1];
      return before.right - (align === "l" || align === "just" ? left : before.left) + row.first + natural * 0.2;
    });
    return {
      runs: join(runs.filter((each) => each.text)),
      align: align as Paragraph["align"],
      rtl,
      before: 0,
      left: 0,
      indent: align === "l" ? Math.max(0, rows[0].left - left) : 0,
      spacing,
      tab,
      level: levelOf(block),
      enter: look.enter,
      leave: look.leave,
      ...bullet(block, look, left),
      block,
      top: ends[0] - spacing * LINE * rows[0].size,
      bottom: ends[lines - 1],
      lines,
      natural,
      edge:
        align === "r"
          ? right
          : align === "ctr"
            ? rows.reduce((sum, r) => sum + (r.left + r.right) / 2, 0) / lines
            : left,
      room,
      least: right - left,
      most: Math.min(...taken),
    };
  }
  /** Adds a word to the line it's on, or starts the next one with it. */
  function add(
    rows: Row[],
    { left, right, top, bottom, width }: DOMRect,
    base: number,
    size: number,
    hard: boolean,
  ): Row {
    const last = rows.at(-1);
    const shared = last ? Math.min(bottom, last.bottom) - Math.max(top, last.top) : 0;
    if (last && !hard && shared > Math.min(bottom - top, last.bottom - last.top) / 2) {
      last.left = Math.min(last.left, left);
      last.right = Math.max(last.right, right);
      if (size > last.size) Object.assign(last, { top, bottom, base, size });
      return last;
    }
    const row = { left, right, top, bottom, base, size, first: width, hard };
    rows.push(row);
    return row;
  }

  function run(words: string, el: Element, style: CSSStyleDeclaration, block: Element, look: Look): Run {
    let lines = "";
    let mark: Run["mark"];
    let paint: Paint | undefined;
    let { alpha } = look;
    for (let up = el; ; up = up.parentElement!) {
      const at = getComputedStyle(up);
      lines += at.textDecorationLine;
      if (at.backgroundClip === "text") {
        const { width: w, height: h } = up.getBoundingClientRect();
        paint = gradient(at.backgroundImage, { w, h });
      } else if (up !== block && !mark && color(at.backgroundColor).alpha) mark = color(at.backgroundColor);
      if (up === block || !up.parentElement) break;
      alpha *= Number(at.opacity);
    }
    const fill = color(style.webkitTextFillColor);
    const [shadow] = shadows(style.textShadow);
    const cased = {
      lowercase: () => words.toLowerCase(),
      capitalize: () => words.replace(/(^|[\s-])\p{Ll}/gu, (c) => c.toUpperCase()),
    }[style.textTransform];
    return {
      text: cased?.() ?? words,
      font: unquoted(style.fontFamily),
      size: px(style.fontSize) * look.scale,
      color: paint && fill.alpha < 0.05 ? paint : fade(fill, alpha),
      bold: isBold(style),
      italic: style.fontStyle !== "normal",
      underline: lines.includes("underline"),
      strike: lines.includes("line-through"),
      caps: style.textTransform === "uppercase",
      spacing: px(style.letterSpacing) * look.scale,
      raise: 0,
      mark: mark && fade(mark, alpha),
      shadow: shadow && {
        x: shadow.x * look.scale,
        y: shadow.y * look.scale,
        blur: shadow.blur * look.scale,
        color: fade(shadow.color, alpha),
      },
      href: el.closest("[data-or-href]")?.getAttribute("data-or-href") ?? undefined,
      number: el.localName === "or-number" || undefined,
    };
  }
  const join = (runs: Run[]) =>
    runs.reduce<Run[]>((done, next) => {
      const last = done.at(-1);
      if (last && JSON.stringify({ ...last, text: "" }) === JSON.stringify({ ...next, text: "" }))
        last.text += next.text;
      else done.push(next);
      return done;
    }, []);

  const itemOf = (block: Element) => block.closest<HTMLElement>("li,summary");
  function levelOf(block: Element) {
    let level = -1;
    for (let list = block.closest("ul,ol"); list; list = list.parentElement!.closest("ul,ol")) level++;
    return Math.min(8, Math.max(0, level));
  }
  /** The marker of a list's item, for the first of its paragraphs. */
  function bullet(block: Element, look: Look, left: number): { bullet?: Bullet; indent?: number } {
    const item = itemOf(block);
    const style = item && getComputedStyle(item);
    if (!style || style.display !== "list-item" || style.listStyleType === "none" || item.dataset.orMarked) return {};
    item.dataset.orMarked = "yes";
    const mark = getComputedStyle(item, "::marker");
    const text = (/^"(.*)"$/.exec(mark.content) ?? /^"(.*)"$/.exec(style.listStyleType))?.[1].trim();
    const number = text === undefined ? numbering[style.listStyleType] : undefined;
    const list = Array.from(item.parentElement!.children).filter((each) => each.localName === "li");
    const start =
      (item as HTMLLIElement).value || Number(item.parentElement!.getAttribute("start") ?? 1) + list.indexOf(item);
    const size = px(mark.fontSize) * look.scale;
    const inside = left - item.getBoundingClientRect().left - px(style.paddingLeft) * look.scale;
    return {
      indent: -(inside > 1 ? inside : size * (number ? 0.55 + 0.6 * String(start).length : 1)),
      bullet: {
        text: text ?? signs[style.listStyleType] ?? "•",
        number,
        start,
        color: fade(color(mark.color), look.alpha),
        size,
        font: text === undefined ? undefined : unquoted(mark.fontFamily),
      },
    };
  }

  /** Puts paragraphs that follow each other and line up into one text box, as someone writing in PowerPoint would. */
  function gather(parts: (Laid | Element)[], title?: Element): (Laid[] | Element)[] {
    const boxes: (Laid[] | Element)[] = [];
    let open: Laid[] | undefined;
    for (const part of parts) {
      if (!("runs" in part)) {
        boxes.push(part);
        if (!afloat(getComputedStyle(part))) open = undefined;
      } else if (open && fits(open, part, title)) open.push(part);
      else boxes.push((open = [part]));
    }
    return boxes;
  }
  /** What an item is counted after: the last one of its level and kind of number, past any lists that are in it. */
  function countedAfter(all: Laid[], { level, bullet }: Laid) {
    const last = all.filter((p) => p.level <= level).at(-1);
    return bullet?.number && last?.level === level && last.bullet?.number === bullet.number ? last.bullet : undefined;
  }
  function fits(open: Laid[], next: Laid, title?: Element) {
    const last = open[open.length - 1];
    // Two lists in a row would be counted as one.
    const item = countedAfter(open, next);
    if (item && item.start! + 1 !== next.bullet!.start) return false;
    if (title && title.contains(last.block) !== title.contains(next.block)) return false;
    if (last.align !== next.align || last.rtl !== next.rtl) return false;
    const listed = next.align === "l" && (next.bullet || last.bullet);
    if (Math.abs(next.edge - open[0].edge) > (listed ? next.natural * 5 : 1.5)) return false;
    const gap = next.top - last.bottom;
    if (gap < next.natural * -0.35 || gap > Math.max(last.natural, next.natural) * 1.6) return false;
    const { least, most } = widths([...open, next]);
    return least + 1 < most;
  }
  const isLeft = ({ align }: Laid) => align === "l" || align === "just";
  function widths(all: Laid[]) {
    const from = Math.min(...all.map((p) => p.edge));
    const inset = (p: Laid) => (isLeft(p) ? p.edge - from : 0);
    return {
      from,
      least: Math.max(...all.map((p) => p.least + inset(p))),
      most: Math.min(...all.map((p) => p.most + inset(p))),
    };
  }

  /** A text box for paragraphs that go together: as wide as in the page, give or take what keeps its lines the same. */
  function box(all: Laid[]): { body: Body; at: Box } {
    const { from, least, most } = widths(all);
    const { align, edge: middle } = all[0];
    const edge = isLeft(all[0]) ? from : middle;
    const room = Math.max(
      ...all.map(({ room: [left, right] }) =>
        align === "ctr" ? 2 * Math.min(edge - left, right - edge) : align === "r" ? edge - left : right - edge,
      ),
    );
    const spare = most === Infinity ? least * 0.04 + 6 : (most - least) / 3;
    const w = align === "just" ? room : Math.min(Math.max(room, least + spare), most - spare);
    let late = 0;
    const starts: (number | undefined)[] = [];
    const paragraphs = all.map((p, i): Paragraph => {
      // Items that start at the same number are one list, which PowerPoint counts, also after someone adds to it.
      const last = countedAfter(all.slice(0, i), p);
      if (!last || last.start! + 1 !== p.bullet!.start) starts[p.level] = p.bullet?.start;
      const gap = i ? p.top - all[i - 1].bottom - late : 0;
      // Lines closer together than the font's own: one that's alone can take the difference on itself.
      const tight = gap < 0 && p.lines === 1;
      late = gap < 0 && !tight ? -gap : 0;
      return {
        runs: p.runs,
        align,
        rtl: p.rtl,
        before: Math.max(0, gap),
        left: isLeft(p) ? p.edge - edge : 0,
        indent: p.indent,
        spacing: p.spacing + (tight ? gap / p.natural : 0),
        tab: p.tab,
        level: p.level,
        bullet: p.bullet && { ...p.bullet, start: starts[p.level] },
        enter: p.enter,
        leave: p.leave,
      };
    });
    // Markers hang to the left of the text.
    const hang = Math.max(0, ...paragraphs.map((p) => -p.indent - p.left));
    for (const p of paragraphs) p.left += hang;
    const x = align === "ctr" ? edge - w / 2 : align === "r" ? edge - w : edge - hang;
    const at = { x, y: all[0].top, w: w + hang, h: all[all.length - 1].bottom - all[0].top };
    return { body: { paragraphs, insets: [0, 0, 0, 0], anchor: "t", wrap: true }, at };
  }

  /** The same paragraphs, written in the shape they're in. */
  function within(all: Laid[], shape: Box & { geometry: Geometry }): Body {
    const { body, at } = box(all);
    const right = shape.x + shape.w;
    const bottom = shape.y + shape.h;
    const alone = all.every((p) => p.lines === 1 && !p.bullet);
    const halfway = (p: Laid) =>
      p.align === "ctr" ? p.edge : p.align === "r" ? p.edge - p.least / 2 : p.edge + p.least / 2;
    let sides = [Math.max(0, at.x - shape.x), Math.max(0, right - at.x - at.w)];
    // A line in the middle of a shape stays there as it's edited, however the page got it there.
    if (alone && all.every((p) => Math.abs(halfway(p) - (shape.x + right) / 2) < 1.5)) {
      for (const p of body.paragraphs) p.align = "ctr";
      sides = sides.map(() => Math.min(...sides));
    }
    const above = at.y - shape.y;
    const below = bottom - at.y - at.h;
    const rise = all[0].spacing > 1 ? (all[0].spacing - 1) * all[0].natural : 0;
    // Several lines hang from the top, where the next one's do too.
    const halved = (alone && all.length === 1) || all.every((p) => p.align === "ctr");
    const centered = halved && Math.abs(above + rise - below) < Math.max(4, shape.h * 0.06);
    const [across, down] = margins(shape);
    const wide = shape.w - Math.max(sides[0], across) - Math.max(sides[1], across);
    const tight = wide - Math.max(...all.map((p) => p.least)) < all[0].natural * 0.4;
    return {
      ...body,
      insets: [
        Math.max(0, sides[0] - across),
        centered ? Math.max(0, above - below) : Math.max(0, above - down),
        Math.max(0, sides[1] - across),
        centered ? Math.max(0, below - above) : 0,
      ],
      anchor: centered ? "ctr" : "t",
      wrap: !(alone && tight),
    };
  }
  return { paragraphs, gather, box, within, run };
}
export type Texts = ReturnType<typeof createTexts>;

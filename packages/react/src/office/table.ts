import { px } from "./css.js";
import {
  isColor,
  type Box,
  type Cell,
  type Color,
  type Item,
  type Line,
  type Paint,
  type Paragraph,
  type Placed,
  type Run,
} from "./scene.js";
import type { Laid, Look, Texts } from "./text.js";

type Tools = {
  texts: Texts;
  flow: (el: Element, look: Look) => (Laid | Element)[];
  edgesOf: (style: CSSStyleDeclaration, look: Look) => (Line | undefined)[];
  fills: (el: Element, style: CSSStyleDeclaration, at: Box, look: Look) => (Paint | Placed)[];
};

const blankLine = (run: Run): Paragraph => ({
  runs: [run],
  align: "l",
  rtl: false,
  before: 0,
  left: 0,
  indent: 0,
  spacing: 1,
});
/** A table as PowerPoint's own, and what's in its cells besides text, which is drawn over it. */
export function readTable(table: HTMLTableElement, at: Box, look: Look, { texts, flow, edgesOf, fills }: Tools) {
  const parts: Element[] = table.caption ? [table.caption] : [];
  const rows = Array.from(table.rows).filter((row) => getComputedStyle(row).display === "table-row");
  const grid: (HTMLTableCellElement | undefined)[][] = rows.map(() => []);
  let count = 0;
  rows.forEach((row, y) => {
    let x = 0;
    for (const cell of row.cells) {
      while (grid[y][x]) x++;
      // A merged cell goes no further than one that was there before it.
      let wide = 1;
      while (wide < cell.colSpan && !grid[y][x + wide]) wide++;
      const free = (v: number) => v < rows.length && !grid[v].slice(x, x + wide).some(Boolean);
      let tall = 1;
      while (tall !== cell.rowSpan && free(y + tall)) tall++;
      for (let v = y; v < y + tall; v++) for (let u = x; u < x + wide; u++) grid[v][u] = cell;
      count = Math.max(count, x + 1);
      x += wide;
    }
  });
  if (!count) return { parts };

  const starts = Array.from({ length: count }, (_, x) => {
    const lefts = grid.flatMap((row) => (row[x] && row[x] !== row[x - 1] ? [row[x].getBoundingClientRect().left] : []));
    return lefts.length ? Math.min(...lefts) : NaN;
  });
  const right = Math.max(...rows.map((row) => row.getBoundingClientRect().right));
  // A column that no cell starts in shares what's between its neighbours.
  starts.forEach((left, x) => {
    if (!Number.isNaN(left)) return;
    let next = x;
    while (next < count && Number.isNaN(starts[next])) next++;
    const from = starts[x - 1] ?? at.x;
    starts[x] = from + ((starts[next] ?? right) - from) / (next - x + 1);
  });
  const tops = rows.map((row) => row.getBoundingClientRect().top);
  const bottom = rows[rows.length - 1].getBoundingClientRect().bottom;
  const columns = starts.map((left, x) => Math.max(1, (starts[x + 1] ?? right) - left));
  const heights = tops.map((top, y) => Math.max(1, (tops[y + 1] ?? bottom) - top));

  function read(cell: HTMLTableCellElement, x: number, y: number): Cell {
    const style = getComputedStyle(cell);
    const box = cell.getBoundingClientRect();
    const row = cell.parentElement!;
    const behind = [cell, row, row.parentElement!].map((el) => {
      const [fill] = fills(el, getComputedStyle(el), at, look).reverse();
      return fill && "stops" in fill ? fill.stops[0][1] : fill && isColor(fill) ? fill : undefined;
    });
    const found = flow(cell, look);
    const text = found.filter((part): part is Laid => "runs" in part);
    parts.push(...found.filter((part): part is Element => !("runs" in part)));
    const wide = grid[y].slice(0, count).filter((each) => each === cell).length;
    // A row's own border runs along all its cells, and down the first and the last.
    const shared = edgesOf(getComputedStyle(row), look);
    const reached = [true, x + wide === count, true, x === 0];
    const [up, after, down, before] = edgesOf(style, look).map(
      (edge, i) => edge ?? (reached[i] ? shared[i] : undefined),
    );
    const room = (side: "Left" | "Right" | "Top" | "Bottom") =>
      (px(style[`padding${side}`]) + px(style[`border${side}Width`])) * look.scale;
    const align = { middle: "ctr", bottom: "b" }[style.verticalAlign] ?? "t";
    const laid = text.length ? texts.box(text) : undefined;
    // Its text says how high a row is at least, so there's less room than in the page on the side that doesn't matter.
    const above = laid ? Math.max(0, laid.at.y - box.top) : room("Top");
    const below = laid ? Math.max(0, box.bottom - laid.at.y - laid.at.h) : room("Bottom");
    const tall = grid.slice(y).filter((line) => line[x] === cell).length;
    // One over several rows has none to spare: some programs give all it needs to a single row.
    const least = tall > 1 ? 0 : Math.min(above, below) / 2;
    const [top, foot] = { t: [above, 0], b: [0, below], ctr: [above - below + least, below - above + least] }[align]!;
    return {
      body: {
        paragraphs: laid?.body.paragraphs ?? [blankLine(texts.run("", cell, style, cell, look))],
        insets: [room("Left"), Math.max(0, top), Math.max(0, room("Right") - 4), Math.max(0, foot)],
        anchor: align as Cell["body"]["anchor"],
        wrap: true,
      },
      across: wide,
      down: tall,
      fill: behind.find((fill): fill is Color => !!fill && fill.alpha > 0),
      edges: [before, after, up, down],
    };
  }
  const blank = (): Cell => ({
    body: { paragraphs: [], insets: [0, 0, 0, 0], anchor: "t", wrap: true },
    across: 1,
    down: 1,
    edges: [],
  });
  const cells = grid.map((row, y) =>
    Array.from({ length: count }, (_, x) => {
      const cell = row[x];
      if (!cell) return blank();
      const beside = row[x - 1] === cell;
      const under = grid[y - 1]?.[x] === cell;
      if (beside || under) return beside && under ? "both" : beside ? "across" : "down";
      return read(cell, x, y);
    }),
  );
  const item: Item = {
    kind: "table",
    x: starts[0],
    y: tops[0],
    w: right - starts[0],
    h: bottom - tops[0],
    columns,
    rows: heights,
    cells,
    alt: table.getAttribute("aria-label") ?? undefined,
  };
  return { table: item, parts };
}

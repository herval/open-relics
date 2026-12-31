// What an app is told of a doc's words, to mark some of them: its lines, those that are selected, and which letters a part of
// its Markdown has. No DOM and no React.

import { isCallout, sourceOf, wordsIn, written, type Block, type Doc } from "./blocks.js";
import type { Letters } from "./draw.js";
import { cardOf, find, isHidden, markdownOf, signOf, type Place, type Unseen } from "./edits.js";
import { cellAt, cellsWithin, covered, lettersOf, signsIn, sizeOf, type Cell } from "./table.js";
import { CODE, has, plain, type Names, type Words, type Written } from "./words.js";
import type { DocBlock, DocLine, DocNames, DocPart, DocSource } from "./ways.js";

/** All that has words, in order: a table has a line for each cell that's to be seen. `named`: where the app's names are in some. */
export function linesOf({ blocks }: Doc, names: Names, named?: (words: Words) => readonly Letters[]): DocLine[] {
  const says = (words: Words) => ({ text: words.text, things: words.things, names: named?.(words) ?? [] });
  const quotes = new Set<number>();
  return blocks.flatMap((block): DocLine[] => {
    const { id, item, quote } = block;
    const starts = !!quote && !quotes.has(quote.id);
    for (let q = quote; q; q = q.quote) quotes.add(q.id);
    if (block.kind === "code") return [{ id, kind: "code", lang: block.lang, text: sourceOf(block), things: new Map(), names: [] }];
    if (block.kind === "table") {
      const { rows, columns } = sizeOf(block);
      const hidden = covered(block);
      const cells = Array.from({ length: rows * columns }, (_, i): Cell => [Math.floor(i / columns), i % columns]);
      return cells
        .filter((cell) => !hidden.has(cell.join(",")))
        .map((cell) => {
          const { words } = cellAt(block, ...cell, names)!;
          const signs = names.lists ? signsIn(words) : [];
          return { id, cell, kind: "text", ...says(words), ...(signs.length && { signs: signs.map(({ at }) => at) }) };
        });
    }
    const words = block.kind === "text" ? wordsIn(block, names) : undefined;
    if (!words) return [];
    const sign = starts && !item && isCallout(words.text) ? signOf(words.text) : 0;
    const card = cardOf(block, names)?.href;
    return [{ id, kind: "text", ...says(words), ...(sign && { sign }), ...(card && { card }) }];
  });
}
export const blockFor = (block: Block): DocBlock => ({
  id: block.id,
  kind: block.kind,
  ...(block.kind === "code" && { lang: block.lang }),
  get markdown() {
    return markdownOf([block]).trimEnd();
  },
});
/** What's between two places, line by line: the first of them isn't after the other. Where they're one, that's all there is. */
export function partsOf(doc: Doc, names: Names, from: Place, to: Place, unseen: Unseen): DocPart[] {
  const { blocks } = doc;
  const [i, j] = [find(blocks, from.id), find(blocks, to.id)];
  const some = blocks.slice(i, j + 1).filter((block) => !isHidden(block) && !unseen.has(block.id));
  const cells = new Map(
    some.flatMap((block) =>
      block.kind === "table"
        ? [[block.id, new Set(cellsWithin(block, block === blocks[i] ? from.cell : undefined, block === blocks[j] ? to.cell : undefined).map(String))] as const]
        : [],
    ),
  );
  const isAt = (place: Place, { id, cell }: DocLine) => place.id === id && String(place.cell ?? "") === String(cell ?? "");
  const one = i === j && String(from.cell ?? "") === String(to.cell ?? "");
  return linesOf({ ...doc, blocks: some }, names).flatMap((line) => {
    const { id, cell, text } = line;
    if (cell && (one ? !isAt(from, line) : !cells.get(id)?.has(String(cell)))) return [];
    const [a, b] = [isAt(from, line) ? from.at : 0, isAt(to, line) ? to.at : text.length];
    // Up to the start of a line, none of it is.
    return a < b || one ? [{ id, ...(cell && { cell }), from: a, to: b }] : [];
  });
}
/** The app's names in some words. One is written as it's read, looks the same all along, and isn't code. */
export function namesIn(words: Words | Written, { like, has: is }: DocNames): Letters[] {
  const { text, marks } = words;
  const out: Letters[] = [];
  const all = new RegExp(like.source, like.flags.replace(/[gy]/g, "") + "y");
  const { from, to } = words as Partial<Written>;
  // Whether it's written as this one letter, right after the one before it.
  const asRead = (i: number, first: boolean) => !from || !to || (to[i] - from[i] === 1 && (first || to[i - 1] === from[i]));
  for (let i = text.indexOf("@"); i >= 0; i = text.indexOf("@", i + 1)) {
    if (/[^\s(]/.test(text[i - 1] ?? "")) continue;
    all.lastIndex = i;
    const end = i + (all.exec(text)?.[0].length ?? 0);
    if (end < i + 2 || !is(text.slice(i + 1, end)) || has(marks[i], CODE)) continue;
    let k = i;
    while (k < end && marks[k] === marks[i] && asRead(k, k === i)) k++;
    if (k < end) continue;
    out.push([i, end]);
    i = end - 1;
  }
  return out;
}

/** A doc's Markdown, and which letters of its lines a part of that has. */
export function sourceIn(doc: Doc, names: Names): DocSource {
  let own: { starts: number[]; ends: number[]; at: number[] } | undefined;
  const places = () => {
    const { text, at } = written(doc);
    const starts: number[] = [];
    const ends: number[] = [];
    for (const line of text.split("\n")) {
      starts.push(ends.length ? ends.at(-1)! + 1 : 0);
      ends.push(starts.at(-1)! + line.length);
    }
    return { starts, ends, at };
  };
  const letters = (from: number, to: number): DocPart[] => {
    const { starts, ends, at } = (own ??= places());
    const out: DocPart[] = [];
    // `where`: the place in the Markdown of each letter of what `words` is made of, and of the end of that.
    const add = (id: number, cell: Cell | undefined, words: Words, where: (i: number) => number) => {
      const { from: a, to: b } = words as Partial<Written>;
      let [first, last] = [-1, -1];
      for (let i = 0; i < words.text.length; i++) {
        if (where(a ? a[i] : i) >= to || where(b ? b[i] : i + 1) <= from) continue;
        if (first < 0) first = i;
        last = i + 1;
      }
      if (first >= 0) out.push({ id, ...(cell && { cell }), from: first, to: last });
    };
    doc.blocks.forEach((block, i) => {
      const { id, lines } = block;
      const top = at[i] + (block.kind === "code" && block.open ? 1 : 0);
      if (at[i] < 0 || starts[at[i]] >= to || ends[Math.min(top + lines.length, ends.length) - 1] <= from) return;
      // A line's words are the last of it but for its tail.
      const begin = lines.map(({ text, tail }, k) => ends[top + k] - tail.length - text.length);
      if (block.kind === "table") {
        const { rows, columns } = sizeOf(block);
        for (let r = 0; r < rows; r++)
          for (let c = 0; c < columns; c++) {
            const { words } = cellAt(block, r, c, names)!;
            const letters = lettersOf(block, r, c);
            const [line, plainly] = [begin[r ? r + 1 : 0], letters.length - 1 !== words.source.length];
            add(id, [r, c], plainly ? plain(words.text) : words, (n) => line + letters[Math.min(n, letters.length - 1)]);
          }
        return;
      }
      const words = block.kind === "text" ? wordsIn(block, names) : block.kind === "code" ? plain(sourceOf(block)) : undefined;
      if (!words) return;
      // Where each line of it starts in what it says.
      const froms = [0];
      for (const { text } of lines) froms.push(froms.at(-1)! + text.length + 1);
      let k = 0;
      add(id, undefined, words, (n) => {
        while (k && froms[k] > n) k--;
        while (k < lines.length - 1 && froms[k + 1] <= n) k++;
        return begin[k] + n - froms[k];
      });
    });
    return out;
  };
  return { text: doc.text, letters };
}

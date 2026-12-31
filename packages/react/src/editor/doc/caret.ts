// Where the browser's selection is in a doc, and back: a block, or a cell of its table, and how many letters are before it.
//
// A block's element has its id in data-b, and an element with words to type in has data-w: a cell's row and column, or "".

import { isFiller, lettersIn } from "./draw.js";
import type { Place } from "./edits.js";

export interface Range {
  /** Where it was started from, and where it is now: that may be before it. */
  readonly anchor: Place;
  readonly focus: Place;
}
export const samePlace = (a: Place, b: Place): boolean =>
  a.id === b.id && a.at === b.at && a.cell?.[0] === b.cell?.[0] && a.cell?.[1] === b.cell?.[1];
export const isCaret = ({ anchor, focus }: Range): boolean => samePlace(anchor, focus);

export const elementIn = (node: Node | null): Element | null =>
  node instanceof Element ? node : (node?.parentElement ?? null);
export const blockEl = (root: Element, id: number): HTMLElement | null => root.querySelector(`[data-b="${id}"]`);
/** The words' element at a place. */
export function wordsEl(root: Element, { id, cell }: Pick<Place, "id" | "cell">): HTMLElement | null {
  const el = blockEl(root, id);
  if (!el) return null;
  if (cell) return el.querySelector(`[data-w="${cell.join(",")}"]`);
  return el.dataset.w === "" ? el : el.querySelector('[data-w=""]');
}
export function whoseWords(el: HTMLElement): Pick<Place, "id" | "cell"> | undefined {
  const id = Number(el.closest<HTMLElement>("[data-b]")?.dataset.b);
  if (!id) return undefined;
  const [row, column] = el.dataset.w!.split(",").map(Number);
  return el.dataset.w ? { id, cell: [row, column] } : { id };
}

const lengthOf = (node: Node): number => {
  if (node instanceof Text) return node.data.length;
  const own = lettersIn(node);
  if (own !== undefined) return own.length;
  if (node instanceof HTMLBRElement) return 1;
  let n = 0;
  for (const child of node.childNodes) n += lengthOf(child);
  return n;
};
// How many letters of `el` are before a place that the browser gives.
function before(el: Element, node: Node, offset: number): number {
  let n = 0;
  if (node instanceof Text) n = offset;
  else {
    const kids = [...node.childNodes].slice(0, offset);
    for (const child of kids) n += lengthOf(child);
  }
  for (let at: Node = node; at !== el; at = at.parentNode!) {
    // In something that's one letter, or a name: before it, or after. In what's none, it's at its place.
    if (n && lettersIn(at) !== undefined) n = lettersIn(at)!.length;
    for (let prev = at.previousSibling; prev; prev = prev.previousSibling) n += lengthOf(prev);
  }
  return n;
}
/** The place that the browser's is, or undefined where it's outside. `end`: it's where a selection ends. */
export function placeFrom(root: Element, node: Node, offset: number, end = false): Place | undefined {
  if (!root.contains(node)) return undefined;
  const el = elementIn(node)!;
  const words = el.closest<HTMLElement>("[data-w]");
  if (words && root.contains(words)) {
    const whose = whoseWords(words);
    return whose && { ...whose, at: before(words, node, offset) };
  }
  const block = el.closest<HTMLElement>("[data-b]");
  if (block && root.contains(block)) {
    const inside = block.querySelectorAll<HTMLElement>("[data-w]");
    // Beside its words, or in something that has none.
    if (!inside.length) return { id: Number(block.dataset.b), at: node === block && !offset ? 0 : end ? 1 : 0 };
    const range = document.createRange();
    range.setStart(node, offset);
    const next = [...inside].findIndex((one) => range.comparePoint(one, 0) >= 0);
    // What ends between two cells ends with the one before.
    const n = next < 0 ? inside.length : next;
    const last = end ? n > 0 : n === inside.length;
    const near = inside[last ? n - 1 : n];
    return { ...whoseWords(near)!, at: last ? lengthOf(near) : 0 };
  }
  // Between blocks: at the next one, or where the one before it ends.
  const all = [...root.querySelectorAll<HTMLElement>("[data-b]")];
  const range = document.createRange();
  range.setStart(node, offset);
  const i = all.findIndex((one) => range.comparePoint(one, 0) >= 0);
  const next = i < 0 ? undefined : all[i];
  const prev = i < 0 ? all.at(-1) : all[i - 1];
  return end ? (prev && edgeOf(prev, true)) ?? (next && edgeOf(next, false)) : (next && edgeOf(next, false)) ?? (prev && edgeOf(prev, true));
}
/** The place at a point on the screen, where a line is. */
export function placeAt(root: Element, x: number, y: number): Place | undefined {
  const at = document.caretPositionFromPoint?.(x, y);
  const own = at ? undefined : document.caretRangeFromPoint?.(x, y);
  const [node, offset] = [at?.offsetNode ?? own?.startContainer, at?.offset ?? own?.startOffset ?? 0];
  const line = node && elementIn(node)?.closest("[data-w]");
  return line && root.contains(line) && isAmong(line, node) ? placeFrom(root, node, offset) : undefined;
}
/** The first place in a block, or the last. */
export function edgeOf(block: HTMLElement, last: boolean): Place {
  const id = Number(block.dataset.b);
  const all = block.dataset.w === undefined ? [...block.querySelectorAll<HTMLElement>("[data-w]")] : [block];
  const words = last ? all.at(-1) : all[0];
  if (!words) return { id, at: last ? 1 : 0 };
  return { ...whoseWords(words)!, at: last ? lengthOf(words) : 0 };
}
/** Where the browser has a place: for a block with no words, before it or after. */
export function pointAt(root: Element, place: Place): [node: Node, offset: number] | undefined {
  const words = wordsEl(root, place);
  if (!words) {
    const block = blockEl(root, place.id);
    if (!block?.parentNode) return undefined;
    return [block.parentNode, [...block.parentNode.childNodes].indexOf(block) + (place.at ? 1 : 0)];
  }
  let left = place.at;
  let last: [Node, number] = [words, 0];
  // After the letter before it, so that what's typed goes on as that looks. After a thing, before the next one.
  const walk = (node: Node): [Node, number] | undefined => {
    for (const [i, child] of [...node.childNodes].entries()) {
      if (child instanceof Text) {
        if (left <= child.data.length && (left || !child.data.length || place.at === 0 || lettersIn(last[0]))) return [child, left];
        left -= child.data.length;
        last = [child, child.data.length];
        continue;
      }
      if (isFiller(child) && !(child instanceof HTMLBRElement)) continue;
      if (lettersIn(child) || child instanceof HTMLBRElement) {
        if (!left) return [node, i];
        // There's no place in a name.
        left = Math.max(0, left - lengthOf(child));
        last = [child, 0];
        if (!left && !child.nextSibling) return [node, i + 1];
        continue;
      }
      const found = walk(child);
      if (found) return found;
    }
    return undefined;
  };
  const found = walk(words);
  if (found) return found;
  return last[0] instanceof Text ? last : [words, words.childNodes.length];
}

// What was selected, where the browser says something else of that: it has no place beside a picture at an end of the doc, say.
const meant = new WeakMap<Element, { sel: Range; as: readonly unknown[] }>();
const has = (): readonly unknown[] => {
  const now = document.getSelection();
  return [now?.anchorNode, now?.anchorOffset, now?.focusNode, now?.focusOffset];
};
/** The browser's selection, when it's in a doc. */
export function selectedIn(root: Element): Range | undefined {
  const own = meant.get(root);
  return own && has().every((one, i) => one === own.as[i]) ? own.sel : readIn(root);
}
function readIn(root: Element): Range | undefined {
  const now = document.getSelection();
  if (!now?.anchorNode || !now.focusNode || !root.contains(now.anchorNode) || !root.contains(now.focusNode)) return undefined;
  // Firefox selects a table's cells one by one, each whole.
  const all = Array.from({ length: now.rangeCount }, (_, i) => now.getRangeAt(i));
  if (all.length > 1 && all.every(({ startContainer }) => startContainer instanceof HTMLTableRowElement)) {
    const [first, last] = [all[0], all.at(-1)!];
    const anchor = placeFrom(root, first.startContainer, first.startOffset);
    const focus = placeFrom(root, last.endContainer, last.endOffset, true);
    return anchor && focus && { anchor, focus };
  }
  const back = now.anchorNode === now.focusNode
    ? now.focusOffset < now.anchorOffset
    : !!(now.anchorNode.compareDocumentPosition(now.focusNode) & Node.DOCUMENT_POSITION_PRECEDING);
  const some = !now.isCollapsed;
  const anchor = placeFrom(root, now.anchorNode, now.anchorOffset, some && back);
  const focus = placeFrom(root, now.focusNode, now.focusOffset, some && !back);
  return anchor && focus && { anchor, focus };
}
/** `as`: what that stands for, when there's more than can be selected on the page. */
export function select(root: Element, { anchor, focus }: Range, as: Range = { anchor, focus }): void {
  const [from, to] = [pointAt(root, anchor), pointAt(root, focus)];
  if (!from || !to) return;
  document.getSelection()?.setBaseAndExtent(...from, ...to);
  const is = readIn(root);
  if (is && samePlace(is.anchor, as.anchor) && samePlace(is.focus, as.focus)) meant.delete(root);
  else meant.set(root, { sel: as, as: has() });
}
/** Whether a node is among the words of a line, and not in something that's one letter to them, or none. */
export function isAmong(line: Element, node: Node | null | undefined): boolean {
  for (let at = node ?? null; at; at = at.parentNode) {
    if (at === line) return true;
    if (lettersIn(at) !== undefined && !(at instanceof HTMLBRElement)) return false;
  }
  return false;
}
// Where the browser had it again.
let tried: readonly unknown[] = [];
/** A caret where nothing can be typed goes to the letters next to it: from within a date, and from beside a table's cells. */
export function straightened(root: Element, sel: Range): void {
  const line = isCaret(sel) && wordsEl(root, sel.focus);
  const isOut = () => !!line && !isAmong(line, document.getSelection()?.focusNode);
  const now = has();
  if (!isOut() || now.every((one, i) => one === tried[i])) return;
  select(root, sel);
  tried = isOut() ? now : [];
}
const around = (range: globalThis.Range): DOMRect | undefined => {
  const all = [...range.getClientRects()].filter((r) => r.height);
  if (!all.length) return undefined;
  const [left, top] = [Math.min(...all.map((r) => r.left)), Math.min(...all.map((r) => r.top))];
  const [right, bottom] = [Math.max(...all.map((r) => r.right)), Math.max(...all.map((r) => r.bottom))];
  return new DOMRect(left, top, right - left, bottom - top);
};
/** Where a selection, or a caret, is on the screen: over several lines, as wide as what's in the first. */
export function rectOf(root: Element, { anchor, focus }: Range): DOMRect | undefined {
  const [from, to] = [pointAt(root, anchor), pointAt(root, focus)];
  if (!from || !to) return undefined;
  const range = document.createRange();
  range.setStart(...from);
  range.setEnd(...to);
  if (range.collapsed && !isCaret({ anchor, focus })) {
    range.setStart(...to);
    range.setEnd(...from);
  }
  const first = elementIn(range.startContainer)?.closest("[data-w]");
  const last = elementIn(range.endContainer)?.closest("[data-w]");
  if (first === last) {
    const one = around(range);
    if (one) return one;
  } else if (first) {
    const own = range.cloneRange();
    own.setEnd(first, first.childNodes.length);
    const top = around(own) ?? first.getBoundingClientRect();
    const { bottom } = (last ?? first).getBoundingClientRect();
    return new DOMRect(top.left, top.top, top.width, bottom - top.top);
  }
  // A caret in a line with nothing in it has no place of its own.
  const el = wordsEl(root, focus) ?? blockEl(root, focus.id);
  return el?.getBoundingClientRect();
}

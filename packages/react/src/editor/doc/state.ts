// A doc while it's edited: what's selected in it, what the browser makes of its words as somebody types, and what's done to
// it. The browser types and deletes in a line by itself, as only it can: with the system's own keyboards, spelling and
// dictation. What it made of the line is read from the page and written in the Markdown. All else it's kept from doing, and
// is done to the Markdown (edits.ts), which the page then shows (view.tsx).

import type { Host } from "../../registry.js";
import { composes, keyOf } from "../keys.js";
import type { Linked } from "../view/link.js";
import { changed, read, sourceOf, type Block, type Doc } from "./blocks.js";
import { blockEl, edgeOf, isAmong, isCaret, placeFrom, rectOf, samePlace, select, selectedIn, straightened, whoseWords, wordsEl, type Range } from "./caret.js";
import { draw, NOTHING, saidIn, type Letters, type Peopled, type Shown } from "./draw.js";
import * as edits from "./edits.js";
import { find, inOrder, isHidden, isPicture, type Edit, type Place } from "./edits.js";
import { partsOf } from "./lines.js";
import { cellsOf, copied, filesIn, OWN, pasted } from "./paste.js";
import { addRow, beside, cellIn, filled, readsCell, signsIn, sizeOf, type Sign } from "./table.js";
import { SOUND, VIDEO } from "../../paths.js";
import type { DocMark, DocName, DocSelection, DocWays } from "./ways.js";
import {
  alike,
  between,
  CODE,
  EM,
  has,
  joined,
  marked,
  NONE,
  part,
  placeAfter,
  placeIn,
  plain,
  sameWords,
  STRONG,
  STRUCK,
  markOf,
  typed,
  type Mark,
  type Names,
  type Words,
} from "./words.js";

export const UNDERLINED = markOf({ t: "u" });
/** What's over the page, and what it's about. */
export type Open =
  // What there is to add, after a /, or the app's names, after an @.
  | { is: "add" | "name"; id: number; cell?: Place["cell"]; start: number; q: string; active: number }
  | { is: "block"; id: number; by?: Element }
  | { is: "thing"; place: Place; by: HTMLElement }
  | { is: "link" }
  | { is: "color" }
  | { is: "look" | "guide" | "more"; by: Element }
  | { is: "tab"; path: string; by: Element };

const mac = typeof navigator !== "undefined" && /Mac|iP(?:hone|ad|od)/.test(navigator.platform);
const SIGN = { add: "/", name: "@" };
const sameLine = (a: Pick<Place, "id" | "cell">, b: Pick<Place, "id" | "cell">): boolean =>
  a.id === b.id && a.cell?.[0] === b.cell?.[0] && a.cell?.[1] === b.cell?.[1];
// Of a text, to know it by.
function markOfText(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h) ^ text.charCodeAt(i);
  return `${text.length}:${h >>> 0}`;
}
type Spot = { i: number; at: number; cell?: Place["cell"] };
type Line = Pick<Place, "id" | "cell">;
// What code says. A log may have many thousands of letters.
const codes = new WeakMap<Block, Words>();
// How many letters are the same around a place in the one and a place in the other.
function letters(a: string, at: number, b: string, to: number): number {
  let [left, right] = [0, 0];
  while (left < Math.min(at, to, 60) && a[at - 1 - left] === b[to - 1 - left]) left++;
  while (right < Math.min(a.length - at, b.length - to, 60) && a[at + right] === b[to + right]) right++;
  return left + right;
}

export class Editing {
  readonly link: Linked;
  // How the app has the doc read.
  readonly #by: Names;
  host?: Host;
  root: HTMLElement | null = null;
  path = "doc.md";
  doc: Doc;
  /** What its lines name, the same object for as long as that says the same. */
  names: Names;
  /** What's selected in the page, or was when the keyboard went to a menu. Its places are in the words as they're shown. */
  sel: Range | null = null;
  /** What's to be selected once the page shows the doc as it is now, in the doc's words. */
  want: Range | null = null;
  // That's only where it is now: somebody else changed the doc, and the keyboard may be anywhere.
  #quiet = false;
  /** How what's typed next looks, when that's other than what's before it. */
  pending: readonly Mark[] | null = null;
  /** The toggles that are open. */
  readonly unfolded = new Set<number>();
  /** The block whose source is shown, to change it. */
  source: number | null = null;
  open: Open | null = null;
  /** Goes up when the page has to be made anew: the browser did something to it that isn't in the doc. */
  epoch = 0;
  composing = false;
  /** How a thing among the words is shown (view.tsx). */
  dress: (el: HTMLElement, thing: Shown) => void = () => {};
  /** What the app adds. */
  ways?: DocWays;
  /** Nobody can change it: it's only looked at, and what the app adds can be used. */
  still = false;
  /** Where the app's names are in some words, for one that has any. */
  named?: (words: Words) => readonly Letters[];
  readonly #subs = new Set<() => void>();
  readonly #shown = new WeakMap<Element, Words>();
  // What the app marks in a line.
  readonly #marked = new WeakMap<Element, readonly DocMark[]>();
  readonly #dirty = new Set<HTMLElement>();
  readonly #carets = new Map<string, { before?: [Spot, Spot]; after?: [Spot, Spot] }>();
  #damaged = false;
  #watch: MutationObserver | null = null;
  // What the browser is putting in a line, from before it does.
  #data = "";
  #burst = { n: 0, at: 0, of: "" };
  // The line that's typed in, as it was typed: Markdown doesn't say the spaces at its end. `at`: where the caret is to be in
  // it. That's so until the caret goes to another line.
  #typed: { in: Line; words: Words; at?: number } | null = null;
  // The one where a word is put together from several keys, and those that are still to show what somebody else made of them.
  #composed: { el: HTMLElement; in: Line } | null = null;
  readonly #late = new Set<HTMLElement>();
  // A name that was typed letter by letter: it's shown as one once the caret has left it.
  #loose: { el: HTMLElement; at: Letters } | null = null;

  constructor(link: Linked, breaks?: boolean, ways?: DocWays) {
    this.link = link;
    this.ways = ways;
    this.#by = { breaks, card: (href, says) => !!this.ways?.card?.(href, says), lists: ways?.lists };
    this.doc = edits.typable(read(this.#text(), this.#by));
    this.names = this.doc.names;
    link.subscribe(this.#sync);
  }
  #text(): string {
    const { rows } = this.link.live;
    if (!rows.has(this.path)) this.path = "doc.md";
    return String(rows.get(this.path) ?? "");
  }
  // The file is other than what was made of it here: somebody else changed it, or it was undone.
  readonly #sync = (): void => {
    const { path } = this;
    const text = this.#text();
    if (this.path !== path) return this.#show(this.path);
    if (text === this.doc.text) return;
    const was = this.doc;
    const sel = this.want ?? (this.sel && this.exact(this.sel));
    const shown = sel && !this.unseen().has(sel.focus.id);
    this.#set(changed(was, text));
    this.#carry(was);
    if (sel) {
      this.#quiet ||= !this.want;
      this.want = { anchor: this.#carried(sel.anchor, was), focus: this.#carried(sel.focus, was) };
      if (shown) this.#unfold([this.want.focus.id]);
    }
    const { open } = this;
    if (open?.is === "thing") {
      const place = this.#carried(open.place, was);
      this.open = this.wordsAt(place)?.things.has(place.at) ? { ...open, place } : null;
    } else if (open?.is === "add" || open?.is === "name") {
      const { at, ...line } = this.#carried({ id: open.id, cell: open.cell, at: open.start }, was);
      this.open = this.wordsAt(line)?.text[at] === SIGN[open.is] ? { ...open, ...line, start: at } : null;
    } else if (open && "id" in open && find(this.doc.blocks, open.id) < 0) this.open = null;
  };
  // Where a place is now that somebody else changed the doc: by the same letters, and in the same cell of a table.
  #carried(place: Place, was: Doc): Place {
    const { blocks } = this.doc;
    const i = find(blocks, place.id);
    const [a, b] = [was.blocks[find(was.blocks, place.id)], blocks[i]];
    if (!a || a === b) return place;
    const near = edits.nearest(was, this.doc, place);
    if (place.cell) {
      const cell = a.kind === "table" && b?.kind === "table" ? cellIn(a, b, place.cell) : undefined;
      if (!cell) return { id: near.id, at: 0 };
      const [had, has] = [this.wordsAt(place, was), this.wordsAt({ id: place.id, cell })];
      return { ...place, cell, at: had && has ? placeAfter(had, place.at, has) : 0 };
    }
    const had = this.wordsAt(place, was);
    if (!had) return b ? place : near;
    // A line may be two now, or one with that before it. It's in the one that has the letters around it.
    const olds = new Set(was.blocks.map(({ id }) => id));
    const some = b ? [i] : [find(blocks, near.id), find(blocks, near.id) - 1];
    for (const by of b ? [-1, 1] : []) for (let n = i + by; blocks[n] && !olds.has(blocks[n].id); n += by) some.push(n);
    let [best, most] = [near, b ? -1 : Math.min(2, had.text.length)];
    for (const { id } of some.flatMap((n) => blocks[n] ?? [])) {
      const has = this.wordsAt({ id });
      const at = has && placeAfter(had, place.at, has);
      const much = has ? letters(had.text, place.at, has.text, at!) : -1;
      if (much > most) [best, most] = [{ id, at: at! }, much];
    }
    return best;
  }
  // What's typed in a line has the spaces after it that it had, whatever else the line says now.
  #carry(was: Doc): void {
    const { sel } = this;
    const typed = this.#typed;
    this.#typed = null;
    const had = typed && this.wordsAt(typed.in, was);
    if (!had) return;
    const { text } = typed.words;
    const at = typed.at ?? (sel && isCaret(sel) && sameLine(sel.focus, typed.in) ? sel.focus.at : text.length);
    const to = this.#carried({ ...typed.in, at: placeIn(typed.words, at, had) }, was);
    const now = this.wordsAt(to);
    if (!now || !to.cell !== !typed.in.cell) return;
    const [own, end] = [text.trimEnd().length, placeAfter(had, had.text.length, now)];
    const words = had === now ? typed.words : joined(part(now, 0, end), part(typed.words, own), part(now, end));
    this.#typed = { in: to, words, at: at >= own ? end + at - own : placeAfter(typed.words, at, words) };
  }
  // Where a place is among the words of its line once they're others.
  #after(place: Place, was: Doc, now: Doc): number {
    const [a, b] = [this.wordsAt(place, was), this.wordsAt(place, now)];
    return a && b && a !== b ? placeAfter(a, place.at, b) : place.at;
  }
  #set(doc: Doc): void {
    this.doc = edits.typable(doc);
    const says = ({ references, footnotes }: Names) => JSON.stringify([references, footnotes?.refs]);
    if (doc.names !== this.names && says(doc.names) !== says(this.names)) this.names = doc.names;
  }
  /** Another of its tabs. */
  go(path: string): void {
    if (path !== this.path) this.#show(path);
    this.link.tell();
  }
  #show(path: string): void {
    this.path = path;
    this.#set(read(this.#text(), this.#by));
    this.sel = this.want = this.open = this.pending = this.source = null;
    this.epoch++;
  }
  block(id: number): Block | undefined {
    return this.doc.blocks.find((block) => block.id === id);
  }
  /** What a line says, whatever it's in. */
  wordsAt(place: Line, doc = this.doc): Words | undefined {
    const block = doc.blocks.find(({ id }) => id === place.id);
    if (block?.kind !== "code") return edits.wordsAt(doc, place);
    if (!codes.has(block)) codes.set(block, plain(sourceOf(block)));
    return codes.get(block);
  }
  /** The blocks that aren't on the page: they're in a toggle that's shut. */
  unseen(doc = this.doc): Set<number> {
    const out = new Set<number>();
    doc.blocks.forEach((block, i) => {
      if (!block.item?.folds || this.unfolded.has(block.id) || out.has(block.id)) return;
      for (const { id } of doc.blocks.slice(i + 1, edits.endOf(doc.blocks, i))) out.add(id);
    });
    return out;
  }
  // These are to be on the page.
  #unfold(ids: Iterable<number>): void {
    const [{ blocks }, named] = [this.doc, new Set(ids)];
    blocks.forEach((block, i) => {
      if (!block.item?.folds || this.unfolded.has(block.id)) return;
      if (blocks.slice(i + 1, edits.endOf(blocks, i)).some(({ id }) => named.has(id))) this.unfolded.add(block.id);
    });
  }

  /* ---------- what's selected ---------- */

  readonly subscribe = (sub: () => void): (() => void) => {
    this.#subs.add(sub);
    return () => void this.#subs.delete(sub);
  };
  #selected(): void {
    for (const sub of this.#subs) sub();
  }
  /** What's selected, first to last, in the doc's own words. */
  range(sel = this.sel): [from: Place, to: Place] | undefined {
    if (!sel || find(this.doc.blocks, sel.anchor.id) < 0 || find(this.doc.blocks, sel.focus.id) < 0) return undefined;
    const { anchor, focus } = this.exact(sel);
    return inOrder(this.doc, anchor, focus);
  }
  // A line that's typed in may have spaces at its end that the Markdown doesn't say.
  exact({ anchor, focus }: Range): Range {
    const of = (place: Place): Place => {
      const [shown, said] = [this.#shownAt(place), this.wordsAt(place)];
      return !shown || !said || shown.text === said.text ? place : { ...place, at: placeIn(shown, place.at, said) };
    };
    return { anchor: of(anchor), focus: of(focus) };
  }
  #shownAt(place: Place): Words | undefined {
    const el = this.root && wordsEl(this.root, place);
    return el ? saidIn(el) : undefined;
  }
  /** The blocks that are selected, or the one that the caret is in. */
  selected(): Block[] {
    const range = this.range();
    if (!range) return [];
    const [from, to] = range;
    const [i, j] = [find(this.doc.blocks, from.id), find(this.doc.blocks, to.id)];
    // Up to the start of one isn't in it.
    const some = this.doc.blocks.slice(i, j + (j > i && !to.at && !to.cell ? 0 : 1));
    return some.filter((block) => !isHidden(block));
  }
  /** What's selected, as the app is told of it. */
  chosen(): DocSelection | undefined {
    const range = this.range();
    if (!range) return undefined;
    const { doc } = this;
    const unseen = this.unseen();
    return {
      parts: partsOf(doc, this.names, ...range, unseen),
      get markdown() {
        return copied(doc, ...range, unseen).markdown;
      },
    };
  }
  /** One that isn't words, and is selected whole. */
  picked(sel = this.sel): Block | undefined {
    if (!sel || sel.anchor.id !== sel.focus.id || sel.anchor.at === sel.focus.at || sel.anchor.cell) return undefined;
    const block = this.block(sel.anchor.id);
    return block && !this.typesIn(block) ? block : undefined;
  }
  /** Whether it has a line to type in. */
  typesIn(block: Block): boolean {
    return edits.typesIn(block, this.names);
  }
  /** What goes where an address leads, if it's one that leads anywhere. */
  leads(href: string): (() => void) | undefined {
    if (!/^(?:https?:|mailto:)/i.test(href)) return this.ways?.link?.(href);
    return this.host?.openLink && (() => this.host?.openLink?.(href));
  }
  pick(id: number): void {
    this.sel = { anchor: { id, at: 0 }, focus: { id, at: 1 } };
    this.want = this.sel;
    this.link.tell();
  }
  /** The keyboard goes to the doc, where it was. */
  focus(): void {
    if (!this.root) return;
    this.root.focus({ preventScroll: true });
    if (this.sel) select(this.root, this.sel);
  }
  caret(place: Place): void {
    this.want = { anchor: place, focus: place };
    this.link.tell();
  }
  /** The page is there again, and so is the keyboard: where it was, or at the start. */
  resume(): void {
    const start = { id: this.doc.blocks.find((block) => !isHidden(block))!.id, at: 0 };
    this.want ??= this.sel ? this.exact(this.sel) : { anchor: start, focus: start };
    this.#quiet = false;
  }
  /** Where what's selected is on the screen. */
  readonly rect = (): DOMRect | undefined => (this.root && this.sel ? rectOf(this.root, this.sel) : undefined);
  isOn(mark: Mark): boolean {
    const range = this.range();
    if (!range) return false;
    if (this.sel && isCaret(this.sel)) return (this.pending ?? this.#lookAt(range[0])).some((m) => alike(m, mark));
    return edits.looksLike(this.doc, ...range, mark);
  }
  #lookAt(place: Place): readonly Mark[] {
    const words = this.wordsAt(place);
    return words?.marks[place.at - 1] ?? words?.marks[place.at] ?? [];
  }

  /* ---------- what's done ---------- */

  /**
   * The doc is this now. `join`: it's one step to undo with what was done before with the same. Without a place for the
   * caret, that stays with the words it's at. `typed`: how the line with the caret is shown, when Markdown doesn't say all of
   * that, and where the caret is in it.
   */
  do(what: Edit | Doc | undefined, join = "", typed?: { words: Words; at: number }): void {
    if (!what || this.still) return;
    const was = this.doc;
    const range = this.sel && this.exact(this.sel);
    this.#typed = typed && "doc" in what ? { in: what.from, ...typed } : null;
    if ("doc" in what) {
      const { doc, from, to = from } = what;
      this.want = { anchor: edits.nearest(was, doc, from), focus: edits.nearest(was, doc, to) };
    }
    if (!("doc" in what) && range) {
      const kept = (place: Place): Place => ({ ...place, at: this.#after(place, was, what) });
      const there = ({ id }: Place) => find(what.blocks, id) >= 0;
      if (there(range.anchor) && there(range.focus)) this.want = { anchor: kept(range.anchor), focus: kept(range.focus) };
    }
    this.pending = null;
    this.#make("doc" in what ? what.doc : what, range, join);
  }
  // Whether the last thing that was done is one that the file doesn't say.
  #unsaid = false;
  #make(doc: Doc, before: Range | null, join: string): void {
    const was = this.doc;
    this.#set(doc);
    this.#unsaid = doc.text === was.text;
    // What's been on the page doesn't go from there by being in a toggle now.
    if (doc.blocks.some(({ item }) => item?.folds)) {
      const unseen = this.unseen(was);
      this.#unfold(was.blocks.flatMap(({ id }) => (unseen.has(id) ? [] : [id])));
    }
    if (doc.text === was.text) {
      // A space at a line's end isn't in the Markdown yet. Its table is as it was, and isn't drawn again for that.
      const line = this.#typed?.in;
      const [el, words] = line && this.root ? [wordsEl(this.root, line), this.wordsAt(line)] : [];
      if (el && words) this.draw(el, words);
      return this.link.tell();
    }
    if (before) this.#remember(was, "before", before);
    if (this.want) this.#remember(doc, "after", this.want);
    this.link.live.edit({ [this.path]: { put: doc.text } }, join);
  }
  #remember(doc: Doc, when: "before" | "after", { anchor, focus }: Range): void {
    const spot = ({ id, at, cell }: Place): Spot => ({ i: find(doc.blocks, id), at, cell });
    const key = this.path + markOfText(doc.text);
    const had = this.#carets.get(key);
    this.#carets.delete(key);
    this.#carets.set(key, { ...had, [when]: [spot(anchor), spot(focus)] });
    if (this.#carets.size > 600) this.#carets.delete(this.#carets.keys().next().value!);
  }
  undo(): void {
    if (this.still) return;
    // An empty line that was just made isn't in the file yet: it's the last thing that was done.
    const at = this.#unsaid && this.sel && isCaret(this.sel) ? find(this.doc.blocks, this.sel.focus.id) : -1;
    const blocks = this.doc.blocks.filter((_, i) => i !== at);
    if (at > 0 && this.doc.blocks[at].kind === "text" && !sourceOf(this.doc.blocks[at]).trim()) {
      const doc = edits.settled(this.doc, blocks);
      if (doc.text === this.doc.text) {
        const over = blocks[at - 1];
        const place = { id: over.id, at: edits.lengthOf(over, this.names) };
        return this.do({ doc, from: place });
      }
    }
    this.#back(() => this.link.live.undo(), "before");
  }
  redo(): void {
    if (this.still) return;
    this.#back(() => this.link.live.redo(), "after");
  }
  #back(step: () => string[], when: "before" | "after"): void {
    this.sel = this.want = null;
    const was = this.doc;
    const paths = step();
    const path = paths.find((one) => one.endsWith(".md"));
    if (path && path !== this.path) this.#show(path);
    const place = ({ i, at, cell }: Spot): Place => ({ id: this.doc.blocks[i]?.id ?? this.doc.blocks[0].id, at, cell });
    const had = this.#carets.get(this.path + markOfText(this.doc.text))?.[when];
    if (had) this.want = { anchor: place(had[0]), focus: place(had[1]) };
    else {
      const other = this.doc.blocks.find((block, i) => !isHidden(block) && was.blocks[i] !== block) ?? this.doc.blocks[0];
      this.want = { anchor: { id: other.id, at: 0 }, focus: { id: other.id, at: 0 } };
    }
    this.#unfold([this.want.focus.id]);
    this.pending = null;
    this.link.tell();
  }
  // What's selected over several lines, or without a line of its own, goes. -> whether there's a line to type in then.
  #clear(join = ""): boolean {
    const { root } = this;
    const range = this.range();
    const isLine = () => !!root && !!this.sel && sameLine(this.sel.anchor, this.sel.focus) && !!wordsEl(root, this.sel.focus);
    if (range && !isLine()) this.now(() => this.do(edits.put(this.doc, ...range, NONE, this.unseen()), join));
    return isLine();
  }
  /** Words in place of what's selected. */
  type(words: Words, join = ""): void {
    // It's one step to undo.
    const step = join || `put ${++this.#burst.n}`;
    if (!this.#clear(step)) return;
    const { sel, root } = this;
    if (!sel || !root) return;
    const el = wordsEl(root, sel.anchor)!;
    // Among the words as they're shown, with a space at their end.
    const [a, b] = [sel.anchor.at, sel.focus.at].sort((x, y) => x - y);
    const shown = saidIn(el);
    const now = joined(part(shown, 0, a), words, part(shown, b));
    const doc = edits.say(this.doc, sel.anchor, now);
    const caret = a + words.text.length;
    const at = placeIn(now, caret, this.wordsAt(sel.anchor, doc) ?? NONE);
    this.do({ doc, from: { ...sel.anchor, at } }, step, { words: now, at: caret });
  }
  toggle(mark: Mark): void {
    const range = this.range();
    if (!range) return;
    if (!isCaret(this.sel!)) return this.do(edits.look(this.doc, ...range, mark));
    const now = this.pending ?? this.#lookAt(range[0]);
    this.pending = now.some((m) => alike(m, mark)) ? now.filter((m) => !alike(m, mark)) : [...now, mark];
    this.#selected();
  }
  enter(): void {
    const range = this.range();
    if (!range) return;
    let [from, to] = range;
    const block = this.picked();
    if (block) {
      if (block.kind === "raw" || (block.kind === "code" && !/^toc\b/.test(block.lang))) return this.show(block.id);
      return this.do(edits.split(this.doc, { id: block.id, at: 1 }));
    }
    let { doc } = this;
    if (from.cell && sameLine(from, to)) return this.nextCell(1, true);
    if (!isCaret({ anchor: from, focus: to })) ({ doc, from } = edits.cut(doc, from, to, this.unseen()));
    const shut = this.block(from.id)?.kind === "text" && !this.unfolded.has(from.id);
    const edit = edits.split(doc, from, shut);
    if (edit.doc.blocks.find(({ id }) => id === edit.from.id)?.item?.folds) this.unfolded.add(edit.from.id);
    this.do(edit);
  }
  /** On to the next cell, or the one under this. Past the last there's a new row. */
  nextCell(by: 1 | -1, down = false): void {
    const { focus } = this.sel!;
    const block = this.block(focus.id);
    if (block?.kind !== "table" || !focus.cell) return;
    const next = beside(block, focus.cell, by, down);
    const to = (table: typeof block, cell: Place["cell"], doc = this.doc): Edit => {
      const from = { id: table.id, cell, at: 0 };
      return { doc, from, to: { ...from, at: this.wordsAt(from, doc)?.text.length ?? 0 } };
    };
    if (next) return this.do(to(block, next));
    if (by < 0) return;
    const rows = sizeOf(block).rows;
    const table = addRow(block, rows);
    this.do(to(table, [rows, down ? focus.cell[1] : 0], edits.withBlock(this.doc, table)));
  }
  /** -> whether there was something to do. */
  tab(by: 1 | -1): boolean {
    const [from] = this.range() ?? [];
    const block = from && this.block(from.id);
    if (!block) return false;
    if (from.cell) {
      this.nextCell(by);
      return true;
    }
    if (block.kind === "code" && this.sel!.anchor.id === this.sel!.focus.id) {
      if (by > 0) this.type(plain("  "));
      else {
        const text = sourceOf(block);
        const start = text.lastIndexOf("\n", from.at - 1) + 1;
        const n = /^ {0,2}/.exec(text.slice(start))![0].length;
        this.do(edits.cut(this.doc, { ...from, at: start }, { ...from, at: start + n }));
      }
      return true;
    }
    const some = this.selected();
    if (!some.some(({ item, depth }) => item || depth)) return false;
    this.do(edits.indent(this.doc, some.map(({ id }) => id), by));
    return true;
  }
  /** What a block is made of, to change it there. */
  show(id: number | null): void {
    if (this.still) return;
    this.source = id;
    this.open = null;
    this.link.tell();
  }
  over(open: Open | null): void {
    if (open === this.open) return;
    this.open = open;
    this.link.tell();
  }

  /* ---------- the page ---------- */

  /** A line shows these words. `over`: what the app marks in it. `left`: the caret isn't in it any more, whatever `sel` says. */
  draw(el: HTMLElement, words: Words & { readonly people?: readonly Letters[] }, over = this.#marked.get(el) ?? NOTHING, left = false): void {
    this.#marked.set(el, over);
    if (this.composing && (this.#dirty.has(el) || el === this.#composed?.el)) return void this.#late.add(el);
    const typed = this.#typed;
    const line = whoseWords(el);
    const near = (this.want ?? this.sel)?.focus;
    const at = near && line && sameLine(near, line) ? near.at : undefined;
    const own = line && this.block(line.id)?.kind !== "code" ? this.named?.(words) : undefined;
    let shown: Peopled = { ...words, over, ...(own && { people: undefined, names: own }) };
    let caret = at;
    if (typed && line && at !== undefined && sameLine(typed.in, line) && sameWords(typed.words, words)) {
      const { words: now } = typed;
      const to = (at: number) => placeIn(words, at, now);
      const all = (some?: readonly Letters[]) => some?.map(([a, b]): Letters => [to(a), to(b)]);
      shown = {
        ...now,
        people: all(shown.people),
        names: all(shown.names),
        over: over.map((one) => ({ ...one, from: to(one.from), to: to(one.to) })),
      };
      if (this.want) caret = typed.at ?? to(at);
    }
    shown = this.#tight(el, shown, left ? undefined : caret);
    const signs = line?.cell && this.names.lists ? signsIn(shown) : [];
    if (signs.length) shown = { ...shown, signs };
    // All of them hang beside their words, where there's nothing else.
    el.toggleAttribute("data-list", signs.length > 0 && signs.length === shown.text.split("\n").length);
    // What's selected stays so when the app marks other words of the line.
    const { root } = this;
    const now = !this.want && root && line && document.activeElement === root ? selectedIn(root) : undefined;
    const held = now && (sameLine(now.anchor, line!) || sameLine(now.focus, line!)) ? this.exact(now) : null;
    if (draw(el, shown, this.dress) && held) {
      this.want = held;
      this.#quiet = true;
    }
    this.#shown.set(el, shown);
  }
  // Without the name that the caret is in, or at the end of, when that's just being typed: it could go on.
  #tight(el: HTMLElement, shown: Peopled, caret: number | undefined): Peopled {
    if (this.#loose?.el === el) this.#loose = null;
    const { names = [], text } = shown;
    const at = caret === undefined ? undefined : names.find(([a, b]) => caret > a && caret <= b);
    if (!at) return shown;
    const name = text.slice(...at);
    const count = (all: readonly Letters[], text: string) => all.filter((one) => text.slice(...one) === name).length;
    const now = saidIn(el);
    if (count(now.names, now.text) >= count(names, text)) return shown;
    this.#loose = { el, at };
    return { ...shown, names: names.filter((one) => one !== at) };
  }
  #left(now: Range | undefined): void {
    const loose = this.#loose;
    if (!loose || this.composing) return;
    const line = this.root?.contains(loose.el) ? whoseWords(loose.el) : undefined;
    const [from, to] = loose.at;
    if (now && line && sameLine(now.focus, line) && now.focus.at > from && now.focus.at <= to) return;
    this.#loose = null;
    const words = line && this.wordsAt(line);
    if (words) this.draw(loose.el, words, undefined, true);
    if (this.want) this.link.tell();
  }
  /** The page shows the doc as it is now. */
  drawn(): void {
    this.#watch?.takeRecords();
    const { root, want } = this;
    if (root && this.#composed && !root.contains(this.#composed.el)) {
      this.#ended();
      return this.link.tell();
    }
    if (!root || !want || this.composing) return;
    this.want = null;
    const typed = this.#typed;
    const of = (place: Place): Place => {
      const { blocks } = this.doc;
      const el = blockEl(root, place.id);
      // In a toggle that's shut: that's where it is.
      if (!el) {
        const over = blocks.slice(0, find(blocks, place.id)).reverse().find(({ id }) => blockEl(root, id));
        return over ? edgeOf(blockEl(root, over.id)!, true) : edgeOf(root.querySelector<HTMLElement>("[data-b]")!, false);
      }
      // A table has no words but its cells'.
      if (!wordsEl(root, place) && el.querySelector("[data-w]")) return edgeOf(el, place.at > 0);
      const [shown, said] = [this.#shownAt(place), this.wordsAt(place)];
      if (!shown || !said || shown.text === said.text) return place;
      const here = typed?.at !== undefined && sameLine(typed.in, place) && placeIn(typed.words, typed.at, said) === place.at;
      return { ...place, at: here ? typed.at! : placeIn(said, place.at, shown) };
    };
    let sel = { anchor: of(want.anchor), focus: of(want.focus) };
    // The browser would type somewhere else than beside a picture. That's picked instead.
    const { id } = sel.focus;
    if (isCaret(sel) && blockEl(root, id) && !wordsEl(root, sel.focus)) sel = { anchor: { id, at: 0 }, focus: { id, at: 1 } };
    if (typed) typed.at = undefined;
    this.sel = sel;
    const [quiet, active] = [this.#quiet, document.activeElement];
    this.#quiet = false;
    // From nothing, or a button of its own. A field has the keyboard for itself.
    const free = !active || active === document.body || (root.contains(active) && !active.matches("input,textarea,select"));
    if (active === root || (free && !quiet)) {
      if (active !== root) root.focus({ preventScroll: true });
      const [now, is] = [document.getSelection(), selectedIn(root)];
      // A place between two lines isn't in either.
      const inside = (node: Node | null | undefined, place: Place) => wordsEl(root, place)?.contains(node ?? null) ?? true;
      const same = is && samePlace(is.anchor, sel.anchor) && samePlace(is.focus, sel.focus);
      if (!same || !inside(now?.anchorNode, sel.anchor) || !inside(now?.focusNode, sel.focus)) {
        select(root, sel);
        if (!quiet) this.#reveal();
      }
    }
    this.#selected();
  }
  // Where the caret went is on the screen.
  #reveal(): void {
    const { root, sel } = this;
    const el = root && sel && (wordsEl(root, sel.focus) ?? root.querySelector(`[data-b="${sel.focus.id}"]`));
    const at = root && sel && rectOf(root, { anchor: sel.focus, focus: sel.focus });
    if (!el || !at) return;
    const [top, bottom] = [at.top - 72, at.bottom + 24];
    if (top < 0 || bottom > innerHeight) el.scrollIntoView({ block: "nearest" });
  }
  /** Listens to what's done in the page. -> what stops that. */
  listen(root: HTMLElement): () => void {
    this.root = root;
    this.#watch = new MutationObserver((records) => {
      this.#note(records);
      this.flush();
    });
    this.#watch.observe(root, { childList: true, characterData: true, subtree: true });
    const heard: [EventTarget, string, (e: never) => void, boolean?][] = [
      [root, "beforeinput", this.#before],
      [root, "input", this.#input],
      [root, "keydown", this.#key],
      [root, "compositionstart", this.#compose],
      [root, "compositionend", this.#done],
      [root, "copy", this.#copy],
      [root, "cut", this.#copy],
      [root, "paste", this.#paste],
      [root, "dragstart", (e: Event) => e.preventDefault()],
      [root, "dragover", this.#over],
      [root, "drop", this.#drop],
      [root.ownerDocument, "selectionchange", this.#moved],
    ];
    for (const [on, type, run] of heard) on.addEventListener(type, run as EventListener);
    return () => {
      this.#ended();
      for (const [on, type, run] of heard) on.removeEventListener(type, run as EventListener);
      this.#watch?.disconnect();
      this.#watch = null;
      if (this.root === root) this.root = null;
    };
  }
  // The sign of a cell's list that a place is right before, or at the end of.
  #signAt(place: Place, end: boolean): Sign | undefined {
    const el = this.names.lists && place.cell && this.root && wordsEl(this.root, place);
    return el ? signsIn(saidIn(el)).find(({ at }) => at[end ? 1 : 0] === place.at) : undefined;
  }
  /** The item of a cell's list whose words a place is in. */
  #itemAt(place: Place): Sign | undefined {
    const el = this.names.lists && place.cell && this.root && wordsEl(this.root, place);
    const words = el ? saidIn(el) : NONE;
    const sign = signsIn(words).filter(({ at }) => at[1] <= place.at).at(-1);
    return sign && !words.text.slice(sign.at[1], place.at).includes("\n") ? sign : undefined;
  }
  // To where the words of an item start, from the row that they start in: Safari would go to the line over it.
  #toStart(): boolean {
    const { root, sel } = this;
    const sign = sel && isCaret(sel) && this.#itemAt(sel.focus);
    if (!root || !sign) return false;
    const place = { ...sel.focus, at: sign.at[1] };
    const start = { anchor: place, focus: place };
    const [now, then] = [rectOf(root, sel), rectOf(root, start)];
    if (!now || !then || Math.abs(now.top - then.top) > now.height / 2) return false;
    select(root, start);
    return true;
  }
  readonly #moved = (): void => {
    const { root } = this;
    if (!root || this.want) return;
    let now = selectedIn(root);
    // Not from a field that's in it.
    if (now && !this.composing && document.activeElement === root) {
      straightened(root, now);
      // An item starts after its sign: what's typed before that would make it none.
      const sign = isCaret(now) && this.#signAt(now.focus, false);
      if (sign) {
        const place = { ...now.focus, at: sign.at[1] };
        now = { anchor: place, focus: place };
        select(root, now);
      }
    }
    if (!now) return this.#left(now);
    if (this.sel && samePlace(now.anchor, this.sel.anchor) && samePlace(now.focus, this.sel.focus)) return;
    this.sel = now;
    if (!this.composing) this.pending = null;
    const { open } = this;
    if ((open?.is === "add" || open?.is === "name") && (!sameLine(now.focus, open) || now.focus.at <= open.start)) this.over(null);
    if (open?.is === "link" || open?.is === "color") this.over(null);
    this.#left(now);
    this.#selected();
  };
  // The browser changed these. What's in a part of its own, that nobody types in, isn't about the words.
  #note(records: readonly MutationRecord[]): void {
    const { root } = this;
    for (const { target } of records) {
      const el = target instanceof Element ? target : target.parentElement;
      if (!root || !el || !root.contains(el)) {
        // Taken out since, with a line that was in the page.
        if (el?.closest("[data-w]")) this.#damaged = true;
        continue;
      }
      const own = el.closest('[contenteditable="false"]');
      if (own && root.contains(own)) continue;
      const line = el.closest<HTMLElement>("[data-w]");
      if (line && root.contains(line)) this.#dirty.add(line);
      else this.#damaged = true;
    }
  }
  /** What the browser made of the lines that were typed in goes in the doc. */
  flush(): void {
    const { root } = this;
    this.#note(this.#watch?.takeRecords() ?? []);
    if (!root || this.composing) return;
    const lines = [...this.#dirty];
    this.#dirty.clear();
    const data = this.#data;
    if (lines.length) this.#data = "";
    for (const el of lines) if (root.contains(el)) this.#read(el, data);
    if (!this.#damaged) return;
    this.#damaged = false;
    this.epoch++;
    this.want ??= this.sel && this.exact(this.sel);
    this.link.tell();
  }
  #read(el: HTMLElement, data: string, whose: Line | undefined = whoseWords(el)): void {
    const { root } = this;
    const block = whose && this.block(whose.id);
    if (!root || !block) return;
    const shown = this.#shown.get(el) ?? NONE;
    let now: Words = saidIn(el);
    if (block.kind === "code") now = plain(now.text);
    const sel = selectedIn(root);
    let at = sel && isCaret(sel) && sameLine(sel.focus, whose) ? sel.focus.at : undefined;
    const { from, was, now: to } = between(shown, now, at);
    if (from === was && from === to) return;
    // A space that doesn't break is how some browsers have one at the end of a line.
    if (!data.includes("\u00a0") && now.text.slice(from, to).includes("\u00a0"))
      now = { ...now, text: now.text.slice(0, from) + now.text.slice(from, to).replaceAll("\u00a0", " ") + now.text.slice(to) };
    if (this.pending && to > from) now = marked(now, from, to, () => this.pending!);
    this.#shown.set(el, now);
    const said = this.wordsAt(whose) ?? NONE;
    const before = this.sel && this.exact(this.sel);
    if (!root.contains(el)) at = to;
    // Somebody else changed the line meanwhile.
    const other = !sameWords(shown, said);
    if (other) {
      const [a, b] = [placeAfter(shown, from, said), placeAfter(shown, was, said)];
      const moved = (n: number) => {
        if (n < from) return placeAfter(shown, n, said);
        return n > to ? placeAfter(shown, n - to + was, said) - b + a + to - from : a + n - from;
      };
      at = at && moved(at);
      now = joined(part(said, 0, a), part(now, from, to), part(said, b));
    }
    const doc = edits.say(this.doc, whose, now);
    this.sel = sel ?? this.sel;
    // No Markdown says that. The page doesn't either, then.
    if (doc.text === this.doc.text && !sameWords(this.wordsAt(whose, doc) ?? NONE, now)) {
      this.#typed = null;
      this.draw(el, said);
      const back = { ...whose, at: Math.min(from, said.text.length) };
      if (at !== undefined) this.want = { anchor: back, focus: back };
      return this.link.tell();
    }
    const place = (n: number, words = now, in_ = doc): Place => ({
      ...whose,
      at: placeIn(words, n, this.wordsAt(whose, in_) ?? NONE),
    });
    if (at !== undefined) this.want = { anchor: place(at), focus: place(at) };
    const pending = this.pending;
    this.pending = null;
    this.#typed = { in: whose, words: now, at };
    this.#make(doc, before, this.#joins(whose, was > from));
    if (!data || at === undefined || other || block.kind === "code") return this.#offer(whose, at, now, data);
    // One step more, so that undoing it leaves what was typed.
    const short = whose.cell ? undefined : edits.shortcut(this.doc, { ...whose, at }, now);
    if (short) {
      const made = short.doc.blocks.find(({ id }) => id === whose.id);
      if (made?.item?.folds) this.unfolded.add(made.id);
      return this.do(short);
    }
    const reads = block.kind === "table" ? readsCell(this.names) : block.kind === "text" ? edits.readsAs(block, this.names) : undefined;
    const got = reads && typed(now, at, reads);
    if (got) {
      const after = edits.say(this.doc, whose, got.words);
      this.do({ doc: after, from: place(got.at, got.words, after) });
      // What comes next isn't in it any more.
      this.pending = pending ?? now.marks[at - 1] ?? [];
      return;
    }
    this.#offer(whose, at, now, data);
  }
  // What's typed one after another in one line is one step to undo, up to a while that nothing is.
  #joins({ id, cell }: Line, out: boolean): string {
    const of = `${this.path} ${id} ${cell ?? ""} ${out}`;
    const time = Date.now();
    if (of !== this.#burst.of || time - this.#burst.at > 1500) this.#burst.n++;
    this.#burst = { n: this.#burst.n, at: time, of };
    return `${of} ${this.#burst.n}`;
  }
  // After a / that starts a word, what's typed looks for something to put there, and after an @ for one of the app's names.
  #offer(whose: Line, at: number | undefined, now: Words, data: string): void {
    const { open, ways } = this;
    const find = ways?.names?.find;
    if (open?.is === "add" || open?.is === "name") {
      const q = at === undefined ? " " : now.text.slice(open.start + 1, at);
      const gone = !sameLine(open, whose) || now.text[open.start] !== SIGN[open.is] || /^\s|\s\s|\n/.test(q) || q.length > 24;
      this.over(gone ? null : { ...open, q, active: 0 });
      // All of a name and a space is one.
      const all = !gone && open.is === "name" && data === " " ? q.trim().toLowerCase() : "";
      const one = all && ways!.names!.find?.(q, whose).find(({ name, label }) => name.toLowerCase() === all || label.toLowerCase() === all);
      return one ? this.name(one) : undefined;
    }
    if (at === undefined || this.block(whose.id)?.kind === "code" || has(now.marks[at - 1] ?? [], CODE)) return;
    const [before, start] = [now.text[at - 2] ?? " ", { ...whose, start: at - 1, q: "", active: 0 }];
    if (data === "/" && !whose.cell && /\s/.test(before)) this.over({ is: "add", ...start });
    if (data === "@" && find && /[\s(]/.test(before)) this.over({ is: "name", ...start });
  }
  /** One of the app's names goes in place of the @ and what was typed after it, with a space to go on after. */
  name(one: DocName): void {
    const { open, sel } = this;
    this.over(null);
    if (open?.is !== "name" || !sel || !sameLine(sel.focus, open)) return;
    const line: Line = { id: open.id, ...(open.cell && { cell: open.cell }) };
    const words = this.#shownAt(sel.focus) ?? NONE;
    const end = sel.focus.at + (/[ \t]/.test(words.text[sel.focus.at] ?? "") ? 1 : 0);
    this.sel = { anchor: { ...line, at: open.start }, focus: { ...line, at: end } };
    this.type(plain(`@${one.name} `, words.marks[open.start] ?? []));
    this.ways?.names?.picked?.(one, line);
  }

  readonly #before = (e: InputEvent): void => {
    const { root } = this;
    if (!root || e.target !== root) return;
    const how = e.inputType;
    if (/Composition/.test(how) || (this.composing && e.isComposing)) return void (this.#data = "");
    this.#ended();
    this.#data = "";
    this.sel = selectedIn(root) ?? this.sel;
    const { sel } = this;
    if (!sel) return e.preventDefault();
    const target = e.getTargetRanges?.()[0];
    const within = (): { anchor: Place; focus: Place } => {
      if (!target) return { ...sel };
      const some = !target.collapsed;
      const ranges = document.createRange();
      ranges.setStart(target.startContainer, target.startOffset);
      ranges.setEnd(target.endContainer, target.endOffset);
      const anchor = this.#place(ranges.startContainer, ranges.startOffset);
      const focus = this.#place(ranges.endContainer, ranges.endOffset, some);
      return anchor && focus ? { anchor, focus } : { ...sel };
    };
    // What the browser does by itself: something in one line, with nothing in it that isn't letters.
    const native = ({ anchor, focus }: Range): boolean => {
      const el = sameLine(anchor, focus) && wordsEl(root, anchor);
      const now = target ?? document.getSelection()?.getRangeAt(0);
      if (!el || !isAmong(el, now?.startContainer) || !isAmong(el, now?.endContainer)) return false;
      const { things, names } = saidIn(el);
      const [a, b] = [Math.min(anchor.at, focus.at), Math.max(anchor.at, focus.at)];
      for (const at of things.keys()) if (at >= a && at < b) return false;
      return !names.some(([from, to]) => from < b && a < to);
    };
    if (/^insert(?:Text|ReplacementText|Transpose|FromYank|DictationResult)$/.test(how)) {
      const its = within();
      // What it would take out with that is only what's selected, or a word that it writes in another way.
      const over = sameLine(its.anchor, its.focus) && wordsEl(root, its.anchor) && sameLine(sel.anchor, sel.focus) ? its : sel;
      if (native(over) && !this.pending) {
        this.#data = e.data ?? "";
        return;
      }
      e.preventDefault();
      const said = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
      const look = this.pending ?? this.#lookAt(this.range(over)?.[0] ?? over.anchor);
      const pending = this.pending;
      this.sel = over;
      this.type(plain(said, look), this.#joins(over.anchor, false));
      // The first letter of a look of its own is in the page by then, and the browser goes on from it.
      if (pending && !said) this.pending = pending;
      return;
    }
    if (/^delete(?!ByCut|ByDrag)/.test(how)) {
      if (!isCaret(sel)) {
        if (native(sel)) return;
        e.preventDefault();
        return this.#cut();
      }
      const { focus } = sel;
      const el = wordsEl(root, focus);
      const [first, last] = [!focus.at, focus.at >= (el ? saidIn(el).text.length : 1)];
      const back = !/Forward/.test(how);
      // Towards something without words: that's picked first.
      if (!el && !(back ? first : last)) {
        e.preventDefault();
        return this.pick(focus.id);
      }
      if (back ? first : last) {
        e.preventDefault();
        if (!focus.cell) this.#join(focus.id, back);
        return;
      }
      const over = within();
      // Back from an item's words there's its sign, and it's no item then. Nor is it one after the words before it.
      const [own, next] = [back && this.#signAt(focus, true), !back && this.#signAt(over.focus, false)];
      if (own) Object.assign(over, { anchor: { ...focus, at: own.at[0] }, focus });
      if (next) over.focus = { ...over.focus, at: next.at[1] };
      if (native(over)) return;
      e.preventDefault();
      if (sameLine(over.anchor, over.focus)) {
        this.sel = over;
        this.type(NONE);
      }
      return;
    }
    e.preventDefault();
    const does: Record<string, () => void> = {
      insertParagraph: () => {
        // Android's keyboards don't say which key it was.
        const key = new KeyboardEvent("keydown", { key: "Enter" });
        const lists = this.open?.is === "add" || this.open?.is === "name";
        if ((lists && this.keys?.(key)) || (!this.#told && this.#asks(key))) return;
        this.enter();
      },
      insertLineBreak: () => (wordsEl(root, sel.focus) ? this.#line() : this.enter()),
      formatBold: () => this.toggle(STRONG),
      formatItalic: () => this.toggle(EM),
      formatUnderline: () => this.toggle(UNDERLINED),
      formatStrikeThrough: () => this.toggle(STRUCK),
      historyUndo: () => this.undo(),
      historyRedo: () => this.redo(),
    };
    does[how]?.();
  };
  // Another line among the words. In a cell's list that's the next item, and one that says nothing is an item no more.
  #line(): void {
    const { sel } = this;
    const sign = sel && isCaret(sel) && this.#itemAt(sel.focus);
    if (!sign) return this.type(plain("\n"));
    const { text } = this.#shownAt(sel.focus)!;
    const [from, to] = sign.at;
    const end = to + /^[^\n]*/.exec(text.slice(to))![0].length;
    if (!text.slice(to, end).trim()) {
      this.sel = { anchor: { ...sel.focus, at: from }, focus: { ...sel.focus, at: end } };
      return this.type(NONE);
    }
    const next = text.slice(from, to).replace(/\[[xX]\]/, "[ ]").replace(/\d+/, String(Number.parseInt(sign.shows, 10) + 1));
    this.type(plain(`\n${next}`));
  }
  #place(node: Node, offset: number, end = false): Place | undefined {
    return this.root ? placeFrom(this.root, node, offset, end) : undefined;
  }
  // Backspace at the start of a block, or Delete at its end.
  #join(id: number, back: boolean): void {
    const block = this.block(id);
    if (back && block?.kind === "code" && !sourceOf(block)) return this.do(edits.turn(this.doc, [id], "text"));
    const unseen = this.unseen();
    this.do(back ? edits.back(this.doc, id, unseen) : edits.forward(this.doc, id, unseen));
  }
  #cut(): void {
    const range = this.range();
    if (range) this.do(edits.cut(this.doc, ...range, this.unseen()));
  }
  readonly #input = (e: InputEvent): void => {
    if (e.target === this.root && !e.isComposing) this.flush();
  };
  readonly #compose = (e: CompositionEvent): void => {
    const { root } = this;
    if (e.target !== root || !root) return;
    this.sel = selectedIn(root) ?? this.sel;
    // Or the browser would put the lines together its own way.
    this.#clear();
    this.composing = true;
    const el = this.sel && wordsEl(root, this.sel.focus);
    this.#composed = el && { el, in: { id: this.sel!.focus.id, cell: this.sel!.focus.cell } };
  };
  readonly #done = (e: CompositionEvent): void => {
    if (e.target === this.root) this.#ended(e.data);
  };
  // Nobody says so when the word's line isn't there any more, or the page isn't.
  #ended(data = ""): void {
    if (!this.composing) return;
    const line = this.#composed;
    this.composing = false;
    this.#composed = null;
    this.#note(this.#watch?.takeRecords() ?? []);
    if (line && !this.root?.contains(line.el)) {
      this.#dirty.delete(line.el);
      this.#read(line.el, "", line.in);
    }
    this.#data = data;
    this.flush();
    for (const el of this.#late) {
      const whose = this.root?.contains(el) ? whoseWords(el) : undefined;
      const words = whose && this.wordsAt(whose);
      if (!words) continue;
      const { sel } = this;
      const at = sel && isCaret(sel) && sameLine(sel.focus, whose) ? { ...whose, at: placeAfter(saidIn(el), sel.focus.at, words) } : null;
      if (at) this.want ??= { anchor: at, focus: at };
      this.draw(el, words);
    }
    if (this.#late.size) this.link.tell();
    this.#late.clear();
  }
  /** Does something, and has the page show it before anything else happens (view.tsx). */
  now: (run: () => void) => void = (run) => run();

  /* ---------- keys ---------- */

  /** What the menu does with a key, while it's open: whether it took it. */
  keys: ((e: KeyboardEvent) => boolean) | null = null;
  // Whether the app was asked about the last key: the browser has its own word for some of them right after.
  #told = false;
  #asks(e: KeyboardEvent): boolean {
    const selected = this.ways?.onKey && this.chosen();
    return !!selected && this.ways!.onKey!(e, selected);
  }
  readonly #key = (e: KeyboardEvent): void => {
    this.#told = false;
    if (e.target !== this.root || !this.root || composes(e)) return;
    this.#ended();
    // The key may be here before the browser says that the caret moved.
    this.#moved();
    this.sel = selectedIn(this.root) ?? this.sel;
    if (this.keys?.(e) || this.#asks(e) || this.#does(e)) {
      e.preventDefault();
      e.stopPropagation();
    }
    this.#told = true;
  };
  #does(e: KeyboardEvent): boolean {
    // Windows has the right Alt key, which writes other signs, as both.
    const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey && !e.getModifierState("AltGraph");
    const key = keyOf(e);
    const { sel } = this;
    if (this.still) return mod && !e.altKey && !e.shiftKey && key === "a" && this.#all();
    // What's selected goes, whatever the browser would make of it over more than a line.
    if (/^(?:backspace|delete)$/.test(key) && sel && !isCaret(sel) && !(key === "delete" && e.shiftKey)) {
      const picked = this.picked();
      if (picked) this.do(edits.remove(this.doc, [picked.id]));
      else if (sameLine(sel.anchor, sel.focus)) return false;
      else this.#cut();
      return true;
    }
    // Safari says nothing of one at the doc's start, where it has nothing to take out.
    if (key === "backspace" && sel && !sel.focus.at && !sel.focus.cell && this.root && wordsEl(this.root, sel.focus)) {
      this.#join(sel.focus.id, true);
      return true;
    }
    if ((mac ? mod && key === "arrowleft" : key === "home" && !e.ctrlKey) && !e.altKey && !e.shiftKey && this.#toStart()) return true;
    if (mod && !e.altKey) {
      const looks: Record<string, Mark> = { b: STRONG, i: EM, u: UNDERLINED, e: CODE };
      if (!e.shiftKey && Object.hasOwn(looks, key)) this.toggle(looks[key]);
      else if (e.shiftKey && (key === "x" || key === "s")) this.toggle(STRUCK);
      else if (key === "z") e.shiftKey ? this.redo() : this.undo();
      else if (key === "y" && !mac) this.redo();
      else if (key === "k" && !e.shiftKey) this.over({ is: "link" });
      else if (key === "a" && !e.shiftKey) return this.#all();
      else if (key === "enter") this.#leave();
      else if (key === "d" && !e.shiftKey) this.do(edits.duplicate(this.doc, this.selected().map(({ id }) => id)));
      else if (e.shiftKey && (key === "arrowup" || key === "arrowdown")) this.nudge(key === "arrowup" ? -1 : 1);
      else return false;
      return true;
    }
    if (mod && e.altKey && /^Digit[0-3]$/.test(e.code)) {
      const n = e.code.at(-1);
      this.turn(n === "0" ? "text" : (`h${n}` as edits.Shape));
      return true;
    }
    if (mod || e.altKey || e.ctrlKey || e.metaKey) return false;
    if (key === "tab") return this.tab(e.shiftKey ? -1 : 1);
    if (key === "escape" && this.open) {
      this.over(null);
      return true;
    }
    const picked = this.picked();
    if (picked && key === "enter") {
      this.enter();
      return true;
    }
    if (/^arrow/.test(key) && !e.shiftKey && sel && (picked || isCaret(sel))) return this.#arrow(key.slice(5), !!picked);
    return false;
  }
  nudge(by: 1 | -1): void {
    this.do(edits.nudge(this.doc, this.selected().map(({ id }) => id), by));
  }
  turn(to: edits.Shape, ids = this.selected().map(({ id }) => id)): void {
    if (!ids.length) return;
    if (to === "toggle") for (const id of ids) this.unfolded.add(id);
    const doc = edits.turn(this.doc, ids, to);
    if (ids.length > 1) return this.do(doc);
    this.do(...this.spaced(doc, ids[0]));
  }
  /** The caret at the end of a line that was made. After no more than a callout's sign there's a space, to type on. */
  spaced(doc: Doc, id: number): Parameters<Editing["do"]> {
    const words = this.wordsAt({ id }, doc) ?? NONE;
    const edit = { doc, from: { id, at: words.text.length } };
    if (!/^\p{Extended_Pictographic}\ufe0f?$/u.test(words.text)) return [edit];
    const typed = joined(words, plain(" "));
    return [edit, "", { words: typed, at: typed.text.length }];
  }
  // All the words of the line, and then the whole doc.
  #all(): boolean {
    const { root, sel } = this;
    if (!root || !sel) return false;
    const line = sameLine(sel.anchor, sel.focus) ? wordsEl(root, sel.anchor) : null;
    const length = line ? saidIn(line).text.length : 0;
    const whole = !length || (Math.min(sel.anchor.at, sel.focus.at) === 0 && Math.max(sel.anchor.at, sel.focus.at) >= length);
    let on = { anchor: { ...sel.anchor, at: 0 }, focus: { ...sel.focus, at: length } };
    this.sel = on;
    if (whole) {
      // With what a toggle at the end of it doesn't show.
      const all = this.doc.blocks.filter((block) => !isHidden(block));
      const [first, last] = [all[0], all.at(-1)!];
      this.sel = { anchor: { id: first.id, at: 0 }, focus: { id: last.id, at: edits.lengthOf(last, this.names) } };
      // The browser has its words, from the first to the last. Where that's a picture there it wouldn't type.
      const lines = [...root.querySelectorAll<HTMLElement>("[data-w]")];
      on = lines.length
        ? { anchor: edgeOf(lines[0], false), focus: edgeOf(lines.at(-1)!, true) }
        : { anchor: { id: first.id, at: 0 }, focus: { id: first.id, at: 1 } };
    }
    select(root, on, this.sel);
    this.#selected();
    return true;
  }
  // On from a block that Enter only makes longer. In a to-do it's done, or not any more.
  #leave(): void {
    const [from] = this.range() ?? [];
    const block = from && this.block(from.id);
    if (!block) return;
    if (block.item?.done !== undefined) return this.do(edits.check(this.doc, block.id, !block.item.done));
    const line = edits.newText({ depth: block.depth, ...(block.quote && { quote: block.quote }) });
    const blocks = [...this.doc.blocks];
    blocks.splice(find(blocks, block.id) + 1, 0, line);
    this.do({ doc: edits.settled(this.doc, blocks), from: { id: line.id, at: 0 } });
  }
  // From a line's edge to what's beside it, where that has no words for the browser to go to.
  #arrow(to: string, picked: boolean): boolean {
    const { root, sel } = this;
    if (!root || !sel) return false;
    const back = to === "left" || to === "up";
    const el = wordsEl(root, sel.focus);
    const block = root.querySelector<HTMLElement>(`[data-b="${sel.focus.id}"]`);
    if (!block) return false;
    if (!picked && el) {
      const length = saidIn(el).text.length;
      // Before an item's words there's the line over it.
      const start = to === "left" ? this.#signAt(sel.focus, true)?.at[0] : undefined;
      if (start) {
        const place = { ...sel.focus, at: start - 1 };
        this.caret(this.exact({ anchor: place, focus: place }).anchor);
        return true;
      }
      if (to === "left" ? (start ?? sel.focus.at) : to === "right" ? sel.focus.at < length : !this.#atEdge(el, back)) return false;
      const table = sel.focus.cell && this.block(sel.focus.id);
      if (table && table.kind === "table") {
        const next = beside(table, sel.focus.cell!, back ? -1 : 1, to === "up" || to === "down");
        if (next) {
          const place = { id: table.id, cell: next, at: 0 };
          this.caret(back ? { ...place, at: this.wordsAt(place)?.text.length ?? 0 } : place);
          return true;
        }
      }
    }
    const all = [...root.querySelectorAll<HTMLElement>("[data-b]")];
    const next = all[all.indexOf(block) + (back ? -1 : 1)];
    if (!next) {
      // Past the last there's a line to go on in.
      if (back || (el && !picked && this.block(sel.focus.id)?.kind === "text")) return false;
      this.#leave();
      return true;
    }
    const id = Number(next.dataset.b);
    if (!next.querySelector("[data-w]") && next.dataset.w === undefined) {
      this.pick(id);
      return true;
    }
    if (!picked && to !== "left" && to !== "right" && !sel.focus.cell) return false;
    this.caret(edgeOf(next, back));
    return true;
  }
  // Whether the caret is in a line's first row on the screen, or its last.
  #atEdge(el: HTMLElement, first: boolean): boolean {
    const now = document.getSelection();
    const at = now?.rangeCount ? now.getRangeAt(0).cloneRange().getClientRects()[0] : undefined;
    if (!at) return !first || !saidIn(el).text.slice(0, this.sel!.focus.at).includes("\n");
    const own = document.createRange();
    own.selectNodeContents(el);
    const rows = [...own.getClientRects()].filter((r) => r.height);
    if (!rows.length) return true;
    return first ? at.top < Math.min(...rows.map((r) => r.top)) + at.height / 2 : at.bottom > Math.max(...rows.map((r) => r.bottom)) - at.height / 2;
  }

  /* ---------- copied, and put in ---------- */

  readonly #copy = (e: ClipboardEvent): void => {
    if (e.target instanceof Element && e.target.closest("input,textarea")) return;
    if (this.root) this.sel = selectedIn(this.root) ?? this.sel;
    const range = this.range();
    if (!range || !e.clipboardData || (this.sel && isCaret(this.sel))) return;
    e.preventDefault();
    const { markdown, html, text, open } = copied(this.doc, ...range, this.unseen());
    e.clipboardData.setData(OWN, JSON.stringify(open));
    e.clipboardData.setData("text/plain", text);
    e.clipboardData.setData("text/html", html);
    e.clipboardData.setData("text/markdown", markdown);
    if (e.type === "cut") this.#cut();
  };
  readonly #paste = (e: ClipboardEvent): void => {
    if (this.still || (e.target instanceof Element && e.target.closest("input,textarea"))) return;
    e.preventDefault();
    if (this.root) this.sel = selectedIn(this.root) ?? this.sel;
    if (e.clipboardData) this.take(e.clipboardData);
  };
  readonly #over = (e: DragEvent): void => {
    if (!this.still && e.dataTransfer?.types.includes("Files")) e.preventDefault();
  };
  readonly #drop = (e: DragEvent): void => {
    if (this.still) return;
    e.preventDefault();
    const files = filesIn(e.dataTransfer);
    if (!files.length || !this.root) return;
    const block = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.closest("[data-b]"))?.closest<HTMLElement>("[data-b]");
    const place = block ? edgeOf(block, true) : edgeOf([...this.root.querySelectorAll<HTMLElement>("[data-b]")].at(-1)!, true);
    this.sel = { anchor: place, focus: place };
    void this.attach(files);
  };
  /** What's on a clipboard goes in place of what's selected. */
  take(data: DataTransfer): void {
    const range = this.range();
    if (!range) return;
    const files = filesIn(data);
    const [html, text] = [data.getData("text/html"), data.getData("text/plain")];
    if (files.length && !text.trim()) return void this.attach(files);
    const [from, to] = range;
    const block = this.block(from.id);
    if (block?.kind === "code" && this.typesIn(block)) return this.type(plain(text.replace(/\r\n?/g, "\n")));
    const url = /^\s*(https?:\/\/[^\s<>]+)\s*$/.exec(text)?.[1];
    if (url && (!html || !/<(?:p|li|td|h\d)\b/i.test(html))) {
      const { sel } = this;
      if (sel && !isCaret(sel)) return this.do(edits.look(this.doc, from, to, markOf({ t: "link", href: url }), true));
      return this.type(plain(url, [...this.#lookAt(from), markOf({ t: "link", href: url, auto: true })]));
    }
    const cells = from.cell && from.id === to.id ? cellsOf(data, this.#by) : undefined;
    if (cells && block?.kind === "table") {
      const [row, column] = [Math.min(from.cell![0], to.cell![0]), Math.min(from.cell![1], to.cell![1])];
      const doc = edits.withBlock(this.doc, filled(block, [row, column], cells, this.names));
      const last = { id: from.id, cell: [row + cells.length - 1, column + cells.at(-1)!.length - 1] as const };
      return this.do({ doc, from: { ...last, at: this.wordsAt(last, doc)?.text.length ?? 0 } });
    }
    const said = pasted(data);
    if (typeof said === "string") {
      let open: [boolean, boolean] | undefined;
      try {
        open = JSON.parse(data.getData(OWN)) as [boolean, boolean];
      } catch {}
      return this.do(this.#spaced(edits.paste(this.doc, from, to, said, Array.isArray(open) ? open : undefined, this.unseen()), from));
    }
    // Words only: they look as those that they're put among.
    this.type(plain(said.text, this.#lookAt(from)));
  }
  // What was put after the spaces at a line's end, which the doc doesn't say while they're the last there, is after them still.
  #spaced(edit: Edit, from: Place): Edit {
    const { sel } = this;
    const shown = sel && this.#shownAt(from);
    if (!shown) return edit;
    const at = sameLine(sel.anchor, sel.focus) ? Math.min(sel.anchor.at, sel.focus.at) : samePlace(this.exact(sel).anchor, from) ? sel.anchor.at : sel.focus.at;
    const spaces = (text: string) => / *$/.exec(text)![0].length;
    const n = spaces(shown.text.slice(0, at)) - spaces(this.wordsAt(from)!.text.slice(0, from.at));
    if (n <= 0 || !this.wordsAt(from, edit.doc)?.text.slice(from.at).trim()) return edit;
    const { doc } = edits.put(edit.doc, from, from, plain(" ".repeat(n)));
    const moved = (place: Place): Place => (sameLine(place, from) && place.at >= from.at ? { ...place, at: place.at + n } : place);
    return { doc, from: moved(edit.from), ...(edit.to && { to: moved(edit.to) }) };
  }
  /** Files to put in the package, and to show here. */
  async attach(files: readonly File[]): Promise<void> {
    if (!this.link.attaches) return this.link.say("No file can be put in here.");
    if (files.length > 20) return this.link.say("It takes 20 files at once.");
    const lines: string[] = [];
    for (const file of files) {
      try {
        const path = await this.link.attach(file);
        const says = (file.name || "file").replace(/[\\[\]]/g, "\\$&");
        const shown = /\.(?:png|jpe?g|gif|webp|avif|svg)$/i.test(path);
        const drawn = VIDEO.test(path) || SOUND.test(path) || /\.html?$/i.test(path);
        lines.push(shown ? `![](${path})` : drawn ? `![${says}](${path})` : `[${says}](${path})`);
      } catch (e) {
        this.link.say(`${file.name || "A file"}: ${(e as Error).message}`);
      }
    }
    const [from] = this.range() ?? [];
    const last = this.doc.blocks.at(-1)!;
    const place = from ?? { id: last.id, at: edits.lengthOf(last, this.names) };
    if (lines.length) this.do(edits.insert(this.doc, place, read(lines.join("\n\n"), this.#by).blocks));
  }
  /** What the app has to add, where the caret was when it was picked: it may take a while to be there. */
  async put(at: Place, make: () => string | Promise<string>): Promise<void> {
    try {
      const made = make();
      const said = typeof made === "string" ? made : await made;
      const block = this.block(at.id) ?? this.doc.blocks.at(-1)!;
      if (said.trim()) this.do(edits.insert(this.doc, { id: block.id, at: edits.lengthOf(block, this.names) }, read(said, this.#by).blocks));
    } catch (e) {
      this.link.say((e as Error).message);
    }
  }
  isPicture(block: Block): boolean {
    return isPicture(block, this.names);
  }
}

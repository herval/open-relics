// Typing in a cell: in a box over the cell, or in the bar above the grid, which hold the same words. A formula's cells are
// outlined as it's typed, and pressing a cell then names it. A dropdown's cell lists its options, and a person's, the people
// that the sheet names already.

import { rowsIn } from "../../workbook/book.js";
import type { Book } from "../../workbook/book.js";
import {
  isFormula,
  isHead,
  isMarkdown,
  isPerson,
  letters,
  optionsOf,
  rangeOf,
  typeOf,
  valueOf,
} from "../../workbook/cells.js";
import type { Area, Cell, Column, Person, Tab } from "../../workbook/cells.js";
import { addressed, quoted, refsIn } from "../../workbook/refs.js";
import { asTyped, optionNamed } from "../../workbook/words.js";
import { composes, el, keyOf } from "../ui.js";
import { chip } from "./draw.js";
import type { Grid, Hit } from "./grid.js";

interface Does {
  grid: Grid;
  bar: HTMLTextAreaElement;
  over: HTMLElement;
  book(): Book;
  tab(): Tab;
  // What was typed, or picked, goes in its cell.
  save(line: number, x: number, what: { text: string; marks?: boolean } | { cell: Cell | null }): void;
  // It's over: back to the grid, with the cell you're at moved by this much.
  done(down: number, right: number): void;
  // It began, or it's over: the bar shows one or the other.
  shown(): void;
  options(x: number): void;
  open(tab: string): void;
  // Its cell is gone, and these were typed for it.
  lost(text: string): void;
}
/** A formula goes from the left, whatever words are in it. Others go from the side that they're written from (sheet.css). */
export const fromLeft = (box: HTMLElement, is: boolean): void =>
  is ? void (box.dir = "ltr") : box.removeAttribute("dir");
interface On {
  tab: string;
  // Where its cell is now, which others may move: found again by its row and its column.
  line: number;
  x: number;
  row: string | null; // null: a line with no row yet
  col: Column;
  was: string;
  head: boolean;
  // Begun by typing: the arrows end it.
  quick: boolean;
  // Its words have Markdown's marks in them, as they had before.
  marks: boolean;
}
/** What a cell holds as it's typed, its formula by address. */
export function typedIn(c: Cell | undefined, col: Column, head: boolean, tab: string, book: Book): string {
  if (isFormula(c)) return addressed(c.formula, tab, book);
  const v = valueOf(c);
  if (Array.isArray(v)) return v.map((p) => p.name).join(", ");
  // A header's words are only words.
  if (head && typeof v === "string") return /^[='’]/.test(v) ? `'${v}` : v;
  return asTyped(c, head ? undefined : col, book.locale);
}
const people = new WeakMap<Book, readonly Person[]>();
function peopleIn(book: Book): readonly Person[] {
  let out = people.get(book);
  if (!out) {
    const by = new Map<string, Person>();
    for (const { id } of book.shape.tabs)
      for (const r of rowsIn(book, id))
        for (const v of Object.values(r.cells))
          for (const p of [v].flat()) if (isPerson(p) && !by.has(p.user)) by.set(p.user, p);
    people.set(book, (out = [...by.values()].sort((a, b) => a.name.localeCompare(b.name, book.locale))));
  }
  return out;
}
const REF_AFTER = /(^=|[(,+\-*/^&<>=:;{]|\bAND|\bOR)\s*$/;
const HUES = 6; // the colors outlines go through (sheet.css)
const coarse = () => matchMedia("(pointer: coarse)").matches;

export class Typing {
  on: On | null = null;
  #d: Does;
  #box = el("textarea");
  #outlines = el("div", "outlines");
  #list = el("div");
  #choices: { items: HTMLElement[]; at: number } | null = null;
  #ref: { at: number; to: number; from: Hit; tab: string } | null = null; // the part that pressing a cell wrote
  constructor(d: Does) {
    this.#d = d;
    Object.assign(this.#box, { id: "edit", hidden: true, rows: 1, spellcheck: false });
    this.#box.setAttribute("aria-label", "Cell");
    Object.assign(this.#list, { id: "choices", hidden: true });
    this.#list.setAttribute("role", "listbox");
    this.#list.setAttribute("aria-label", "Options");
    d.over.append(this.#outlines, this.#box, this.#list);
    for (const t of [this.#box, d.bar]) {
      t.addEventListener("input", () => this.#typed(t));
      t.addEventListener("keydown", (e) => this.#key(e, t));
      t.addEventListener("blur", (e) => {
        if (!this.on || e.relatedTarget === this.#box || e.relatedTarget === d.bar) return;
        // The window itself lost the keyboard, or something else here took it: what's typed is kept.
        this.commit(0, 0, false);
      });
    }
    this.#list.addEventListener("pointerdown", (e) => e.preventDefault());
  }
  get text(): string {
    return this.#box.value;
  }

  /** At the cell you're at. `quick`: begun by a key, which is about to be typed in an empty box. */
  start({ quick = false, bar = false }: { quick?: boolean; bar?: boolean } = {}): void {
    const { grid } = this.#d;
    const { line, x } = grid.at;
    const home = grid.home(line, x).line;
    const col = grid.view.columns[x];
    if (!home || !col) return;
    const [tab, head] = [this.#d.tab().id, isHead(home.row)];
    const cell = grid.cellAt(line, x);
    const was = typedIn(cell, col, head, tab, this.#d.book());
    const marks = !quick && !isFormula(cell) && isMarkdown(valueOf(cell));
    this.on = { tab, line, x, row: home.row?.id ?? null, col, was, head, quick, marks };
    grid.show(line, x);
    this.#set(quick ? "" : was);
    const at = bar ? this.#d.bar : this.#box;
    const lists = this.#lists() && !was.startsWith("=");
    this.#box.hidden = false;
    this.#d.shown();
    // A finger picks from the list: the keyboard would cover it.
    this.#box.inputMode =
      !coarse() || was.startsWith("=") ? "" : lists ? "none" : typeOf(col) === "number" ? "decimal" : "";
    this.place();
    at.focus({ preventScroll: true });
    at.setSelectionRange(at.value.length, at.value.length);
    if (lists) this.#choose(quick ? "" : null);
    this.#outline();
  }
  // Whether its column has something to pick from.
  #lists(): boolean {
    const type = this.on && !this.on.head && typeOf(this.on.col);
    return type === "dropdown" || (type === "person" && peopleIn(this.#d.book()).length > 0);
  }
  #set(text: string): void {
    this.#box.value = text;
    this.#d.bar.value = text;
    this.#size();
  }
  #typed(from: HTMLTextAreaElement): void {
    if (!this.on) return;
    (from === this.#box ? this.#d.bar : this.#box).value = from.value;
    this.#ref = null;
    this.#size();
    if (this.#choices || this.#lists()) this.#choose(from.value.startsWith("=") ? false : from.value);
    this.#outline();
  }

  /** Over its cell, wherever that is now; none while it's on another tab or scrolled away. */
  place(): void {
    const { grid } = this.#d;
    if (this.on) {
      const here = this.on.tab === this.#d.tab().id;
      if (here && !this.#find(this.on)) {
        const { text, on } = this;
        this.cancel();
        if (text !== on.was) this.#d.lost(text);
        return;
      }
      const r = here ? grid.rect(this.#area(this.on)) : null;
      this.#box.classList.toggle("is-off", !r || r.cut);
      if (r)
        Object.assign(this.#box.style, {
          left: `${r.left - 1}px`,
          top: `${r.top - 1}px`,
          minWidth: `${r.width + 1}px`,
          minHeight: `${r.height + 1}px`,
        });
      this.#size();
      this.#listAt();
    }
    this.#outline();
  }
  #area({ line, x }: On): Area {
    const merged = this.#d.grid.view.merged.find(({ area }) => area.top === line && area.left === x);
    return merged?.area ?? { top: line, bottom: line, left: x, right: x };
  }
  // Where its cell is among the lines and columns there are now; false when it's gone.
  #find(on: On): boolean {
    const { grid } = this.#d;
    const { lines, columns, merged } = grid.view;
    if (columns[on.x]?.id !== on.col.id) on.x = columns.findIndex((c) => c.id === on.col.id);
    if (!on.row) {
      // Someone else made rows where it was blank: the first blank line there is now.
      if (lines[on.line]?.row) on.line = lines.findIndex((l) => !l.row);
    } else if (grid.home(on.line, on.x).line?.row?.id !== on.row) {
      on.line = lines.findIndex((l) => l.row?.id === on.row);
      // A merged cell's own row may be out of sight.
      if (on.line < 0) on.line = merged.find((b) => b.row?.id === on.row && b.area.left === on.x)?.area.top ?? -1;
    }
    return on.x >= 0 && on.line >= 0;
  }
  #size(): void {
    const b = this.#box;
    if (b.hidden || !this.on) return;
    for (const box of [b, this.#d.bar]) fromLeft(box, b.value.startsWith("="));
    const { host } = this.#d.grid;
    const [left, top] = [Number.parseFloat(b.style.left) || 0, Number.parseFloat(b.style.top) || 0];
    b.style.maxWidth = `${Math.max(120, host.clientWidth - left - 4)}px`;
    b.style.maxHeight = `${Math.max(60, host.clientHeight - top - 4)}px`;
    // As wide as its lines, up to the grid's edge, where they go on in the next.
    b.style.whiteSpace = "pre";
    b.style.width = "0";
    b.style.height = "0";
    b.style.width = `${b.scrollWidth + 4}px`;
    b.style.whiteSpace = "";
    b.style.height = `${b.scrollHeight + 2}px`;
  }

  /* ---------- its end ---------- */

  commit(down: number, right: number, home = true): void {
    const on = this.on;
    if (!on) return;
    const { text } = this;
    this.#over();
    if (on.tab !== this.#d.tab().id) this.#d.open(on.tab);
    const isThere = on.tab === this.#d.tab().id && this.#find(on);
    if (text !== on.was) {
      if (isThere) this.#d.save(on.line, on.x, { text, marks: on.marks });
      else this.#d.lost(text);
    }
    if (home) this.#d.done(down, right);
  }
  cancel(): void {
    const on = this.on;
    this.#over();
    if (on && on.tab !== this.#d.tab().id) this.#d.open(on.tab);
    this.#d.done(0, 0);
  }
  #over(): void {
    this.on = null;
    this.#ref = null;
    this.#box.hidden = true;
    this.#list.hidden = true;
    this.#choices = null;
    this.#tells();
    this.#outlines.replaceChildren();
    this.#d.shown();
  }
  #key(e: KeyboardEvent, t: HTMLTextAreaElement): void {
    if (!this.on || composes(e)) return;
    const c = this.#choices;
    const far = e.metaKey || e.ctrlKey;
    const arrow = /^Arrow(Up|Down|Left|Right)$/.exec(e.key)?.[1];
    if (c?.items.length && (arrow === "Down" || arrow === "Up")) {
      this.#mark((c.at + (arrow === "Down" ? 1 : c.at < 0 ? 0 : -1) + c.items.length) % c.items.length);
    } else if (c && c.at >= 0 && (e.key === "Enter" || e.key === "Tab") && !e.altKey && !far) {
      c.items[c.at].click();
      const by = e.shiftKey ? -1 : 1;
      // Of several, that was one: it's still typed in.
      if (e.key === "Tab") this.on ? this.commit(0, by) : this.#d.done(0, by);
    } else if (e.key === "Enter" && (e.altKey || far)) {
      t.setRangeText("\n", t.selectionStart, t.selectionEnd, "end");
      this.#typed(t);
    } else if (e.key === "Enter") this.commit(e.shiftKey ? -1 : 1, 0);
    else if (e.key === "Tab") this.commit(0, e.shiftKey ? -1 : 1);
    else if (e.key === "Escape") this.cancel();
    else if (e.key === "F4") this.#hold(t);
    else if (this.on.quick && arrow && !e.shiftKey && !e.altKey && !far && !this.#names(t))
      this.commit(arrow === "Down" ? 1 : arrow === "Up" ? -1 : 0, arrow === "Right" ? 1 : arrow === "Left" ? -1 : 0);
    else {
      // Find is the page's (main.ts), whatever's typed.
      if (!far || keyOf(e) !== "f") e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  }
  // F4: the $s of the cell named where you're typing, each in turn.
  #hold(t: HTMLTextAreaElement): void {
    const at = t.selectionStart;
    const r = refsIn(t.value).find((x) => at >= x.at && at <= x.to);
    if (!r) return;
    const one = t.value.slice(r.at, r.to);
    const now = /\$[A-Z]+\$\d/i.test(one) ? 2 : /[A-Z]\$\d/i.test(one) ? 3 : /\$[A-Z]+\d/i.test(one) ? 0 : 1;
    const [col, row] = [now === 1 || now === 3 ? "$" : "", now === 1 || now === 2 ? "$" : ""];
    const next = one.replace(/(^|!|:)\$?([A-Za-z]{1,3})\$?(\d+)/g, (_, a, c, n) => a + col + c + row + n);
    t.setRangeText(next, r.at, r.to, "end");
    this.#typed(t);
  }

  /* ---------- a formula's cells ---------- */

  #at(): HTMLTextAreaElement {
    return document.activeElement === this.#d.bar ? this.#d.bar : this.#box;
  }
  // Whether a cell pressed now would be named where you're typing.
  #names(t: HTMLTextAreaElement): boolean {
    if (!t.value.startsWith("=")) return false;
    if (this.#ref) return t.selectionStart === this.#ref.to;
    return REF_AFTER.test(t.value.slice(0, t.selectionStart)) && !/^[\w$("]/.test(t.value.slice(t.selectionEnd));
  }
  /** `first`: it isn't as far as this one from the one that was pressed before. */
  picks(h: Hit, first: boolean): boolean {
    if (!this.on || h.what === "all") return false;
    const t = this.#at();
    if (!this.#names(t)) return false;
    const { lines } = this.#d.grid.view;
    const here = this.#d.tab();
    const goes = !first && this.#ref?.tab === here.id && this.#ref.from.what === h.what;
    const from = goes ? this.#ref!.from : h;
    const [top, bottom] = [from.line, h.line].map((line) => lines[line]?.y ?? line).sort((a, b) => a - b);
    const [left, right] = [from.x, h.x].sort((a, b) => a - b);
    const said =
      h.what === "letter"
        ? `${letters(left)}:${letters(right)}`
        : h.what === "row"
          ? `${top + 1}:${bottom + 1}`
          : rangeOf({ top, bottom, left, right });
    const name = here.id === this.on.tab ? "" : `${quoted(here.name)}!`;
    const [at, to] = this.#ref ? [this.#ref.at, this.#ref.to] : [t.selectionStart, t.selectionEnd];
    t.setRangeText(name + said, at, to, "end");
    (t === this.#box ? this.#d.bar : this.#box).value = t.value;
    this.#ref = { at, to: at + name.length + said.length, from, tab: here.id };
    this.#size();
    this.#outline();
    return true;
  }
  /** Whether another tab can be opened while a formula's typed, to name cells there. */
  away(): boolean {
    if (!this.on || !this.#names(this.#at())) return false;
    this.#d.bar.value = this.#box.value;
    const at = this.#at().selectionStart;
    this.#d.bar.focus({ preventScroll: true });
    this.#d.bar.setSelectionRange(at, at);
    return true;
  }
  #outline(): void {
    const t = this.on && this.text.startsWith("=") ? this.text : "";
    if (!t) return this.#outlines.replaceChildren();
    const { grid } = this.#d;
    const { lines } = grid.view;
    const here = this.#d.tab();
    const own = this.on?.tab === here.id;
    const out: HTMLElement[] = [];
    const hues = new Map<string, number>();
    for (const r of refsIn(t)) {
      const key = t.slice(r.at, r.to).toUpperCase().replace(/\$/g, "");
      if (!hues.has(key)) hues.set(key, hues.size % HUES);
      if (r.tab == null ? !own : r.tab.toLowerCase() !== here.name.toLowerCase()) continue;
      // The lines of those rows, of the ones shown.
      let [top, bottom] = [r.area.top, Math.min(r.area.bottom, lines.at(-1)?.y ?? 0)];
      if (lines[top]?.y !== top || lines[bottom]?.y !== bottom) {
        const shown = lines.flatMap(({ y }, i) => (y >= r.area.top && y <= r.area.bottom ? [i] : []));
        if (!shown.length) continue;
        [top, bottom] = [shown[0], shown[shown.length - 1]];
      }
      const at = grid.rect({ ...r.area, top, bottom });
      if (!at) continue;
      const o = el("div", `o-${hues.get(key)}`);
      Object.assign(o.style, {
        left: `${at.left}px`,
        top: `${at.top}px`,
        width: `${at.width}px`,
        height: `${at.height}px`,
      });
      out.push(o);
    }
    this.#outlines.replaceChildren(...out);
  }

  /* ---------- a list to pick from ---------- */

  // The options, or the people, that have these words in them (null: all, as it opens). false: none.
  #choose(words: string | null | false): void {
    this.#choices = null;
    this.#list.hidden = true;
    this.#tells();
    if (!this.on || words === false) return;
    const { col, was } = this.on;
    const person = typeOf(col) === "person";
    const options = optionsOf(col);
    const several = !person && col.several === true;
    const parts = several ? this.text.split(",") : [];
    // The last of several is the one that's being typed.
    const q = (words === null ? "" : several ? parts.pop()! : words).trim().toLowerCase();
    const chosen = new Set(parts.flatMap((s) => optionNamed(col, s) ?? []));
    const found: { b: HTMLElement; far: number }[] = [];
    const add = (label: string, inside: Node, run: () => void, on = false) => {
      const at = label.toLowerCase().indexOf(q);
      if (at < 0) return;
      const b = el("button", `ch${on ? " is-on" : ""}`);
      Object.assign(b, { type: "button", tabIndex: -1, onclick: run });
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(on));
      b.append(inside);
      // What's typed is the one that it's all of, before one that it begins, before one that it's in.
      found.push({ b, far: at ? 2 : Number(label.length > q.length) });
    };
    const quiet = (label: string, run: () => void) => {
      const b = el("button", "ch is-quiet", label);
      Object.assign(b, { type: "button", tabIndex: -1, onclick: run });
      return b;
    };
    if (person)
      for (const p of peopleIn(this.#d.book())) add(p.name, new Text(p.name), () => this.#take({ cell: { ...p } }));
    else
      for (const { label, color } of options) {
        const on = chosen.has(label);
        const pick = () => {
          if (!several) return this.#take({ cell: label });
          // Typed, it's one more, and another may be typed after it.
          if (on && !q) chosen.delete(label);
          else chosen.add(label);
          this.#set([...chosen].join(", ") + (q ? ", " : ""));
          this.#choose(null);
        };
        add(label, chip(label, color), pick, on);
      }
    const items = (q ? found.sort((a, b) => a.far - b.far) : found).map(({ b }) => b);
    items.forEach((b, i) => (b.id = `choice-${i}`));
    const more = [
      ...(was && !q ? [quiet("Clear", () => this.#take({ cell: null }))] : []),
      ...(person ? [] : [quiet("Edit options", () => this.#edits())]),
    ];
    this.#list.replaceChildren(...items, ...more);
    if (!items.length && !more.length) return;
    this.#list.hidden = false;
    this.#choices = { items, at: -1 };
    if (q && items.length) this.#mark(0);
    this.#tells();
    this.#listAt();
  }
  // To a screen reader: that there's a list, and which of it is marked.
  #tells(): void {
    const c = this.#choices;
    const says = {
      role: "combobox",
      "aria-expanded": "true",
      "aria-controls": this.#list.id,
      "aria-activedescendant": c?.items[c.at]?.id ?? "",
    };
    for (const t of [this.#box, this.#d.bar])
      for (const [name, value] of Object.entries(says))
        if (c && value) t.setAttribute(name, value);
        else t.removeAttribute(name);
  }
  #edits(): void {
    const x = this.on!.x;
    this.cancel();
    this.#d.options(x);
  }
  #take(what: { cell: Cell | null }): void {
    const on = this.on;
    if (!on) return;
    this.#over();
    this.#d.save(on.line, on.x, what);
    this.#d.done(0, 0);
  }
  #mark(i: number): void {
    const c = this.#choices;
    if (!c) return;
    c.at = i;
    c.items.forEach((b, n) => b.classList.toggle("is-at", n === i));
    c.items[i]?.scrollIntoView({ block: "nearest" });
    this.#tells();
  }
  #listAt(): void {
    if (this.#list.hidden || !this.on) return;
    const { grid } = this.#d;
    const { host } = grid;
    const r = grid.rect(this.#area(this.on));
    this.#list.classList.toggle("is-off", !r);
    if (!r) return;
    const tall = this.#list.offsetHeight;
    const under = r.top + r.height + tall <= host.clientHeight || r.top < tall;
    const most = under ? host.clientHeight - r.top - r.height - 8 : r.top - 8;
    Object.assign(this.#list.style, {
      left: `${Math.max(4, Math.min(r.left, host.clientWidth - this.#list.offsetWidth - 4))}px`,
      top: `${under ? r.top + r.height + 2 : r.top - tall - 2}px`,
      maxHeight: `${Math.max(120, Math.min(320, most))}px`,
    });
  }
}

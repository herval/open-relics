// The grid: columns under their letters, rows of one height beside their numbers, and only the ones in view drawn, so a long
// sheet scrolls as a short one does. Frozen rows and columns stay in place, by the browser's own sticky boxes. A merged cell
// is a box of its own over the cells that it takes up, and charts lie over cells too, under the frozen ones.
//
// What's selected is an area (its corners counted among the lines and columns shown), and the cell you're at. Boxes put
// over the grid (what you type in, the cells a formula names) go where `rect` says, again each time `placed` is called.

import { Areas, cellOf, isHead, letters, meet, WIDTH, widthOf, within } from "../../workbook/cells.js";
import type { Area, Cell, Column, SheetRow } from "../../workbook/cells.js";
import { byFinger, el } from "../ui.js";

/** A row as it's shown: its number, from 0, and what it has, or null for a blank one past the last. */
export interface Line {
  readonly y: number;
  readonly row: SheetRow | null;
}
/** A merged cell: the lines and columns it takes up of those shown. Its row has what it says, and may be out of sight. */
export interface Block extends Line {
  readonly area: Area;
}
export interface View {
  columns: readonly Column[];
  lines: readonly Line[];
  merged: readonly Block[];
  // The first lines and columns, held in place.
  held: { rows: number; columns: number };
  // Where charts lie, which may be past the last line and column.
  over: readonly Area[];
  // Whether it's changed by hand: columns are added, and rows and columns dragged.
  edits: boolean;
}
export interface Place {
  line: number;
  x: number;
}
export interface Hit extends Place {
  what: "cell" | "letter" | "row" | "all";
}
interface Draws {
  /** What a cell says, in its box. */
  cell(box: HTMLElement, line: Line, col: Column): void;
  /** Its colors. */
  paint(box: HTMLElement, line: Line, col: Column, x: number): void;
  letter(box: HTMLElement, col: Column, x: number): void;
  // The cell you're at, or what's selected, changed.
  moved(): void;
  // The cells are somewhere else on the screen, or others are there.
  placed(): void;
  // A cell pressed, or dragged to, while a formula is typed: whether it's taken for that.
  picks(h: Hit, first: boolean): boolean;
  // Rows or columns that are selected, dragged to between two others: before `to`.
  drop(what: "row" | "letter", area: Area, to: number): void;
  resize(x: number, width: number, done: boolean): void;
  add(): void;
  // A finger tapped it, or where there's nothing.
  tapped(h: Hit | null): void;
}
interface Drag {
  way: "select" | "pick" | "move" | "size";
  from: Hit;
  x: number;
  y: number;
  width: number;
  gap: number | null;
}
const OVER = 12; // lines drawn past each edge
const ADDS = 44; // how wide the box that adds a column is
const WIDE = 40; // more columns than this, and only those in view are drawn
const WIDEST = 2000;

// A row as it is `now`, in the one that was there. What's the same in it stays the same boxes: one that's pressed ends what's
// typed, which draws all of it again before it's let go of, and a press whose box has gone by then comes to nothing.
function again(row: HTMLElement, now: HTMLElement): void {
  if (row.isEqualNode(now)) return;
  for (const name of row.getAttributeNames()) if (!now.hasAttribute(name)) row.removeAttribute(name);
  for (const name of now.getAttributeNames())
    if (name === "style") row.style.cssText = now.style.cssText;
    else row.setAttribute(name, now.getAttribute(name)!);
  const [had, boxes] = [[...row.children], [...now.children]];
  boxes.forEach((box, i) => {
    if (!had[i]) row.append(box);
    else if (!had[i].isEqualNode(box)) had[i].replaceWith(box);
  });
  for (const box of had.slice(boxes.length)) box.remove();
}

export class Grid {
  readonly host: HTMLElement;
  /** For what lies over the cells. */
  readonly laid: HTMLElement;
  view: View = { columns: [], lines: [], merged: [], held: { rows: 0, columns: 0 }, over: [], edits: false };
  readonly ROW: number;
  readonly HEAD = 28;
  #in = el("div", "in");
  #top = el("div", "top");
  #body = el("div", "body");
  #rows = el("div");
  #blocks = el("div");
  #drawn = new Map<number, HTMLElement>();
  #drawnBlocks = new Map<Block, HTMLElement>();
  #merged = new Areas<Block>([]);
  #draws: Draws;
  #lefts: number[] = [0];
  #gutter = 44;
  #cols: [from: number, to: number] = [0, 0];
  #due = 0;
  #from: Place = { line: 0, x: 0 }; // where you are, which a merged cell may cover
  #to: Place = this.#from; // the other corner of what's selected
  #selected: { at: Place; area: Area; many: boolean } | null = null;

  constructor(host: HTMLElement, draws: Draws) {
    this.host = host;
    this.#draws = draws;
    this.ROW = matchMedia("(pointer: coarse)").matches ? 40 : 36;
    host.setAttribute("role", "grid");
    host.setAttribute("aria-multiselectable", "true");
    host.tabIndex = 0;
    host.style.setProperty("--row", `${this.ROW}px`);
    host.style.setProperty("--top", `${this.HEAD}px`);
    this.laid = el("div");
    this.#body.append(this.#rows, this.#blocks, this.laid);
    this.#in.append(this.#top, this.#body);
    host.append(this.#in);
    host.addEventListener("scroll", () => this.#soon(), { passive: true });
    new ResizeObserver(() => this.#sized()).observe(host);
    this.#pointing();
  }

  /* ---------- what it shows ---------- */

  /** What's selected stays the same rows and columns, wherever they are now. */
  set(view: View): void {
    const was = this.view;
    this.view = view;
    this.#merged = new Areas(view.merged);
    const all = (list: "lines" | "columns", a: number, b: number) =>
      was[list].length > 1 && Math.min(a, b) === 0 && Math.max(a, b) === was[list].length - 1;
    const [down, across] = [all("lines", this.#from.line, this.#to.line), all("columns", this.#from.x, this.#to.x)];
    // Where one is that was at a place, or the place, when it's gone or was blank.
    const find = <T>(n: number, a: readonly T[], b: readonly T[], idOf: (one: T | undefined) => string | undefined) => {
      const id = idOf(a[n]);
      const i = id === undefined || idOf(b[n]) === id ? n : b.findIndex((one) => idOf(one) === id);
      return i < 0 ? n : i;
    };
    const still = ({ line, x }: Place, end: boolean): Place => ({
      line: down ? (end ? view.lines.length - 1 : 0) : find(line, was.lines, view.lines, (l) => l?.row?.id),
      x: across ? (end ? view.columns.length - 1 : 0) : find(x, was.columns, view.columns, (c) => c?.id),
    });
    const one = this.#from === this.#to;
    this.#from = this.#inside(still(this.#from, false));
    this.#to = one ? this.#from : this.#inside(still(this.#to, true));
    this.#selected = null;
    this.#layout();
    this.redraw();
  }
  #wide = 0;
  #high = 0;
  // As many of the frozen columns as leave half of the view for the rest: on a phone, often only the first.
  #holds(): number {
    let n = 0;
    let w = this.#gutter;
    for (const c of this.view.columns.slice(0, this.view.held.columns)) {
      w += widthOf(c);
      if (w > this.host.clientWidth * (n ? 0.5 : 0.7)) break;
      n++;
    }
    return n;
  }
  #held = 0;
  // Frozen rows take half of the view at most.
  #holdsRows(): number {
    const most = Math.floor((this.host.clientHeight || 600) / 2 / this.ROW);
    return Math.max(0, Math.min(this.view.held.rows, this.view.lines.length, most));
  }
  heldRows = 0;
  #layout(): void {
    const { columns, lines, over } = this.view;
    this.#gutter = Math.max(44, 20 + String((lines.at(-1)?.y ?? 0) + 1).length * 9);
    this.#lefts = [this.#gutter];
    for (const c of columns) this.#lefts.push(this.#lefts.at(-1)! + widthOf(c));
    this.#held = this.#holds();
    this.heldRows = this.#holdsRows();
    this.#wide = this.host.clientWidth;
    this.host.style.setProperty("--gutter", `${this.#gutter}px`);
    this.host.setAttribute("aria-rowcount", String(lines.length));
    this.host.setAttribute("aria-colcount", String(columns.length));
    const right = Math.max(this.left(columns.length) + (this.view.edits ? ADDS : 0), ...over.map((a) => this.left(a.right + 1) + 6));
    const bottom = Math.max(lines.length, ...over.map((a) => a.bottom + 1));
    this.#in.style.width = `${right}px`;
    this.#body.style.height = `${(bottom - this.heldRows) * this.ROW}px`;
  }
  // In less room the cell you're at stays in view: what takes it may be a phone's keyboard, for what's typed there.
  #sized(): void {
    const { at, host } = this;
    const [was, is] = [this.rect(this.#whole(at), this.#wide, this.#high), this.rect(this.#whole(at))];
    this.#high = host.clientHeight;
    if (host.clientWidth !== this.#wide || this.heldRows !== this.#holdsRows()) {
      this.#layout();
      this.redraw();
    } else this.#soon();
    if (was && !was.cut && !(is && is.width >= was.width && is.height >= was.height)) this.show(at.line, at.x);
  }
  width(x: number): number {
    const c = this.view.columns[x];
    return c ? widthOf(c) : WIDTH;
  }
  /** Where a column starts, from the left of all of it. Past the last, they're as wide as most. */
  left(x: number): number {
    const n = this.view.columns.length;
    return x <= n ? this.#lefts[x] : this.#lefts[n] + (x - n) * WIDTH;
  }
  redraw(): void {
    this.#cols = this.#inView();
    const held = this.heldRows;
    const top = [this.#letters()];
    for (let i = 0; i < held; i++) top.push(this.#line(i));
    for (const b of this.view.merged) if (b.area.top < held && this.#across(b)) top.push(this.#block(b, false));
    const had = [...this.#top.children] as HTMLElement[];
    top.forEach((row, i) => (had[i] ? again(had[i], row) : this.#top.append(row)));
    for (const row of had.slice(top.length)) row.remove();
    this.#draw(true);
    this.#draws.placed();
  }
  #soon(): void {
    this.#due ||= requestAnimationFrame(() => {
      this.#due = 0;
      const [a, b] = this.#inView();
      if (a !== this.#cols[0] || b !== this.#cols[1]) return this.redraw();
      this.#draw();
      this.#draws.placed();
    });
  }
  // The columns that scroll and are in view, from and up to, a few at a time.
  #inView(): [number, number] {
    const n = this.view.columns.length;
    if (n <= WIDE) return [this.#held, n];
    const left = this.host.scrollLeft + this.#lefts[this.#held];
    const right = this.host.scrollLeft + this.host.clientWidth;
    let from = this.#held;
    while (from < n && this.#lefts[from + 1] <= left) from++;
    let to = from;
    while (to < n && this.#lefts[to] < right) to++;
    return [Math.max(this.#held, Math.floor((from - 4) / 8) * 8), Math.min(n, Math.ceil((to + 4) / 8) * 8)];
  }
  // Whether some of a merged cell is in the columns that are drawn.
  #across({ area }: Block): boolean {
    return area.left < this.#held || (area.left < this.#cols[1] && area.right >= this.#cols[0]);
  }
  // Those that came into view, or `all` of them again.
  #draw(all = false): void {
    const held = this.heldRows;
    const top = this.host.scrollTop;
    const first = Math.max(held, held + Math.floor(top / this.ROW) - OVER);
    const last = Math.min(this.view.lines.length, held + Math.ceil((top + this.host.clientHeight) / this.ROW) + OVER);
    // What's under the frozen columns shows through a merged cell that reaches out of them, until it's scrolled there.
    this.host.classList.toggle("is-along", this.host.scrollLeft > 0);
    this.host.classList.toggle("is-down", this.host.scrollTop > 0);
    for (const [i, r] of this.#drawn)
      if (i < first || i >= last) {
        r.remove();
        this.#drawn.delete(i);
      }
    const boxes = all ? [...this.#drawnBlocks.values()] : [];
    if (all) this.#drawnBlocks.clear();
    for (const [b, box] of this.#drawnBlocks)
      if (b.area.bottom < first || b.area.top >= last) {
        box.remove();
        this.#drawnBlocks.delete(b);
      }
    const add = document.createDocumentFragment();
    for (let i = first; i < last; i++) {
      const had = this.#drawn.get(i);
      if (had && !all) continue;
      const r = this.#line(i);
      r.style.top = `${(i - held) * this.ROW}px`;
      if (had) again(had, r);
      else {
        this.#drawn.set(i, r);
        add.append(r);
      }
    }
    this.#rows.append(add);
    for (const b of this.view.merged) {
      if (b.area.bottom < first || b.area.top >= last || this.#drawnBlocks.has(b) || !this.#across(b)) continue;
      const [had, box] = [boxes.shift(), this.#block(b, true)];
      if (had) again(had, box);
      else this.#blocks.append(box);
      this.#drawnBlocks.set(b, had ?? box);
    }
    for (const box of boxes) box.remove();
  }
  #box(cls: string, x: number, to = x): HTMLElement {
    const c = el("div", cls);
    c.style.width = `${this.#lefts[to + 1] - this.#lefts[x]}px`;
    if (to < this.#held) {
      c.classList.add("is-held");
      if (to === this.#held - 1) c.classList.add("is-edge");
      c.style.left = `${this.#lefts[x]}px`;
    }
    c.dataset.x = String(x);
    return c;
  }
  // A row's boxes: the held ones, room for those out of view, and the ones in view.
  #boxes(row: HTMLElement, make: (x: number) => HTMLElement): void {
    const [from, to] = this.#cols;
    for (let x = 0; x < this.#held; x++) row.append(make(x));
    if (from > this.#held) row.append(this.#gap(this.#lefts[from] - this.#lefts[this.#held]));
    for (let x = from; x < to; x++) row.append(make(x));
  }
  #gap(width: number): HTMLElement {
    const gap = el("div", "gap");
    gap.style.width = `${width}px`;
    return gap;
  }
  #letters(): HTMLElement {
    const row = el("div", "r hd");
    row.setAttribute("role", "row");
    const all = el("div", "g");
    all.dataset.all = "";
    row.append(all);
    this.#boxes(row, (x) => {
      const c = this.#box("l", x);
      c.setAttribute("role", "columnheader");
      c.append(letters(x));
      this.#draws.letter(c, this.view.columns[x], x);
      if (this.#has(null, x)) c.classList.add("is-on");
      return c;
    });
    if (!this.view.edits) return row;
    const b = el("button", "add", "+");
    b.type = "button";
    b.title = "Add column";
    b.setAttribute("aria-label", "Add column");
    b.onclick = () => this.#draws.add();
    row.append(b);
    return row;
  }
  #line(i: number): HTMLElement {
    const line = this.view.lines[i];
    const row = el("div", `r${isHead(line.row) ? " is-head" : ""}${line.row ? "" : " is-blank"}`);
    if (i === this.heldRows - 1) row.classList.add("is-edge");
    row.dataset.i = String(i);
    row.setAttribute("role", "row");
    row.setAttribute("aria-rowindex", String(line.y + 1));
    const g = el("div", "g", String(line.y + 1));
    g.setAttribute("role", "rowheader");
    if (this.#has(i, null)) g.classList.add("is-on");
    row.append(g);
    this.#boxes(row, (x) => {
      const c = this.#box("c", x);
      const under = this.#merged.at(i, x);
      if (under) {
        c.classList.add("is-under");
        if (x < this.#held && under.area.right >= this.#held) {
          c.classList.add("is-split");
          this.#draws.paint(c, under, this.view.columns[under.area.left], under.area.left);
        }
        return c;
      }
      const col = this.view.columns[x];
      c.setAttribute("role", "gridcell");
      c.setAttribute("aria-colindex", String(x + 1));
      this.#draws.paint(c, line, col, x);
      this.#draws.cell(c, line, col);
      this.#mark(c, i, x);
      return c;
    });
    return row;
  }
  // A merged cell, or what's of it among the frozen rows, or under them: it says what it does in the first of the two.
  #block(b: Block, scrolls: boolean): HTMLElement {
    const held = this.heldRows;
    const { left, right } = b.area;
    const [top, bottom] = scrolls
      ? [Math.max(held, b.area.top), b.area.bottom]
      : [b.area.top, Math.min(held - 1, b.area.bottom)];
    const row = el("div", `r is-block${isHead(b.row) ? " is-head" : ""}`);
    if (bottom === held - 1) row.classList.add("is-edge");
    row.setAttribute("role", "row");
    row.setAttribute("aria-rowindex", String(b.y + 1));
    Object.assign(row.style, {
      top: `${scrolls ? (top - held) * this.ROW : this.HEAD + top * this.ROW}px`,
      height: `${(bottom - top + 1) * this.ROW}px`,
    });
    row.append(this.#gap(this.#lefts[left]));
    const col = this.view.columns[left];
    const c = this.#box("c", left, right);
    c.dataset.i = String(b.area.top);
    c.setAttribute("role", "gridcell");
    c.setAttribute("aria-colindex", String(left + 1));
    c.setAttribute("aria-colspan", String(right - left + 1));
    c.setAttribute("aria-rowspan", String(b.area.bottom - b.area.top + 1));
    if (right > left) c.classList.add("is-across");
    this.#draws.paint(c, b, col, left);
    if (top === b.area.top) {
      const words = el("div", "w");
      this.#draws.cell(words, b, col);
      c.append(words);
    }
    this.#mark(c, b.area.top, left);
    row.append(c);
    return row;
  }

  /* ---------- what's at a place ---------- */

  /** The line that has a place's cell, and the column: a merged cell's first ones, and otherwise its own. */
  home(line: number, x: number): { line: Line | undefined; x: number } {
    const b = this.#merged.at(line, x);
    return b ? { line: b, x: b.area.left } : { line: this.view.lines[line], x };
  }
  cellAt(line: number, x: number): Cell | undefined {
    const home = this.home(line, x);
    const col = this.view.columns[home.x];
    return col && cellOf(home.line?.row, col.id);
  }
  /** Whether a merged cell has a place, which isn't its first. */
  covered(line: number, x: number): boolean {
    const b = this.#merged.at(line, x);
    return !!b && (b.area.top !== line || b.area.left !== x);
  }
  // A place's cell, by all that it takes up.
  #whole({ line, x }: Place): Area {
    return this.#merged.at(line, x)?.area ?? { top: line, bottom: line, left: x, right: x };
  }

  /* ---------- what's selected ---------- */

  get #picked(): { at: Place; area: Area; many: boolean } {
    if (this.#selected) return this.#selected;
    const [from, to] = [this.#from, this.#to];
    const [one, other] = [this.#whole(from), this.#whole(to)];
    const many = one.top !== other.top || one.left !== other.left;
    const area = {
      top: Math.min(from.line, to.line),
      bottom: Math.max(from.line, to.line),
      left: Math.min(from.x, to.x),
      right: Math.max(from.x, to.x),
    };
    return (this.#selected = { at: { line: one.top, x: one.left }, area: many ? this.#grown(area) : one, many });
  }
  // With all of each merged cell that's in it. Not where whole rows or columns are selected: those are what's meant.
  #grown(a: Area): Area {
    const { lines, columns } = this.view;
    if (columns.length > 1 && a.left === 0 && a.right === columns.length - 1) return a;
    if (lines.length > 1 && a.top === 0 && a.bottom === lines.length - 1) return a;
    for (;;) {
      const more = this.view.merged.filter(({ area }) => meet(area, a) && !within(area, a));
      if (!more.length) return a;
      for (const { area: b } of more)
        a = {
          top: Math.min(a.top, b.top),
          bottom: Math.max(a.bottom, b.bottom),
          left: Math.min(a.left, b.left),
          right: Math.max(a.right, b.right),
        };
    }
  }
  /** The cell you're at: a merged one's first place. */
  get at(): Place {
    return this.#picked.at;
  }
  get area(): Area {
    return this.#picked.area;
  }
  /** Whether it's more than one cell. */
  get many(): boolean {
    return this.#picked.many;
  }
  #has(line: number | null, x: number | null): boolean {
    const a = this.area;
    return (line == null || (line >= a.top && line <= a.bottom)) && (x == null || (x >= a.left && x <= a.right));
  }
  #mark(c: HTMLElement, line: number, x: number): void {
    const { at, area, many } = this.#picked;
    const on = at.line === line && at.x === x;
    // Of a column that's selected, a title over several isn't.
    const has = within(this.#whole({ line, x }), area);
    const marks = [...(on && has ? ["is-at"] : []), ...(many && has ? ["is-sel"] : [])];
    // In this order, as in a box that's drawn anew.
    if (["is-at", "is-sel"].some((mark) => c.classList.contains(mark) !== marks.includes(mark))) {
      c.classList.remove("is-at", "is-sel");
      c.classList.add(...marks);
    }
    if (on) {
      c.id = "at";
      c.setAttribute("aria-selected", "true");
    } else if (c.id) {
      c.removeAttribute("id");
      c.removeAttribute("aria-selected");
    }
  }
  #marks(): void {
    for (const c of this.#in.querySelectorAll<HTMLElement>(".c:not(.is-under), .l, .g")) {
      const line = Number(c.dataset.i ?? c.parentElement!.dataset.i);
      if (c.classList.contains("c")) this.#mark(c, line, Number(c.dataset.x));
      else if (c.classList.contains("l")) c.classList.toggle("is-on", this.#has(null, Number(c.dataset.x)));
      else if (!("all" in c.dataset)) c.classList.toggle("is-on", this.#has(line, null));
    }
    this.host.setAttribute("aria-activedescendant", "at");
  }
  #inside(p: Place): Place {
    return {
      line: Math.max(0, Math.min(p.line, this.view.lines.length - 1)),
      x: Math.max(0, Math.min(p.x, this.view.columns.length - 1)),
    };
  }
  /** Go to a cell. `to`: the other corner, to select what's between. */
  go(line: number, x: number, { to, show = true }: { to?: Place; show?: boolean } = {}): void {
    this.#from = this.#inside({ line, x });
    this.#to = to ? this.#inside(to) : this.#from;
    this.#moved(show ? this.#from : null);
  }
  extend(line: number, x: number, show = true): void {
    this.#to = this.#inside({ line, x });
    this.#moved(show ? this.#to : null);
  }
  /** To the next cell down or across, past all of a merged one. */
  step(down: number, right: number): void {
    const to = this.#next(this.#from, down, right);
    this.go(to.line, to.x);
  }
  // Where there's none, the same place, which may be any of a merged cell's.
  #next(p: Place, down: number, right: number): Place {
    const a = this.#whole(p);
    const line = down > 0 ? a.bottom + 1 : down < 0 ? a.top - 1 : p.line;
    const x = right > 0 ? a.right + 1 : right < 0 ? a.left - 1 : p.x;
    return this.view.lines[line] && this.view.columns[x] ? { line, x } : p;
  }
  #moved(show: Place | null): void {
    this.#selected = null;
    if (show) this.show(show.line, show.x);
    this.#marks();
    this.#draws.moved();
  }
  /** Scrolled so that a cell is in view. */
  show(line: number, x: number): void {
    const { host, ROW } = this;
    const { top, bottom, left, right } = this.#whole({ line, x });
    const held = this.heldRows;
    if (bottom >= held) {
      const room = host.clientHeight - this.HEAD - held * ROW;
      const [start, end] = [(Math.max(top, held) - held) * ROW, (bottom + 1 - held) * ROW];
      const from = host.scrollTop;
      // One that there's no room for all of stays where it is, as long as some of it is in view.
      if (end - start > room && end > from && start < from + room) {
      } else if (start < from || end - start > room) host.scrollTop = start;
      else if (end > from + room) host.scrollTop = end - room;
    }
    if (right >= this.#held) {
      const edge = this.#lefts[this.#held];
      const [start, end] = [this.#lefts[Math.max(left, this.#held)], this.#lefts[right + 1]];
      if (start - edge < host.scrollLeft) host.scrollLeft = start - edge;
      else if (end > host.scrollLeft + host.clientWidth)
        host.scrollLeft = Math.min(start - edge, end - host.clientWidth);
    }
    this.#draw();
  }
  /** What there's in view of the cells that scroll: from the grid's own corner. */
  get pane(): { left: number; top: number; right: number; bottom: number } {
    const { clientWidth: right, clientHeight: bottom } = this.host;
    return { left: this.#lefts[this.#held], top: this.HEAD + this.heldRows * this.ROW, right, bottom };
  }
  /** Scrolled so that something over the cells is in view: where it begins, when there's no room for all of it. */
  reveal({ x, y, w, h }: { x: number; y: number; w: number; h: number }): void {
    const { host, pane } = this;
    const to = (at: number, size: number, from: number, room: number) =>
      at < from ? at : at + size > from + room ? Math.min(at, at + size - room) : from;
    host.scrollLeft = to(x, w, host.scrollLeft + pane.left, pane.right - pane.left) - pane.left;
    host.scrollTop = to(y, h, host.scrollTop, pane.bottom - pane.top);
    this.#draw();
  }
  /**
   * Where an area is on the screen, from the grid's own corner: the part of it that's in view, or null. `cut`: whether its
   * start is out of view.
   */
  rect(
    a: Area,
    wide = this.host.clientWidth,
    high = this.host.clientHeight,
  ): { left: number; top: number; width: number; height: number; cut: boolean } | null {
    const { host, ROW, HEAD } = this;
    const held = this.heldRows;
    const [x0, y0] = [this.#lefts[this.#held], HEAD + held * ROW];
    const X = (x: number, end = 0) =>
      x < this.#held ? this.#lefts[x + end] : Math.max(x0, this.#lefts[x + end] - host.scrollLeft);
    const Y = (i: number, end = 0) =>
      i < held ? HEAD + (i + end) * ROW : Math.max(y0, HEAD + (i + end) * ROW - host.scrollTop);
    const right = Math.min(a.right, this.view.columns.length - 1);
    const bottom = Math.min(a.bottom, this.view.lines.length - 1);
    if (right < a.left || bottom < a.top) return null;
    const [l, t] = [X(a.left), Y(a.top)];
    const [r, b] = [Math.min(X(right, 1), wide), Math.min(Y(bottom, 1), high)];
    if (r <= l || b <= t) return null;
    const cut =
      (a.left >= this.#held && this.#lefts[a.left] - host.scrollLeft < x0) ||
      (a.top >= held && (a.top - held) * ROW < host.scrollTop);
    return { left: l, top: t, width: r - l, height: b - t, cut };
  }

  /* ---------- by mouse, finger and keys ---------- */

  hit(target: EventTarget | null): Hit | null {
    const box = (target as Element | null)?.closest?.<HTMLElement>(".c,.l,.g");
    if (!box || !this.host.contains(box)) return null;
    const line = Number(box.dataset.i ?? box.parentElement!.dataset.i ?? 0);
    if (box.classList.contains("c")) return { line, x: Number(box.dataset.x), what: "cell" };
    if (box.classList.contains("l")) return { line: 0, x: Number(box.dataset.x), what: "letter" };
    return { line, x: 0, what: "all" in box.dataset ? "all" : "row" };
  }
  select(h: Hit, more = false): void {
    const last = { line: this.view.lines.length - 1, x: this.view.columns.length - 1 };
    if (h.what === "cell") return more ? this.extend(h.line, h.x) : this.go(h.line, h.x);
    if (h.what === "all") return this.go(0, 0, { to: last, show: false });
    if (h.what === "letter")
      return more
        ? this.extend(last.line, h.x, false)
        : this.go(0, h.x, { to: { line: last.line, x: h.x }, show: false });
    return more
      ? this.extend(h.line, last.x, false)
      : this.go(h.line, 0, { to: { line: h.line, x: last.x }, show: false });
  }
  /** Whether all of a row or a column is selected, with a hit on its number or letter. */
  whole(h: Hit): boolean {
    const a = this.area;
    if (h.what === "row")
      return a.left === 0 && a.right === this.view.columns.length - 1 && h.line >= a.top && h.line <= a.bottom;
    return (
      h.what === "letter" && a.top === 0 && a.bottom === this.view.lines.length - 1 && h.x >= a.left && h.x <= a.right
    );
  }
  // Which side of which row or column the pointer is at: the place something dragged there would go, before it.
  #between(what: "row" | "letter", e: PointerEvent): number {
    const r = this.host.getBoundingClientRect();
    if (what === "row") {
      const y = e.clientY - r.top - this.HEAD;
      const at = Math.round((y < this.heldRows * this.ROW ? y : y + this.host.scrollTop) / this.ROW);
      return Math.max(0, Math.min(this.view.lines.length, at));
    }
    const at = e.clientX - r.left;
    const x = at < this.#lefts[this.#held] ? at : at + this.host.scrollLeft;
    let best = 0;
    for (let i = 1; i < this.#lefts.length; i++)
      if (Math.abs(this.#lefts[i] - x) < Math.abs(this.#lefts[best] - x)) best = i;
    return best;
  }
  #mark0: HTMLElement | null = null;
  #dropAt(what: "row" | "letter" | null, to = 0): void {
    this.#mark0?.remove();
    this.#mark0 = null;
    if (!what) return;
    const m = (this.#mark0 = el("div", `drop is-${what}`));
    const { host, HEAD, ROW } = this;
    if (what === "row") m.style.top = `${HEAD + to * ROW + (to <= this.heldRows ? host.scrollTop : 0)}px`;
    else m.style.left = `${this.#lefts[to] + (to <= this.#held ? host.scrollLeft : 0)}px`;
    this.#in.append(m);
  }
  // Near an edge, what's dragged scrolls it.
  #nudge(e: PointerEvent): void {
    const { host } = this;
    const r = host.getBoundingClientRect();
    if (e.clientY > r.bottom - 20) host.scrollTop += this.ROW;
    else if (e.clientY < r.top + this.HEAD && e.clientY > 0) host.scrollTop -= this.ROW;
    if (e.clientX > r.right - 20) host.scrollLeft += 40;
    else if (e.clientX < r.left + this.#gutter) host.scrollLeft -= 40;
  }
  #drag: Drag | null = null;
  /** What's dragged is given up, and nothing comes of it. -> whether anything was. */
  stop(): boolean {
    const d = this.#drag;
    this.#drag = null;
    this.#dropAt(null);
    if (d?.way === "size") this.#draws.resize(d.from.x, d.width, false);
    return !!d;
  }
  #pointing(): void {
    const { host } = this;
    host.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const start = { x: e.clientX, y: e.clientY, width: 0, gap: null };
      const target = e.target as Element;
      const size = target.closest<HTMLElement>(".size");
      if (size) {
        const x = Number(size.parentElement!.dataset.x);
        this.#drag = { ...start, way: "size", from: { line: 0, x, what: "letter" }, width: this.width(x) };
        return e.preventDefault();
      }
      // A finger that scrolls doesn't select: one that taps does.
      if (e.pointerType === "touch" || target.closest("a,button,input,textarea")) return;
      const from = this.hit(target);
      if (!from) return;
      if (this.#draws.picks(from, !e.shiftKey)) {
        this.#drag = { ...start, way: "pick", from };
        return e.preventDefault();
      }
      const way = this.view.edits && !e.shiftKey && this.whole(from) ? "move" : "select";
      this.#drag = { ...start, way, from };
      if (way === "select") this.select(from, e.shiftKey);
    });
    const wide = (d: Drag, e: PointerEvent) => Math.max(24, Math.min(WIDEST, d.width + e.clientX - d.x));
    addEventListener("pointermove", (e) => {
      const d = this.#drag;
      if (!d) return;
      if (d.way === "size") {
        // Not as it's pressed: twice there is something else.
        if (!host.hasPointerCapture(e.pointerId)) host.setPointerCapture(e.pointerId);
        return this.#draws.resize(d.from.x, wide(d, e), false);
      }
      if (!(e.buttons & 1)) return void this.stop();
      if (d.way === "move") {
        if (d.gap == null && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
        const what = d.from.what as "row" | "letter";
        this.#nudge(e);
        d.gap = this.#between(what, e);
        return this.#dropAt(what, d.gap);
      }
      if (e.target instanceof Node && !host.contains(e.target)) return this.#nudge(e);
      const h = this.hit(e.target);
      if (!h || h.what !== d.from.what || h.what === "all") return;
      if (d.way === "pick") this.#draws.picks(h, false);
      else this.select(h, true);
    });
    addEventListener("pointerup", (e) => {
      const d = this.#drag;
      this.#drag = null;
      this.#dropAt(null);
      if (d?.way === "size" && e.clientX !== d.x) this.#draws.resize(d.from.x, wide(d, e), true);
      if (d?.way !== "move") return;
      const a = this.area;
      const [to, what] = [d.gap, d.from.what as "row" | "letter"];
      if (to == null) this.select(d.from);
      else if (what === "row" ? to < a.top || to > a.bottom + 1 : to < a.left || to > a.right + 1)
        this.#draws.drop(what, a, to);
    });
    addEventListener("pointercancel", () => this.stop());
    // A browser makes a press of the mouse of a tap once that's over. It would end what's typed, which draws the cells anew, and
    // an iPhone makes no click of a tap on one that isn't there any more.
    host.addEventListener("mousedown", (e) => {
      if (byFinger() && !(e.target as Element).closest("input,textarea")) e.preventDefault();
    });
    host.addEventListener("click", (e) => {
      if (!byFinger() || (e.target as Element).closest("a,button,input,textarea,.size")) return;
      this.#draws.tapped(this.hit(e.target));
    });
  }
  /** The arrows and the keys like them. -> whether it was one. */
  key(e: KeyboardEvent, far: boolean): boolean {
    const p = e.shiftKey ? this.#to : this.#from;
    const page = Math.max(1, Math.floor((this.host.clientHeight - this.HEAD) / this.ROW) - this.heldRows - 1);
    const last = { line: this.view.lines.length - 1, x: this.view.columns.length - 1 };
    const step = (down: number, right: number) => (far ? this.#edge(p, down, right) : this.#next(p, down, right));
    let to: Place | null = null;
    if (e.key === "ArrowDown") to = step(1, 0);
    else if (e.key === "ArrowUp") to = step(-1, 0);
    else if (e.key === "ArrowRight") to = step(0, 1);
    else if (e.key === "ArrowLeft") to = step(0, -1);
    else if (e.key === "PageDown") to = { line: p.line + page, x: p.x };
    else if (e.key === "PageUp") to = { line: p.line - page, x: p.x };
    else if (e.key === "Home") to = { line: far ? 0 : p.line, x: 0 };
    else if (e.key === "End") to = { line: far ? last.line : p.line, x: last.x };
    if (!to) return false;
    if (e.shiftKey) this.extend(to.line, to.x);
    else this.go(to.line, to.x);
    // A frozen cell is in view wherever the others are.
    if (e.key === "Home") this.host.scrollTo({ left: 0, ...(far ? { top: 0 } : {}) });
    return true;
  }
  // With ⌘, to the end of the cells that hold something, or to the next that does.
  #edge(p: Place, dy: number, dx: number): Place {
    const { lines, columns } = this.view;
    const has = (line: number, x: number) => this.cellAt(line, x) != null;
    let { line, x } = p;
    const inside = () => line + dy >= 0 && line + dy < lines.length && x + dx >= 0 && x + dx < columns.length;
    const step = () => ((line += dy), (x += dx));
    if (inside()) step();
    const on = has(line, x);
    while (inside() && (on ? has(line + dy, x + dx) : !has(line, x))) step();
    return { line, x };
  }
}

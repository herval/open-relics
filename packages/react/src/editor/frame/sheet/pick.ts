// The chart that's picked. It's dragged to other cells, and made bigger or smaller by its corners and edges; what it shows is
// outlined in the cells; and it has buttons of its own beside it. By the keyboard the arrows move it, and with Shift they
// make it bigger or smaller; Enter opens what it shows (details.ts), and Delete takes it out.
//
// A chart lies over no cell that holds something, and over no other chart: so one that's dragged goes to the nearest free
// place, and one that grows, as far as there's room.

import { palette } from "../../../plot.js";
import { markOf } from "../../../sheet-looks.js";
import { rowsIn } from "../../workbook/book.js";
import { COLUMNS_MAX, rangeOf, ROWS_MAX } from "../../workbook/cells.js";
import type { Area, Tab } from "../../workbook/cells.js";
import { kindOf, KINDS, seriesOf, withKind } from "../../workbook/chart.js";
import { lineAt } from "../../workbook/lines.js";
import type { Kind } from "../../workbook/chart.js";
import { chartsOf } from "../../workbook/looks.js";
import type { Placed } from "../../workbook/looks.js";
import { rangeAt } from "../../workbook/refs.js";
import { Room } from "../../workbook/tidy.js";
import { byFinger, composes, draws, el, iconButton, keyOf, menu } from "../ui.js";
import type { At, Item } from "../ui.js";
import type { Box, Charts } from "./charts.js";
import { changeOf, KIND } from "./details.js";
import type { Details } from "./details.js";
import type { Grid } from "./grid.js";
import type { Store } from "./store.js";

draws({
  edit: '<path d="M4.8 19.2l1-3.9L15.9 5.2a2 2 0 0 1 2.9 2.9L8.7 18.2z"/>',
  bin: '<path d="M5 7.3h14M9.8 7V4.8h4.4V7M7 7.5l.8 11.7h8.4L17 7.5M10.3 11v4.6M13.7 11v4.6"/>',
});
const SIDES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
type Side = (typeof SIDES)[number];
const LEAST = { w: 120, rows: 3 }; // smaller, there's nothing to see or to take hold of
const BAND = 24; // so near an edge, what's dragged scrolls the sheet

interface Does {
  store: Store;
  grid: Grid;
  charts: Charts;
  details: Details;
  over: HTMLElement;
  tab(): Tab;
  /** Where a row is among the lines that are shown, and which row a line is: past the last ones too. */
  lineOf(row: number): number;
  rowOf(line: number): number;
  /** Where some lines and columns are, among what lies over the cells. */
  boxOf(lines: Area): Box;
  toGrid(): void;
  back(again: boolean): void;
  /** Another one is picked, or none, or it's somewhere else. */
  changed(): void;
}
interface Drag {
  id: number;
  side: Side | null; // null: all of it
  from: Area;
  // Where the pointer was among the cells, and where it is on the screen.
  start: { x: number; y: number };
  at: { x: number; y: number };
  room: Room;
  asked: string;
  to: Area | null; // null: it isn't dragged yet
}

export class Picked {
  /** The chart's name in its tab. */
  name: string | null = null;
  #d: Does;
  #frame = el("div", "pick");
  #ghost = el("div", "ghost");
  #bar = el("div", "chart-bar");
  #kinds = new Map<Kind, HTMLButtonElement>();
  #lines = el("div", "outlines");
  #wide = 0; // in pixels: it stays about as wide, whatever columns it's moved to
  #drag: Drag | null = null;
  #dragged = false;
  #pressed = false; // on a chart, before that was picked
  constructor(d: Does) {
    this.#d = d;
    const { grid, over } = d;
    for (const side of SIDES) {
      const handle = el("i", "handle");
      handle.dataset.side = side;
      this.#frame.append(handle);
    }
    this.#ghost.hidden = true;
    grid.laid.append(this.#frame, this.#ghost);
    this.#bar.setAttribute("role", "toolbar");
    this.#bar.setAttribute("aria-label", "Chart");
    for (const kind of KINDS) {
      const b = iconButton(kind, KIND[kind], () => this.#as(kind));
      this.#kinds.set(kind, b);
    }
    const [edit, bin] = [
      iconButton("edit", "Edit chart", () => this.edit()),
      iconButton("bin", "Delete chart", () => this.remove()),
    ];
    this.#bar.append(...this.#kinds.values(), el("hr"), edit, bin);
    // The keyboard has them all by keys of the chart's own.
    for (const b of this.#bar.querySelectorAll("button")) b.tabIndex = -1;
    over.append(this.#lines, this.#bar);
    this.#hears(grid);
    this.draw();
  }

  /* ---------- what's picked ---------- */

  get #one(): Placed | undefined {
    const { store, tab } = this.#d;
    return this.name === null ? undefined : chartsOf(store.book, tab()).find(({ name }) => name === this.name);
  }
  /** The cells that it lies over, or would where it's dragged to. */
  get area(): Area | null {
    return this.#drag?.to ?? this.#one?.area ?? null;
  }
  pick(name: string): void {
    const figure = this.#d.charts.figure(name);
    if (!name || !figure) return;
    if (this.name !== name) {
      this.name = name;
      this.#measure();
      if (this.#d.details.isOpen) this.#d.details.open(name);
      this.draw();
      this.#d.changed();
    }
    if (document.activeElement !== figure) figure.focus({ preventScroll: true });
  }
  /** None is. */
  off(): void {
    if (this.name === null) return;
    this.#drop(false);
    this.name = null;
    this.#d.details.close();
    this.draw();
    this.#d.changed();
  }
  /** The keyboard goes to it. -> whether there is one. */
  home(): boolean {
    const figure = this.name === null ? null : this.#d.charts.figure(this.name);
    if (!figure) return false;
    if (!this.#d.details.home()) figure.focus({ preventScroll: true });
    return true;
  }
  /** Scrolled to where one is. */
  reveal(name = this.name): void {
    const { store, tab, grid } = this.#d;
    const one = chartsOf(store.book, tab()).find((chart) => chart.name === name);
    if (one) grid.reveal(this.#boxOf(one.area));
    this.place();
  }
  edit(): void {
    if (this.name === null) return;
    this.#d.details.open(this.name, true);
    this.draw();
    // There's less room beside it by the next time that it's drawn.
    requestAnimationFrame(() => requestAnimationFrame(() => this.reveal()));
  }

  /* ---------- how it's shown ---------- */

  #boxOf(a: Area): Box {
    const top = this.#d.lineOf(a.top);
    return this.#d.boxOf({ ...a, top, bottom: top + a.bottom - a.top });
  }
  #to(box: HTMLElement, { x, y, w, h }: Box): void {
    Object.assign(box.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  }
  draw(): void {
    const { grid, details, charts } = this.#d;
    const one = this.#one;
    const isGone = this.name !== null && !one;
    if (isGone) {
      this.off();
      // Whoever had the keyboard there is at the cells again. A page that hasn't got it takes it from nobody.
      if (document.hasFocus() && document.activeElement === document.body) this.#d.toGrid();
      return;
    }
    grid.host.classList.toggle("has-pick", !!one);
    this.#frame.hidden = !one;
    this.#bar.hidden = !one || details.isOpen || !!this.#drag?.to;
    for (const box of grid.laid.querySelectorAll(".chart.is-picked")) box.classList.remove("is-picked");
    if (!one) return void this.#lines.replaceChildren();
    const figure = charts.figure(one.name);
    figure?.classList.add("is-picked");
    for (const cls of ["is-left", "is-top"]) this.#frame.classList.toggle(cls, !!figure?.classList.contains(cls));
    this.#to(this.#frame, this.#boxOf(one.area));
    const kind = kindOf(one.chart);
    for (const [its, b] of this.#kinds) b.setAttribute("aria-pressed", String(its === kind));
    details.draw();
    this.place();
  }
  /** What goes along as the sheet is scrolled: its buttons, and the outlines of its cells. */
  place(): void {
    const { grid } = this.#d;
    const one = this.#one;
    if (!one) return;
    this.#outline(one);
    if (this.#bar.hidden) return;
    const { pane, host } = grid;
    const { x, y, w, h } = this.#boxOf(one.area);
    const [left, top] = [x - host.scrollLeft, pane.top + y - host.scrollTop];
    const [wide, high] = [this.#bar.offsetWidth, this.#bar.offsetHeight];
    const isSeen = left < pane.right && left + w > 0 && top < pane.bottom && top + h > pane.top;
    const [over, under] = [top - high - 10, top + h + 10];
    const at = over >= pane.top + 4 ? over : under + high <= pane.bottom - 4 ? under : Math.max(top, pane.top) + 8;
    this.#bar.classList.toggle("is-off", !isSeen);
    Object.assign(this.#bar.style, {
      left: `${Math.max(4, Math.min(left, pane.right - wide - 4))}px`,
      top: `${at}px`,
    });
  }
  // The cells that it shows, in the colors that it shows them.
  #outline({ chart }: Placed): void {
    const { grid, store, tab, lineOf, details } = this.#d;
    const { book } = store;
    const t = tab();
    const rows = rowsIn(book, t.id).length;
    const now = details.picking;
    const of = (name: string, range: unknown): unknown => (now?.of === name ? now.range : range);
    const all = seriesOf(chart);
    const colorAt = (i: number, color?: unknown) => markOf(color) ?? palette[i % palette.length];
    const lines = [
      [of("x", chart.x), "var(--soft)"],
      ...all.map(([name, one], i) => [of(name, one.values), colorAt(i, one.color)]),
      ...(now?.of === null ? [[now.range, colorAt(all.length)]] : []),
    ];
    const boxes = lines.flatMap(([range, color]) => {
      const line = lineAt(range, t.id, book);
      if (!line || line.tab !== t.id || line.bottom >= rows) return [];
      const [top, end] = [lineOf(line.top), lineOf(line.bottom + 1)];
      const at = end > top ? grid.rect({ ...line, top, bottom: end - 1 }) : null;
      if (!at) return [];
      const box = el("div");
      box.style.setProperty("--o", String(color));
      this.#to(box, { x: at.left, y: at.top, w: at.width, h: at.height });
      return [box];
    });
    this.#lines.replaceChildren(...boxes);
  }

  /* ---------- what's done to it ---------- */

  #as(kind: Kind): void {
    const { store, tab } = this.#d;
    const one = this.#one;
    if (!one) return;
    const to = changeOf(one.chart, withKind(store.book, tab(), one.chart, kind));
    store.make([{ kind: "setChart", tab: tab().id, chart: one.name, to }]);
    this.home();
  }
  /** It's taken out. */
  remove(): void {
    const { store, tab, toGrid } = this.#d;
    const one = this.#one;
    if (!one) return;
    this.off();
    store.make([{ kind: "deleteChart", tab: tab().id, chart: one.name }]);
    toGrid();
  }
  #menu(at: At): void {
    const one = this.#one;
    if (!one) return;
    const kind = kindOf(one.chart);
    const as = (its: Kind): Item => ({ label: KIND[its], on: its === kind, run: () => this.#as(its) });
    menu(at, [
      ...KINDS.map(as),
      null,
      { label: "Edit", run: () => this.edit() },
      { label: "Delete", bad: true, run: () => this.remove() },
    ]);
  }
  #put(area: Area, join = ""): void {
    const { store, tab } = this.#d;
    const one = this.#one;
    if (!one || rangeOf(area) === rangeOf(one.area)) return;
    const [t, name] = [tab().id, one.name];
    const at = rangeAt(area, t, store.book);
    store.make([{ kind: "setChart", tab: t, chart: name, to: { at } }], join && `${join} ${t}/${name}`);
    if (join) this.reveal();
  }

  /* ---------- to other cells ---------- */

  #measure(): void {
    const { grid } = this.#d;
    const area = this.#one?.area;
    if (area) this.#wide = grid.left(area.right + 1) - grid.left(area.left);
  }
  // The edge of a column that's nearest to a place, from the left of all of them.
  #edgeAt(px: number): number {
    const { grid } = this.#d;
    let x = 0;
    while (x < COLUMNS_MAX && grid.left(x + 1) <= px) x++;
    return x < COLUMNS_MAX && px - grid.left(x) > grid.left(x + 1) - px ? x + 1 : x;
  }
  // As big as it is, from another cell on.
  #at(top: number, left: number, { bottom, top: first }: Area): Area {
    const [high, x] = [bottom - first, Math.max(0, Math.min(left, COLUMNS_MAX - 1))];
    const right = Math.max(x, this.#edgeAt(this.#d.grid.left(x) + this.#wide) - 1);
    const y = Math.max(0, Math.min(top, ROWS_MAX - 1 - high));
    return { top: y, bottom: y + high, left: x, right };
  }
  // With its sides where `to` has them, or as far that way as there's room. One that goes in has room.
  #grown(area: Area, to: Area, room: Room): Area {
    let out = area;
    for (const side of ["left", "right", "top", "bottom"] as const) {
      const step = Math.sign(to[side] - out[side]);
      const isOut = side === "left" || side === "top" ? step < 0 : step > 0;
      while (out[side] !== to[side]) {
        const next = { ...out, [side]: out[side] + step };
        const other = { left: "right", right: "left", top: "bottom", bottom: "top" }[side];
        if (isOut && !room.isFree({ ...next, [other]: next[side] })) break;
        out = next;
      }
    }
    return out;
  }
  // By the arrows: to the next place that way where it has room, over what's between.
  #step(right: number, down: number): void {
    const { store, tab, lineOf, rowOf } = this.#d;
    const one = this.#one;
    if (!one) return;
    const room = new Room(store.book, tab(), one.name);
    const line = lineOf(one.area.top);
    for (let n = 1; ; n++) {
      const [y, x] = [line + n * down, one.area.left + n * right];
      if (y < 0 || x < 0) return;
      const at = this.#at(rowOf(y), x, one.area);
      if (at.left !== x || at.top !== rowOf(y) || at.right >= COLUMNS_MAX) return;
      if (room.isFree(at)) return this.#put(at, "move");
    }
  }
  #size(right: number, down: number): void {
    const { store, tab, grid } = this.#d;
    const one = this.#one;
    if (!one) return;
    const { area } = one;
    const to = {
      ...area,
      right: Math.min(COLUMNS_MAX - 1, area.right + right),
      bottom: Math.min(ROWS_MAX - 1, area.bottom + down),
    };
    if (to.right < to.left || (right < 0 && grid.left(to.right + 1) - grid.left(to.left) < LEAST.w)) return;
    if (down < 0 && to.bottom - to.top + 1 < LEAST.rows) return;
    this.#put(this.#grown(area, to, new Room(store.book, tab(), one.name)), "size");
    this.#measure();
  }

  #goes(): void {
    const d = this.#drag;
    if (!d) return;
    const { grid, lineOf, rowOf } = this.#d;
    const { host, ROW } = grid;
    const [dx, dy] = [d.at.x + host.scrollLeft - d.start.x, Math.round((d.at.y + host.scrollTop - d.start.y) / ROW)];
    const { from, side, room } = d;
    if (!side) {
      const line = Math.max(0, lineOf(from.top) + dy);
      const at = this.#at(rowOf(line), this.#edgeAt(grid.left(from.left) + dx), from);
      if (d.asked !== rangeOf(at)) [d.asked, d.to] = [rangeOf(at), room.near(at)];
    } else {
      const to = { ...from };
      const isWide = () => grid.left(to.right + 1) - grid.left(to.left) >= Math.min(LEAST.w, this.#wide);
      const high = Math.min(LEAST.rows, from.bottom - from.top + 1) - 1;
      if (side.includes("w")) {
        to.left = Math.max(0, Math.min(from.right, this.#edgeAt(grid.left(from.left) + dx)));
        while (to.left && !isWide()) to.left--;
      }
      if (side.includes("e")) {
        to.right = Math.min(COLUMNS_MAX, Math.max(from.left + 1, this.#edgeAt(grid.left(from.right + 1) + dx))) - 1;
        while (to.right < COLUMNS_MAX - 1 && !isWide()) to.right++;
      }
      if (side.includes("n")) to.top = Math.max(0, Math.min(from.bottom - high, from.top + dy));
      if (side.includes("s")) to.bottom = Math.min(ROWS_MAX - 1, Math.max(from.top + high, from.bottom + dy));
      if (d.asked !== rangeOf(to)) [d.asked, d.to] = [rangeOf(to), this.#grown(from, to, room)];
    }
    this.#ghost.hidden = false;
    this.#to(this.#ghost, this.#boxOf(d.to!));
    this.#bar.hidden = true;
    this.#d.changed();
  }
  // Held near an edge, it goes on that way.
  #scrolls(): void {
    const d = this.#drag;
    if (!d?.to) return;
    const { host, pane } = this.#d.grid;
    const { left, top } = host.getBoundingClientRect();
    const by = (at: number, from: number, to: number): number =>
      Math.round(Math.max(-16, Math.min(0, (at - from - BAND) / 2)) + Math.min(16, Math.max(0, (at - to + BAND) / 2)));
    const was = [host.scrollLeft, host.scrollTop];
    host.scrollLeft += by(d.at.x - left, pane.left, pane.right);
    host.scrollTop += by(d.at.y - top, pane.top, pane.bottom);
    if (was[0] !== host.scrollLeft || was[1] !== host.scrollTop) this.#goes();
    requestAnimationFrame(() => this.#scrolls());
  }
  // -> whether it was dragged. `keep`: it stays there.
  #drop(keep: boolean): boolean {
    const d = this.#drag;
    this.#drag = null;
    if (!d?.to) return false;
    this.#dragged = true;
    this.#ghost.hidden = true;
    if (keep) this.#put(d.to);
    if (d.side) this.#measure();
    this.draw();
    this.#d.changed();
    return true;
  }

  /* ---------- by mouse, finger and keys ---------- */

  #nameAt(target: EventTarget | null): string | null {
    const e = target as Element | null;
    if (e?.closest?.(".pick")) return this.name;
    return e?.closest?.<HTMLElement>(".chart")?.dataset.chart ?? null;
  }
  #hears({ host, laid }: Grid): void {
    laid.addEventListener("pointerdown", (e) => {
      const name = this.#nameAt(e.target);
      if (!name || e.button !== 0) return;
      e.stopPropagation();
      // A finger scrolls the sheet by one that isn't picked: a tap picks it.
      if (e.pointerType === "touch" && name !== this.name) return;
      this.#pressed = true;
      this.pick(name);
      const area = this.#one?.area;
      if (!area) return;
      const { store, tab } = this.#d;
      const side = (e.target as Element).closest<HTMLElement>(".handle")?.dataset.side as Side | undefined;
      const at = { x: e.clientX, y: e.clientY };
      this.#drag = {
        ...{ id: e.pointerId, side: side ?? null, from: area, at, asked: "", to: null },
        start: { x: at.x + host.scrollLeft, y: at.y + host.scrollTop },
        room: new Room(store.book, tab(), name),
      };
    });
    addEventListener("pointerdown", () => (this.#dragged = this.#pressed = false), true);
    addEventListener("pointermove", (e) => {
      const d = this.#drag;
      if (!d || e.pointerId !== d.id) return;
      if (!(e.buttons & 1)) return void this.#drop(false);
      d.at = { x: e.clientX, y: e.clientY };
      if (!d.to) {
        if (Math.hypot(d.at.x + host.scrollLeft - d.start.x, d.at.y + host.scrollTop - d.start.y) < 5) return;
        laid.setPointerCapture(d.id);
        requestAnimationFrame(() => this.#scrolls());
      }
      this.#goes();
    });
    addEventListener("pointerup", (e) => {
      if (e.pointerId === this.#drag?.id) this.#drop(true);
    });
    addEventListener("pointercancel", () => this.#drop(false));
    // The chart has the keyboard, and not the grid around it.
    laid.addEventListener("mousedown", (e) => this.#nameAt(e.target) && e.preventDefault());
    // What follows a drag is no click on what's there.
    const over = (e: Event): void => {
      if (this.#dragged) e.stopPropagation();
      this.#dragged = false;
    };
    host.addEventListener("click", over, true);
    laid.addEventListener("click", (e) => {
      // Its frame is over it by the time that it's let go of, so the click is of neither.
      const name = this.#nameAt(e.target) ?? (this.#pressed ? this.name : null);
      if (!name) return;
      e.stopPropagation();
      if (!byFinger()) return;
      if (name === this.name) this.edit();
      else this.pick(name);
    });
    laid.addEventListener("dblclick", (e) => {
      if (!this.#nameAt(e.target)) return;
      e.stopPropagation();
      if (!byFinger()) this.edit();
    });
    laid.addEventListener("contextmenu", (e) => {
      const name = this.#nameAt(e.target);
      if (!name) return;
      e.preventDefault();
      e.stopPropagation();
      this.pick(name);
      this.#menu({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY });
    });
    laid.addEventListener("focusin", (e) => {
      const name = this.#nameAt(e.target);
      if (!name || name === this.name) return;
      this.pick(name);
      this.reveal();
    });
    laid.addEventListener("keydown", (e) => {
      if (this.name === null || composes(e) || !this.#key(e)) return;
      e.preventDefault();
      e.stopPropagation();
    });
  }
  #key(e: KeyboardEvent): boolean {
    const key = keyOf(e);
    const arrow = { arrowright: [1, 0], arrowleft: [-1, 0], arrowdown: [0, 1], arrowup: [0, -1] }[key];
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      if (key === "z") this.#d.back(e.shiftKey);
      else if (key === "y") this.#d.back(true);
      else return false;
      this.home() || this.#d.toGrid();
      return true;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    if (arrow) (e.shiftKey ? this.#size : this.#step).call(this, arrow[0], arrow[1]);
    else if (key === "enter" || key === "f2") this.edit();
    else if (key === "delete" || key === "backspace") this.remove();
    else if (key === "contextmenu" || (key === "f10" && e.shiftKey))
      this.#menu(this.#d.charts.figure(this.name!)!.getBoundingClientRect());
    else if (key === "escape") {
      if (!this.#drop(false)) this.#d.toGrid();
    } else return false;
    return true;
  }
}

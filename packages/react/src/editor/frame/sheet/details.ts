// What a chart shows, and how, in a panel beside the sheet: its kind, its title, the cells with its labels, and each of its
// series by its color, its name and its cells. What's typed is in the chart as it's typed, and cells once they're named.
// The sheet is there all the while: cells that are pressed while a field for cells has the keyboard go in it.

import { markOf } from "../../../sheet-looks.js";
import { palette } from "../../../plot.js";
import { put, same } from "../../rows.js";
import type { Row } from "../../rows.js";
import { rowsIn } from "../../workbook/book.js";
import { cellOf, isHead, newId, PLACE, SERIES_MAX } from "../../workbook/cells.js";
import type { Area, Tab } from "../../workbook/cells.js";
import {
  chartProblem,
  isFilled,
  isNumber,
  kindOf,
  KINDS,
  lineAt,
  NAME_MAX,
  nextLine,
  seriesOf,
  TITLE_MAX,
  withKind,
  withMore,
  withOne,
} from "../../workbook/chart.js";
import type { Kind } from "../../workbook/chart.js";
import { headerOf } from "../../workbook/filled.js";
import { withLine } from "../../workbook/guess.js";
import { chartsOf } from "../../workbook/looks.js";
import { isKept, rangeAt, rangeKept, rangeSaid } from "../../workbook/refs.js";
import { byFinger, composes, draws, el, icon, iconButton, keyOf } from "../ui.js";
import type { Grid, Hit } from "./grid.js";
import { pickColor } from "./hues.js";
import type { Store } from "./store.js";

draws({
  bar: '<path stroke-width="3" d="M6.5 18.5v-6M12 18.5v-13M17.5 18.5v-9"/>',
  stacked: '<path stroke-width="3.4" stroke-linecap="butt" d="M8 19.5v-5.4M8 12V8M16 19.5v-8M16 9.4V4.5"/>',
  line: '<path d="M4 16.5l4.8-6 4.4 3.6L20 6"/>',
  scatter:
    '<g fill="currentColor" stroke="none"><circle cx="6.5" cy="16.5" r="1.9"/><circle cx="11" cy="10.5" r="1.9"/><circle cx="15" cy="14" r="1.9"/><circle cx="18" cy="6.5" r="1.9"/></g>',
});
export const KIND: Record<Kind, string> = { bar: "Bar", stacked: "Stacked", line: "Line", scatter: "Scatter" };

/** What makes `chart` into `next` (edits.ts, `setChart`): the fields that are other ones, null for those that went. */
export function changeOf(chart: Row, next: Row): Row {
  const to: Row = {};
  for (const key of new Set([...Object.keys(chart), ...Object.keys(next)]))
    if (key !== PLACE && key !== "id" && !same(chart[key], next[key])) put(to, key, next[key] ?? null);
  return to;
}

interface Does {
  store: Store;
  grid: Grid;
  tab(): Tab;
  /** The chart is taken out. */
  remove(): void;
  back(again: boolean): void;
  /** Other cells are named, or it's closed. */
  changed(): void;
  /** The keyboard goes to the chart. */
  toChart(): void;
}
// A field that some cells are named in.
interface Cells {
  readonly input: HTMLInputElement;
  /** What the cells are of: "x", the name of a series, or null for one that there's only once it has them. */
  readonly of: string | null;
  /** What the chart has. Anything else there is somebody's who isn't done. */
  said: string;
  why: string;
}
interface One {
  readonly box: HTMLElement;
  readonly color: HTMLButtonElement;
  readonly name: HTMLInputElement;
  readonly out: HTMLButtonElement;
  readonly cells: Cells;
}

export class Details {
  #d: Does;
  #box = el("aside");
  #kinds = new Map<Kind, HTMLButtonElement>();
  #title = this.#field("Title", TITLE_MAX);
  #x: Cells;
  #across = el("span");
  #list = el("div", "series");
  #ones = new Map<string, One>();
  #fresh: One | null = null; // a series that names no cells yet
  #more = el("button", "quiet", "Add series");
  #note = el("p", "note");
  #name = "";
  #tab = "";
  // The field that cells which are pressed go in, and the first of them.
  #at: Cells | null = null;
  #from: Hit | null = null;
  #isPicking = false;
  #last: HTMLElement | null = null; // what had the keyboard here
  constructor(sheet: HTMLElement, d: Does) {
    this.#d = d;
    this.#x = this.#cells("Labels", "x");
    const box = this.#box;
    box.id = "chart";
    box.hidden = true;
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Chart");
    const head = el("header");
    head.append(
      el("b", "", "Chart"),
      iconButton("x", "Close", () => this.#leave()),
    );
    const kinds = el("div", "kinds");
    kinds.setAttribute("role", "group");
    kinds.setAttribute("aria-label", "Kind");
    for (const kind of KINDS) {
      const b = el("button", "kind");
      b.type = "button";
      b.innerHTML = icon(kind, 22);
      b.append(KIND[kind]);
      b.onclick = () => this.#set(withKind(d.store.book, d.tab(), this.#chart!, kind));
      this.#kinds.set(kind, b);
      kinds.append(b);
    }
    const field = (name: string | HTMLElement, input: HTMLElement): HTMLElement => {
      const label = el("label", "field");
      label.append(name, input);
      return label;
    };
    this.#title.oninput = () => this.#say({ title: this.#title.value.trim() || null }, "title");
    const titles = el("div", "heads");
    titles.append(el("span", "", "Series"), el("span", "", "Cells"));
    this.#list.setAttribute("role", "group");
    this.#list.setAttribute("aria-label", "Series");
    this.#more.type = "button";
    this.#more.onclick = () => this.#add();
    this.#note.id = "chart-note";
    this.#note.setAttribute("role", "status");
    const bin = el("button", "quiet is-bad", "Delete chart");
    bin.type = "button";
    bin.onclick = () => d.remove();
    const body = el("div", "body-of");
    body.append(
      kinds,
      field("Title", this.#title),
      field(this.#across, this.#x.input),
      titles,
      this.#list,
      this.#more,
      this.#note,
      bin,
    );
    box.append(head, body);
    sheet.append(box);
    this.#hears();
  }

  /* ---------- what it's about ---------- */

  get isOpen(): boolean {
    return !this.#box.hidden;
  }
  get #chart(): Row | undefined {
    const { store, tab } = this.#d;
    const t = tab();
    return t.id === this.#tab ? chartsOf(store.book, t).find(({ name }) => name === this.#name)?.chart : undefined;
  }
  /** `type`: the keyboard goes there. On a phone it would cover the half that's left: a field has it once it's tapped. */
  open(name: string, type = false): void {
    const tab = this.#d.tab().id;
    if (name !== this.#name || tab !== this.#tab) {
      this.#ends();
      [this.#name, this.#tab] = [name, tab];
      for (const { box } of this.#ones.values()) box.remove();
      this.#ones.clear();
      this.#x.said = this.#x.input.value = "";
    }
    this.#box.hidden = false;
    this.draw();
    if (type && !byFinger()) {
      this.#title.focus({ preventScroll: true });
      this.#title.select();
    }
  }
  close(): void {
    if (!this.isOpen) return;
    this.#ends();
    // What's hidden would keep the keyboard for a moment, or for good.
    if (this.#box.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.#box.hidden = true;
    this.#d.changed();
  }
  // It's done with this chart: what was typed for it is in it, if it can be, and no field waits for cells any more.
  #ends(): void {
    this.#finish();
    this.#noFresh();
    for (const cells of [this.#x, ...[...this.#ones.values()].map((one) => one.cells)]) this.#givesUp(cells);
    this.#at = this.#from = this.#last = null;
  }
  #leave(): void {
    this.close();
    this.#d.toChart();
  }
  /** The keyboard goes back to where it was here. -> whether it was. */
  home(): boolean {
    if (!this.isOpen || !this.#last?.isConnected) return false;
    this.#last.focus({ preventScroll: true });
    return true;
  }
  /** Whether cells that are pressed go in a field here. */
  get takes(): boolean {
    return this.isOpen && this.#at !== null;
  }
  /** The cells that are being picked, for what of the chart. */
  get picking(): { readonly of: string | null; readonly range: string } | null {
    if (!this.#isPicking || !this.#at) return null;
    const range = rangeKept(this.#at.input.value, this.#tab, this.#d.store.book);
    return range === null ? null : { of: this.#at.of, range };
  }

  /* ---------- how it's shown ---------- */

  draw(): void {
    const chart = this.isOpen ? this.#chart : undefined;
    if (!chart) return;
    const { store, tab } = this.#d;
    const [{ book }, t] = [store, tab()];
    const kind = kindOf(chart);
    for (const [its, b] of this.#kinds) b.setAttribute("aria-pressed", String(its === kind));
    this.#words(this.#title, chart.title);
    const across = kind === "scatter" ? "Across" : "Labels";
    this.#across.textContent = across;
    this.#x.input.setAttribute("aria-label", across);
    this.#x.input.placeholder = kind === "scatter" ? "A2:A9" : "None";
    this.#shows(this.#x, chart.x);
    const all = seriesOf(chart);
    for (const [name, { box }] of [...this.#ones])
      if (!all.some(([its]) => its === name)) {
        this.#ones.delete(name);
        this.#gone(box);
      }
    all.forEach(([name, one], i) => {
      const row = this.#ones.get(name) ?? this.#row(name);
      this.#ones.set(name, row);
      const says = headerOf(book, t, one.values);
      row.color.style.setProperty("--hue", String(markOf(one.color) ?? palette[i % palette.length]));
      this.#words(row.name, one.name);
      row.name.placeholder = (says.before && says.says) || `Series ${i + 1}`;
      this.#shows(row.cells, one.values);
      row.out.hidden = all.length === 1;
      row.box.setAttribute("aria-label", row.name.value || row.name.placeholder);
      if (this.#list.children[i] !== row.box) this.#list.insertBefore(row.box, this.#list.children[i] ?? null);
    });
    if (this.#fresh) this.#list.append(this.#fresh.box);
    this.#more.hidden = !!this.#fresh || all.length >= SERIES_MAX;
    this.#hint();
  }
  // The words in a field, unless they're those already: a space at their end is on its way to another word.
  #words(input: HTMLInputElement, says: unknown): void {
    const to = typeof says === "string" ? says : "";
    if (input.value.trim() !== to.trim() || (input.value !== to && document.activeElement !== input)) input.value = to;
  }
  #shows(cells: Cells, range: unknown): void {
    const said = isKept(range) ? this.#said(range) : "";
    const { input } = cells;
    if (input.value === cells.said || (cells.said !== said && !cells.why && document.activeElement !== input))
      input.value = said;
    cells.said = said;
    if (input.value === said) this.#refused(cells, "");
  }
  // One cell is that, and not all from it to itself.
  #said(range: string): string {
    const said = rangeSaid(range, this.#tab, this.#d.store.book) ?? "";
    return said.replace(/([A-Z]+\d+):\1$/, "$1");
  }
  // What had the keyboard in a series that's gone leaves it to what's there.
  #gone(box: HTMLElement): void {
    const had = box.contains(document.activeElement);
    if (this.#at && box.contains(this.#at.input)) this.#at = this.#from = null;
    if (this.#last && box.contains(this.#last)) this.#last = null;
    box.remove();
    if (had) this.#title.focus({ preventScroll: true });
  }
  #hint(): void {
    const all = [
      this.#x,
      ...[...this.#ones.values()].map(({ cells }) => cells),
      ...(this.#fresh ? [this.#fresh.cells] : []),
    ];
    const why = this.#at?.why || (this.#at ? "" : all.find((one) => one.why)?.why);
    const way = byFinger()
      ? "For its cells, tap in a field, then the first cell and the last."
      : "For its cells, press in a field, then drag over them. Or type them, like B2:B9.";
    const says = why || way;
    this.#note.classList.toggle("is-bad", !!why);
    if (this.#note.textContent !== says) this.#note.textContent = says;
  }
  #refused(cells: Cells, why: string): void {
    cells.why = why;
    if (why) cells.input.setAttribute("aria-invalid", "true");
    else cells.input.removeAttribute("aria-invalid");
  }
  // What the chart has is there again.
  #givesUp(cells: Cells): void {
    cells.input.value = cells.said;
    this.#refused(cells, "");
  }

  /* ---------- its fields ---------- */

  #field(label: string, most: number): HTMLInputElement {
    const input = el("input");
    Object.assign(input, { type: "text", maxLength: most, autocomplete: "off", enterKeyHint: "done" });
    input.setAttribute("aria-label", label);
    return input;
  }
  #cells(label: string, of: string | null): Cells {
    const input = this.#field(label, 300);
    input.classList.add("cells");
    input.spellcheck = false;
    input.setAttribute("autocapitalize", "characters");
    input.setAttribute("aria-describedby", "chart-note");
    input.placeholder = "B2:B9";
    const cells: Cells = { input, of, said: "", why: "" };
    input.onfocus = () => {
      [this.#at, this.#from] = [cells, null];
      this.#hint();
    };
    input.oninput = () => {
      this.#from = null;
      this.#refused(cells, "");
      this.#hint();
    };
    input.onblur = () => {
      if (this.#at === cells) this.#at = this.#from = null;
      this.#isPicking = false;
      this.#apply(cells);
      this.#hint();
    };
    return cells;
  }
  #row(name: string | null): One {
    const box = el("div", "one");
    box.setAttribute("role", "group");
    const color = el("button", "dot");
    color.type = "button";
    color.title = "Color";
    color.setAttribute("aria-label", "Color");
    color.onclick = () => name !== null && this.#dye(name, color);
    const words = this.#field("Name", NAME_MAX);
    words.oninput = () => {
      if (name !== null) this.#one(name, { name: words.value.trim() || undefined }, `name ${name}`);
    };
    const out = iconButton("x", "Remove", () => (name === null ? this.#noFresh(true) : this.#take(name)));
    const cells = this.#cells("Cells", name);
    box.append(color, words, cells.input, out);
    return { box, color, name: words, out, cells };
  }

  /* ---------- what's done to it ---------- */

  #set(next: Row, join = ""): boolean {
    const { store, tab } = this.#d;
    const chart = this.#chart;
    if (!chart) return false;
    const edit = { kind: "setChart", tab: tab().id, chart: this.#name, to: changeOf(chart, next) } as const;
    return !!store.make([edit], join && `${join} ${tab().id}/${this.#name}`);
  }
  #say(to: Row, join: string): void {
    const chart = this.#chart;
    if (chart) this.#set({ ...chart, ...to }, join);
  }
  #one(name: string, to: Row, join = ""): void {
    const chart = this.#chart;
    if (chart) this.#set(withOne(chart, name, to), join);
  }
  #dye(name: string, at: HTMLElement): void {
    const one = seriesOf(this.#chart ?? {}).find(([its]) => its === name)?.[1];
    if (!one) return;
    this.#last = at; // Safari gives a button that's pressed no keyboard
    const now = typeof one.color === "string" ? one.color : undefined;
    pickColor(at.getBoundingClientRect(), "Color", "line", now, (to) => this.#one(name, { color: to ?? undefined }));
  }
  #take(name: string): void {
    const chart = this.#chart;
    if (!chart) return;
    const names = seriesOf(chart).map(([its]) => its);
    const next = names[names.indexOf(name) + 1] ?? names[names.indexOf(name) - 1];
    // It isn't there to have the keyboard, once it's gone.
    this.#ones.get(next)?.name.focus({ preventScroll: true });
    if (byFinger()) (document.activeElement as HTMLElement | null)?.blur();
    this.#set(withOne(chart, name, null));
  }
  // The numbers beside those that it has, or where there are no more, a line to name some in.
  #add(): void {
    const { store, tab } = this.#d;
    const chart = this.#chart;
    if (!chart) return;
    const range = nextLine(store.book, tab(), chart);
    if (range !== null && this.#set(withMore(chart, this.#named(range)))) {
      if (this.#more.hidden) [...this.#ones.values()].at(-1)?.cells.input.focus({ preventScroll: true });
      return;
    }
    this.#fresh = this.#row(null);
    this.#fresh.name.hidden = true;
    this.#fresh.box.setAttribute("aria-label", "New series");
    this.draw();
    this.#fresh.cells.input.focus();
  }
  #noFresh(isAsked = false): void {
    if (!this.#fresh) return;
    const { box } = this.#fresh;
    this.#fresh = null;
    this.#gone(box);
    if (isAsked) this.draw();
  }
  // A series of some cells, called what's above them, where the reader doesn't see that by itself.
  #named(values: string): Row {
    const { store, tab } = this.#d;
    const { says, before } = headerOf(store.book, tab(), values);
    return { values, ...(says && !before ? { name: says } : {}) };
  }

  /* ---------- its cells ---------- */

  // What's in a field for cells is what the chart shows, if it can be.
  #apply(cells: Cells): void {
    const { store, tab } = this.#d;
    const chart = this.#chart;
    const said = cells.input.value.trim();
    if (!chart || said === cells.said) return void (cells.input.value = cells.said);
    const [{ book }, t, isFresh] = [store, tab(), cells.of === null];
    if (!said && cells.of !== "x") return void (cells.input.value = cells.said); // a series has some
    const range = said ? rangeKept(this.#whole(said, cells) ?? said, t.id, book) : undefined;
    if (range === null) return this.#refused(cells, `“${said}” isn't a range of cells, like B2:B9.`);
    const name = cells.of ?? newId("s");
    const next =
      range === undefined
        ? { ...chart, x: undefined }
        : isFresh
          ? withMore(chart, this.#named(range), name)
          : withLine(book, t, chart, name, range);
    const why = chartProblem(book, t, next, chart, name);
    if (why) return this.#refused(cells, why);
    this.#refused(cells, "");
    cells.said = said;
    if (isFresh) this.#noFresh();
    this.#set(next);
    this.draw();
  }
  // "B", or "B:B": all of a column.
  #whole(said: string, cells: Cells): string | null {
    const [, one, other] = /^\$?([a-z]{1,2})(?::\$?([a-z]{1,2}))?$/i.exec(said) ?? [];
    if (!one || (other && other.toUpperCase() !== one.toUpperCase())) return null;
    const x = [...one.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
    const { store, tab } = this.#d;
    return x < tab().columns.length ? rangeSaid(this.#column(x, cells), tab().id, store.book) : null;
  }
  // A column's cells: in the rows that the chart shows, or all of them under its header.
  #column(x: number, cells: Cells): string {
    const { store, tab } = this.#d;
    const [{ book }, t, chart] = [store, tab(), this.#chart ?? {}];
    const ranges = [seriesOf(chart).find(([name]) => name === cells.of)?.[1].values, chart.x];
    for (const range of [...ranges, ...seriesOf(chart).map(([, { values }]) => values)]) {
      const line = lineAt(range, t.id, book);
      if (line && line.tab === t.id && !line.across && line.last > line.first)
        return rangeAt({ ...line.area, left: x, right: x }, t.id, book, false, line.open);
    }
    const rows = rowsIn(book, t.id);
    const cell = (y: number) => cellOf(rows[y], t.columns[x].id);
    let top = 0;
    while (top < rows.length - 1 && isHead(rows[top])) top++;
    // Words over numbers are their header, whatever the row says it is.
    if (!top && isFilled(cell(0)) && !isNumber(cell(0)) && isNumber(cell(1))) top = 1;
    return rangeAt({ top, bottom: rows.length - 1, left: x, right: x }, t.id, book, false, true);
  }
  // A row's: in the columns that the chart shows, or all of its numbers.
  #line(y: number, cells: Cells): string | null {
    const { store, tab } = this.#d;
    const [{ book }, t, chart] = [store, tab(), this.#chart ?? {}];
    for (const range of [chart.x, ...seriesOf(chart).map(([, { values }]) => values)]) {
      const line = lineAt(range, t.id, book);
      if (line && line.tab === t.id && line.across) return rangeAt({ ...line.area, top: y, bottom: y }, t.id, book);
    }
    const row = rowsIn(book, t.id)[y];
    const has = t.columns.map(({ id }) => cellOf(row, id));
    const fits = cells.of === "x" ? isFilled : isNumber;
    const xs = has.flatMap((c, x) => (fits(c) ? [x] : []));
    return xs.length ? rangeAt({ top: y, bottom: y, left: xs[0], right: xs.at(-1)! }, t.id, book) : null;
  }
  /** Cells that are pressed, `first`, or dragged on to. -> whether they're for a field here. */
  picks(h: Hit, first: boolean): boolean {
    const cells = this.isOpen ? this.#at : null;
    if (!cells) return false;
    const { store, tab, grid } = this.#d;
    const [{ book }, t] = [store, tab()];
    const rows = rowsIn(book, t.id).length;
    const rowAt = (line: number) => Math.min(grid.view.lines[line]?.y ?? rows, rows - 1);
    let range: string | null = null;
    let isWhole = false;
    if (h.what === "letter") [range, isWhole] = [this.#column(h.x, cells), true];
    else if (h.what === "row") [range, isWhole] = [this.#line(rowAt(h.line), cells), true];
    else if (h.what === "cell") {
      // By finger the first is tapped, then the last.
      const isSecond = byFinger() && !!this.#from;
      const from = (first && !isSecond ? null : this.#from) ?? h;
      this.#from = isSecond ? null : from;
      isWhole = isSecond;
      // One line of them, whichever way it goes on.
      const [y0, y1] = [rowAt(from.line), rowAt(h.line)].sort((a, b) => a - b);
      const [x0, x1] = [from.x, h.x].sort((a, b) => a - b);
      const area: Area =
        y1 - y0 >= x1 - x0
          ? { top: y0, bottom: y1, left: from.x, right: from.x }
          : { top: rowAt(from.line), bottom: rowAt(from.line), left: x0, right: x1 };
      range = rangeAt(area, t.id, book);
    }
    if (range === null) return true;
    this.#refused(cells, "");
    cells.input.value = this.#said(range);
    this.#isPicking = true;
    if (isWhole && byFinger()) this.#picked();
    else this.#d.changed();
    return true;
  }
  #picked(): void {
    this.#isPicking = false;
    if (this.#at) this.#apply(this.#at);
    this.#hint();
    this.#d.changed();
  }
  // What's still being typed is done with.
  #finish(): void {
    const at = this.#at;
    this.#isPicking = false;
    if (at) this.#apply(at);
  }

  /* ---------- by keys ---------- */

  #hears(): void {
    const box = this.#box;
    // The mouse lets go of the cells.
    addEventListener("pointerup", () => this.#isPicking && !byFinger() && this.#picked());
    document.addEventListener("focusin", (e) => {
      const to = e.target as HTMLElement;
      if (box.contains(to)) this.#last = to;
      else if (!to.closest(".pop")) this.#last = null;
    });
    box.addEventListener("keydown", (e) => {
      if (composes(e)) return;
      const key = keyOf(e);
      const cells = this.#at;
      const isTyped = !!cells && cells.input.value !== cells.said;
      if (key === "escape") {
        if (cells && isTyped) {
          this.#givesUp(cells);
          this.#isPicking = false;
          this.#hint();
          this.#d.changed();
        } else this.#leave();
      } else if (key === "enter" && e.target instanceof HTMLInputElement) {
        if (cells) this.#picked();
        if (byFinger()) (e.target as HTMLElement).blur();
      } else if ((e.metaKey || e.ctrlKey) && !e.altKey && (key === "z" || key === "y") && !isTyped) {
        const at = e.target as HTMLElement;
        this.#d.back(key === "y" || e.shiftKey);
        // It goes on from the same field, unless what's undone was somewhere else.
        if (this.isOpen && at.isConnected) at.focus({ preventScroll: true });
        else this.#d.toChart();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    });
  }
}

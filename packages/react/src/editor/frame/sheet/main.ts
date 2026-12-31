// A sheet's page, in its frame: the cell you're at and all it holds across the top, the grid (grid.ts) with the charts over
// it (charts.ts), and the tabs under it. It's typed in (type.ts), and has its menus (menus.ts) and its buttons (tools.ts); a
// chart is picked (pick.ts), and what it shows is changed beside the sheet (details.ts). What's done is made into edits
// (change.ts) and sent (store.ts). What changes outside it shows as it does.

import { cellNumber } from "../../../sheet-cells.js";
import type { Column as SaidColumn, Row as SaidRow } from "../../../sheet-cells.js";
import { lookOf, rulesOf, todayIn } from "../../../sheet-looks.js";
import type { Rule } from "../../../sheet-looks.js";
import { formatNumber } from "../../../sheet-values.js";
import { same } from "../../rows.js";
import type { Row, Rows } from "../../rows.js";
import { cutPath, rowsIn, SHAPE, tabIn } from "../../workbook/book.js";
import type { Book } from "../../workbook/book.js";
import {
  address,
  cellOf,
  formatOf,
  frozenOf,
  isFormula,
  isHead,
  isPerson,
  rangeOf,
  ROWS_MAX,
  typeOf,
  valueOf,
  zoneOf,
} from "../../workbook/cells.js";
import type { Area, Column, Tab } from "../../workbook/cells.js";
import { mergedOf, readerRows, readerTab } from "../../workbook/looks.js";
import { addressed } from "../../workbook/refs.js";
import { blockFrom, saidOut, shownIn } from "../../workbook/words.js";
import type { Engine } from "../../messages.js";
import { ask, isAt, openLink, saveFile, send } from "../page.js";
import type { Hears } from "../page.js";
import { byFinger, composes, draws, el, homeBy, icon, iconButton, isOpen, keyOf, say, shut } from "../ui.js";
import type { At } from "../ui.js";
import { Change } from "./change.js";
import type { Copied } from "./change.js";
import { Charts, chartsIn } from "./charts.js";
import type { Box } from "./charts.js";
import { Details } from "./details.js";
import { drawCell, drawWhole, tick } from "./draw.js";
import { Finder } from "./find.js";
import { Grid } from "./grid.js";
import type { Block, Line } from "./grid.js";
import { Menus } from "./menus.js";
import { Picked } from "./pick.js";
import { sparkIn } from "./spark.js";
import { Store } from "./store.js";
import { Tools } from "./tools.js";
import { fromLeft, Typing } from "./type.js";

draws({
  find: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  more: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
});
document.body.insertAdjacentHTML(
  "beforeend",
  `<div id="app">
  <header id="bar"><span id="name"></span><div id="holds" tabindex="-1"></div><textarea id="type" rows="1" spellcheck="false" aria-label="Cell" hidden></textarea></header>
  <p id="stuck" role="status" hidden></p>
  <main id="sheet"><div id="grid" aria-label="Cells" aria-describedby="way"></div><div id="over"></div></main>
  <p id="way" hidden>Escape, then Tab, leaves the cells.</p>
  <p id="chart-way" hidden>Arrows move the chart, and with Shift they resize the chart. Enter changes what the chart shows, and Delete deletes the chart.</p>
  <footer id="foot"><nav id="tabs" role="tablist" aria-label="Tabs"></nav><span id="sum" role="status"></span></footer>
</div>`,
);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const [bar, name, holds, host, over, tabs, sum] = [
  $("bar"),
  $("name"),
  $("holds"),
  $("grid"),
  $("over"),
  $("tabs"),
  $("sum"),
];

// What whoever has it may do, and what the app does itself.
let can = { edit: true, values: false, people: false };
const store = new Store({
  send,
  changed: () => drawAll(),
  say: (text, undo) => say(text, undo ? { label: "Undo", run: () => back(false) } : undefined),
  edits: () => can.edit,
  worked: () => can.values,
  engine: () => ask<Engine>("engine", null),
  worker: (script) => new Worker(URL.createObjectURL(new Blob([script], { type: "text/javascript" }))),
});
let here = ""; // the tab you're on, by its id
const places = new Map<string, { line: number; x: number; top: number; left: number }>(); // where you were in each
const tab = (): Tab => tabIn(store.book, here) ?? store.book.shape.tabs[0];
const placeOf = (e: Element | null): At => (e ?? host).getBoundingClientRect();
const column = (head: boolean, col: Column): Column | undefined => (head ? undefined : col);
const toGrid = (): void => {
  if (!typing.wait()) host.focus({ preventScroll: true });
};

const grid: Grid = new Grid(host, {
  cell(box, { row }, col) {
    const c = cellOf(row, col.id);
    const spark = sparkIn(c, here, store.book);
    if (spark) box.append(spark);
    else if (c != null) drawCell(box, c, column(isHead(row), col), store.book.locale);
    else if (can.edit && row && !isHead(row) && typeOf(col) === "checkbox") box.append(tick(false));
  },
  // A blank line past the last has no colors yet, as it isn't in the reader.
  paint(box, { y, row }, col, x) {
    const look = row && lookOf(rules, row as unknown as SaidRow, col as unknown as SaidColumn, y, x);
    if (!look) return;
    if (look.background) box.style.backgroundColor = String(look.background);
    if (look.color) box.style.color = String(look.color);
    box.classList.toggle("is-inked", !!look.background);
  },
  letter(box, col, x) {
    const on = menus.filtered(tab(), col);
    box.classList.toggle("is-filtered", on);
    const b = iconButton(on ? "filter" : "down", "Column", () => menus.column(placeOf(b), x));
    b.className = "lm";
    b.tabIndex = -1;
    box.append(b);
    if (can.edit) box.append(el("span", "size"));
  },
  moved,
  placed() {
    over.style.width = `${host.clientWidth}px`;
    over.style.height = `${host.clientHeight}px`;
    typing.place();
    corners();
    if (charts.unsized && host.clientWidth) drawCharts();
    else picked.place();
  },
  picks: (h, first) => details.picks(h, first) || typing.picks(h, first),
  drop: (what, a, to) => change.drop(what, a, to),
  resize(x, width, done) {
    if (done) return change.setColumn(x, { width: Math.round(width) });
    const columns = grid.view.columns.map((c, i) => (i === x ? { ...c, width: Math.round(width) } : c));
    grid.set({ ...grid.view, columns });
    drawCharts();
  },
  add() {
    change.insertColumns(tab().columns.length);
    toGrid();
  },
  // A finger names the cell it taps in the formula that's typed, or in the field for a chart's cells, or goes there, and
  // what's typed is kept. Its second tap on a cell types in it, and on a row's number, its menu.
  tapped(h) {
    if (!can.edit) return h ? grid.select(h) : undefined;
    if (h && (details.picks(h, true) || typing.picks(h, true))) return;
    typing.commit(0, 0, false);
    if (!h) return;
    const again = h.what === "cell" && h.line === grid.at.line && h.x === grid.at.x && !grid.many;
    if (h.what === "row" && grid.whole(h))
      menus.row(placeOf(host.querySelector(`.r[data-i="${h.line}"] > .g`)), h.line);
    else if (h.what === "cell" && change.ticks(h.line, h.x)) {
      grid.select(h);
      change.tick(grid.area);
    } else if (again) typing.start();
    else grid.select(h);
  },
});
const charts = new Charts(grid.laid);
const details: Details = new Details($("sheet"), {
  store,
  grid,
  tab,
  remove: () => picked.remove(),
  back,
  changed: () => picked.draw(),
  toChart: () => void (picked.home() || toGrid()),
});
const picked: Picked = new Picked({
  store,
  grid,
  charts,
  details,
  over,
  tab,
  lineOf,
  rowOf,
  boxOf,
  toGrid,
  back,
  changed: moved,
});
const change = new Change(store, grid, tab);
const menus: Menus = new Menus({
  store,
  grid,
  change,
  tab,
  open,
  filtered: () => drawAll(),
  rename,
  save: saveFile,
  clip,
  clips: () => !!copied,
  looks: (at) => tools.items(at),
  edits: () => can.edit,
});
const typing: Typing = new Typing({
  grid,
  bar: $<HTMLTextAreaElement>("type"),
  over,
  book: () => store.book,
  tab,
  save: (line, x, what) => void change.put([{ line, x, ...what }], true),
  done(down, right) {
    toGrid();
    if (down || right) grid.step(down, right);
  },
  shown: holdsShown,
  options: (x) => menus.options(placeOf(host.querySelector(`.hd > .l[data-x="${x}"]`)), x),
  open,
  lost: (text) => say("The cell you were typing in was deleted.", { label: "Copy the text", run: () => copyWords(text) }),
  key: pressed,
  edits: () => can.edit,
  knows: () => can.people,
  people: (words) =>
    ask<unknown>("people", words).then(
      (all) => (Array.isArray(all) ? all.filter(isPerson) : []),
      () => [],
    ),
});
homeBy(() => void (picked.home() || toGrid()));
// The cells have the keyboard again, or what's typed in one: no chart is picked any more.
document.addEventListener("focusin", (e) => {
  if (e.target === host || (e.target as Element).matches("#edit, #type")) picked.off();
});

/* ---------- the tab you're on ---------- */

const known = new WeakMap<Book, Map<string, readonly Rule[]>>();
// A tab's conditional formats, today.
function rulesIn(book: Book, t: Tab): readonly Rule[] {
  let all = known.get(book);
  if (!all) known.set(book, (all = new Map()));
  const today = todayIn(zoneOf(book.shape));
  const key = `${today}/${t.id}`;
  let out = all.get(key);
  if (!out) all.set(key, (out = rulesOf(readerTab(book, t), readerRows(book, t), today)));
  return out;
}
let rules: readonly Rule[] = [];

const BLANK = 100; // lines there are to type in, at least
let before: readonly number[] | null = null; // how many of the lines shown are before each row, where some are filtered out
// Where a row is among the lines shown, and which row is on a line: past the last of them too.
function lineOf(row: number): number {
  const rows = rowsIn(store.book, tab().id).length;
  return !before ? row : row < rows ? before[row] : before[rows] + row - rows;
}
function rowOf(line: number): number {
  const { lines } = grid.view;
  const rows = before ? rowsIn(store.book, tab().id).length : lines.length;
  return lines[line]?.y ?? rows + line - lines.length;
}
// What an area of rows takes up of the lines shown, or null for nothing.
function shownArea(a: Area): Area | null {
  const [top, bottom] = [lineOf(a.top), lineOf(a.bottom + 1) - 1];
  return bottom < top ? null : { ...a, top, bottom };
}
function drawAll(): void {
  const { book } = store;
  const t = tab();
  here = t.id;
  rules = rulesIn(book, t);
  const rows = rowsIn(book, t.id);
  const lets = menus.lets(t);
  let lines: Line[] = rows.map((row, y) => ({ y, row }));
  before = null;
  if (lets) {
    const n = [0];
    lines = lines.filter(({ y }) => {
      const on = lets(y);
      n.push(n[y] + Number(on));
      return on;
    });
    before = n;
  } else if (can.edit)
    for (let y = rows.length; y < Math.min(ROWS_MAX, Math.max(BLANK, rows.length + 30)); y++)
      lines.push({ y, row: null });
  const merged = mergedOf(book, t).flatMap(({ area }): Block[] => {
    const shown = shownArea(area);
    return shown ? [{ y: area.top, row: rows[area.top], area: shown }] : [];
  });
  const over = laid().map(({ area }) => area);
  grid.set({ columns: t.columns, lines, merged, held: frozenOf(t), over, edits: can.edit });
  drawCharts();
  moved();
  drawTabs();
  host.classList.toggle("can-edit", can.edit);
  for (const b of [undo, redo, more, ...tools.all]) b.hidden = !can.edit;
  undo.disabled = !store.undoes;
  redo.disabled = !store.redoes;
  drawStuck();
}
// That formulas keep the values they have, for whoever may change what those come of. And to whoever makes the app, what it
// takes.
let hinted = false;
function drawStuck(): void {
  const why = store.none ? "Formulas can't be calculated here" : "What calculates formulas couldn't be loaded";
  const isStuck = store.stuck && can.edit;
  $("stuck").hidden = !isStuck;
  $("stuck").textContent = isStuck ? `${why}, so they keep the values they have.` : "";
  if (hinted || !isStuck || !store.none) return;
  hinted = true;
  console.info("RelicEditor calculates formulas with an engineUrl, which is in @open-relics/formulas.");
}
// The charts, and the lines each lies over: as many as it's over in the sheet, from where the first of them shows. None can be
// picked by somebody who only looks.
const laid = () =>
  chartsIn(store.book, tab()).map((one) => {
    const { top, bottom } = one.item.area;
    const first = lineOf(top);
    const name = can.edit ? one.name : "";
    return { ...one, name, area: { ...one.item.area, top: first, bottom: first + bottom - top } };
  });
function boxOf(a: Area): Box {
  const INSET = 6;
  return {
    x: grid.left(a.left) + INSET,
    y: (a.top - grid.heldRows) * grid.ROW + INSET,
    w: grid.left(a.right + 1) - grid.left(a.left) - 2 * INSET,
    h: (a.bottom - a.top + 1) * grid.ROW - 2 * INSET,
  };
}
function drawCharts(): void {
  charts.show(store.book, tab(), laid(), boxOf);
  picked.draw();
}
const addTab = iconButton("plus", "Add tab", () => {
  menus.addTab();
  toGrid();
});
const buttons = new Map<string, HTMLButtonElement>(); // the tabs', by id
function tabButton(id: string): HTMLButtonElement {
  const b = el("button");
  b.type = "button";
  b.setAttribute("role", "tab");
  b.dataset.tab = id;
  b.onpointerdown = (e) => {
    if (id !== here && typing.away()) e.preventDefault();
  };
  b.onclick = () => {
    if (id === here) return menus.tab(placeOf(b), id);
    open(id);
    if (!typing.on) toGrid();
  };
  b.ondblclick = () => can.edit && rename(id);
  b.oncontextmenu = (e) => {
    e.preventDefault();
    menus.tab(placeOf(b), id);
  };
  return b;
}
// Those that are there stay the same boxes, in place: pressing one ends what's typed, which draws all of it again, and a box
// that isn't there any more once it's let go of was never pressed.
function drawTabs(): void {
  if (tabs.querySelector("input")) return;
  const list: HTMLElement[] = store.book.shape.tabs.map(({ id, name }) => {
    const b = buttons.get(id) ?? tabButton(id);
    buttons.set(id, b);
    const on = String(id === here);
    if (b.textContent === name && b.getAttribute("aria-selected") === on) return b;
    b.setAttribute("aria-selected", on);
    b.textContent = name;
    if (id === here) b.insertAdjacentHTML("beforeend", icon("down", 14));
    return b;
  });
  if (can.edit) list.push(addTab);
  tabs.hidden = !can.edit && list.length < 2;
  for (const b of [...tabs.children]) if (!list.includes(b as HTMLElement)) b.remove();
  list.forEach((b, i) => tabs.children[i] === b || tabs.insertBefore(b, tabs.children[i] ?? null));
}
function rename(id: string): void {
  shut();
  const b = tabs.querySelector<HTMLElement>(`[data-tab="${CSS.escape(id)}"]`);
  const t = tabIn(store.book, id);
  if (!b || !t) return;
  const input = el("input");
  Object.assign(input, { value: t.name, maxLength: 100, size: Math.max(6, t.name.length) });
  input.setAttribute("aria-label", "Name");
  let over = false;
  const done = (save: boolean) => {
    if (over) return;
    over = true;
    input.remove();
    const to = input.value.trim();
    if (save && to && to !== t.name) store.make([{ kind: "renameTab", tab: id, name: to }]);
    drawTabs();
  };
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (composes(e) || (e.key !== "Enter" && e.key !== "Escape")) return;
    done(e.key === "Enter");
    toGrid();
  };
  input.onblur = () => done(true);
  b.replaceWith(input);
  input.focus();
  input.select();
}
// `goes`: whoever has it goes there, and the app didn't take them.
function open(id: string, at?: { line: number; x: number }, goes = true): void {
  if (id !== here) {
    picked.off();
    places.set(here, { ...grid.at, top: host.scrollTop, left: host.scrollLeft });
    here = id;
    drawAll();
    const p = places.get(id);
    grid.go(p?.line ?? 0, p?.x ?? 0, { show: false });
    host.scrollTo(p?.left ?? 0, p?.top ?? 0);
    tabs.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (goes) isAt(id);
  }
  if (at) grid.go(at.line, at.x);
}
// A tab, or a cell of one: "t1", "t1/r5/b". "" is the first.
function go(at: string): boolean {
  const [id, row, col] = at.split("/");
  const t = id ? tabIn(store.book, id) : store.book.shape.tabs[0];
  if (!t) return false;
  open(t.id, undefined, false);
  const line = row ? grid.view.lines.findIndex((l) => l.row?.id === row) : -1;
  const x = Math.max(0, col ? t.columns.findIndex((c) => c.id === col) : grid.at.x);
  if (line >= 0) grid.go(line, x);
  return !row || line >= 0;
}

/* ---------- the cell you're at ---------- */

function moved(): void {
  const { line, x } = grid.at;
  const { line: l, x: own } = grid.home(line, x);
  const col = grid.view.columns[own];
  const c = grid.cellAt(line, x);
  const { top, bottom, left, right } = grid.area;
  const y = (i: number) => grid.view.lines[i]?.y ?? 0;
  name.textContent =
    !l || !col ? "" : grid.many ? rangeOf({ top: y(top), bottom: y(bottom), left, right }) : address(l.y, own);
  if (!col) holds.replaceChildren();
  else if (isFormula(c)) holds.textContent = addressed(c.formula, here, store.book);
  else drawWhole(holds, c, column(isHead(l?.row), col), store.book.locale);
  fromLeft(holds, isFormula(c));
  holds.scrollTop = 0;
  whole(holds.matches(":hover"));
  // Of a chart, where it is.
  sum.textContent = picked.area ? rangeOf(picked.area) : grid.many ? summed() : "";
  if (!typing.on) typing.place();
  corners();
  tools.draw();
}
function holdsShown(): void {
  $("type").hidden = !typing.on;
  holds.hidden = !!typing.on;
  corners();
}
holds.addEventListener("click", (e) => {
  if (!(e.target as Element).closest("a") && getSelection()?.isCollapsed !== false) typing.start({ bar: true });
});
// All of what a cell says, where that's more than a line, while it's pointed at.
function whole(on: boolean): void {
  holds.classList.remove("is-open");
  holds.classList.toggle("is-open", on && holds.scrollWidth > holds.clientWidth);
}
holds.addEventListener("pointerenter", () => whole(true));
holds.addEventListener("pointerleave", () => whole(false));
// What's selected comes to: its numbers' sum, and how many cells hold something.
const SUM_MAX = 200_000;
function summed(): string {
  const { locale } = store.book;
  const a = grid.area;
  if ((a.bottom - a.top + 1) * (a.right - a.left + 1) > SUM_MAX) return "";
  let [n, total, count] = [0, 0, 0];
  const looks = new Set<string | undefined>();
  for (let i = a.top; i <= a.bottom; i++)
    for (let x = a.left; x <= a.right; x++) {
      const v = grid.covered(i, x) ? null : valueOf(grid.cellAt(i, x));
      if (v == null) continue;
      count++;
      const num = cellNumber(v);
      if (num === null) continue;
      n++;
      total += num;
      looks.add(formatOf(grid.view.columns[x]));
    }
  const said = [`${count.toLocaleString(locale)} filled`];
  if (n > 1)
    said.unshift(`Sum ${formatNumber(Number(total.toPrecision(15)), looks.size === 1 ? [...looks][0] : "", locale)}`);
  return said.join("  ·  ");
}
// The first cell that isn't as it was, of the rows that an undo changed: on this tab, if there is one.
function changed(was: Rows, now: Rows, paths: readonly string[]): { tab: string; row: string; column?: string } | null {
  const { book } = store;
  const all = paths.map(cutPath).filter(([id]) => tabIn(book, id));
  const on = all.some(([id]) => id === here) ? here : all[0]?.[0];
  const ids = new Set(all.flatMap(([id, row]) => (id === on ? [row] : [])));
  const r = on !== undefined && rowsIn(book, on).find((one) => ids.has(one.id));
  if (!r) return null;
  const [had, has] = [was, now].map((rows) => (rows.get(`${on}/${r.id}`) ?? {}) as Record<string, Row | undefined>);
  const isOther = ({ id }: Column) =>
    ["cells", "styles", "merged"].some((what) => !same(had[what]?.[id], has[what]?.[id]));
  return { tab: on, row: r.id, column: tabIn(book, on)!.columns.find(isOther)?.id };
}
// The tab that an undo changed where it changed no row, and which of its charts: on this one, if there's something.
function changedIn(was: Rows, now: Rows): { tab: string; chart?: string } | null {
  const { book } = store;
  const tabsOf = (rows: Rows) => ((rows.get(SHAPE) as Row | undefined)?.tabs ?? {}) as Record<string, Row | undefined>;
  const [had, has] = [tabsOf(was), tabsOf(now)];
  const t = [tab(), ...book.shape.tabs].find(({ id }) => had[id] && !same(had[id], has[id]));
  if (!t) return null;
  const [before, after] = [had[t.id]!.charts, has[t.id]!.charts].map((all) => (all ?? {}) as Row);
  return { tab: t.id, chart: chartsIn(book, t).find(({ name }) => name && !same(before[name], after[name]))?.name };
}
// Undo, or do again, and go to what that changed.
function back(again: boolean): void {
  const was = store.rows;
  const paths = again ? store.redo() : store.undo();
  const at = changed(was, store.rows, paths);
  if (!at) {
    const other = paths.includes(SHAPE) ? changedIn(was, store.rows) : null;
    if (other && other.tab !== here) open(other.tab);
    if (other?.chart) {
      picked.pick(other.chart);
      picked.reveal();
    }
    return;
  }
  if (at.tab !== here) open(at.tab);
  const line = grid.view.lines.findIndex((l) => l.row?.id === at.row);
  const x = at.column === undefined ? grid.at.x : grid.view.columns.findIndex((c) => c.id === at.column);
  if (line < 0) return;
  picked.off();
  grid.go(line, x);
}
const stepper = (name: "undo" | "redo", label: string) =>
  iconButton(name, label, () => {
    back(name === "redo");
    if (!picked.home()) toGrid();
  });
const [undo, redo] = [stepper("undo", "Undo"), stepper("redo", "Redo")];
// What a mouse has at its other button, a finger has here.
const more = iconButton("more", "Menu", () => menuHere(placeOf(more)));
more.id = "more";
bar.append(undo, redo);
const tools = new Tools(bar, {
  grid,
  change,
  // Of the first of them, where there are many.
  covers(a, key) {
    const what = key === "fill" ? "background" : "color";
    let n = 0;
    for (let i = a.top; i <= a.bottom; i++)
      for (let x = a.left; x <= a.right; x++) {
        const [{ y, row }, col] = [grid.view.lines[i], grid.view.columns[x]];
        if (!row) continue;
        if (++n > 1000) return false;
        const [by, own] = [rules, []].map((all) =>
          lookOf(all, row as unknown as SaidRow, col as unknown as SaidColumn, y, x),
        );
        if (by?.[what] !== own?.[what]) return true;
      }
    return false;
  },
  made(name) {
    picked.pick(name);
    picked.reveal();
  },
  toGrid,
});

/* ---------- filling down ---------- */

// The square at the corner of what's selected: dragged down or across, what's there goes on. A finger drags the corner
// itself, and selects more: what it drags anywhere else scrolls.
const corner = el("div", "corner");
const ghost = el("div", "ghost");
const leaves = el("div", "ghost"); // around what's cut, until it's pasted
corner.hidden = ghost.hidden = leaves.hidden = true;
over.append(leaves, ghost, corner);
function around(box: HTMLElement, a: Area | null): void {
  const r = a && grid.rect(a);
  box.hidden = !r;
  if (r)
    Object.assign(box.style, {
      left: `${r.left}px`,
      top: `${r.top}px`,
      width: `${r.width}px`,
      height: `${r.height}px`,
    });
}
function corners(): void {
  const { bottom, right } = grid.area;
  const isIn = can.edit && !typing.on && bottom < grid.view.lines.length - 1;
  const r = isIn && grid.rect({ top: bottom, bottom, left: right, right });
  corner.hidden = !r || r.left + r.width > host.clientWidth - 2 || picked.name !== null;
  if (r) Object.assign(corner.style, { left: `${r.left + r.width - 5}px`, top: `${r.top + r.height - 5}px` });
  around(leaves, copied?.cut && copied.tab === here ? change.areaOf(copied) : null);
}
let filling: { from: Area; to: Area | null; selects: boolean } | null = null;
function fillOver(): void {
  filling = null;
  ghost.hidden = true;
}
corner.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  corner.setPointerCapture(e.pointerId);
  filling = { from: grid.area, to: null, selects: e.pointerType === "touch" };
});
corner.addEventListener("pointermove", (e) => {
  if (!filling) return;
  const { from } = filling;
  const at = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.matches(".c") && host.contains(x));
  if (e.clientY > host.getBoundingClientRect().bottom - 24) host.scrollTop += grid.ROW;
  const h = grid.hit(at ?? null);
  if (!h) return;
  if (filling.selects) return grid.extend(h.line, h.x, false);
  const past = (n: number, first: number, last: number) => (n > last ? n - last : n < first ? n - first : 0);
  const [dy, dx] = [past(h.line, from.top, from.bottom), past(h.x, from.left, from.right)];
  const down = { ...from, top: Math.min(from.top, h.line), bottom: Math.max(from.bottom, h.line) };
  const across = { ...from, left: Math.min(from.left, h.x), right: Math.max(from.right, h.x) };
  filling.to = !dy && !dx ? null : Math.abs(dy) >= Math.abs(dx) ? down : across;
  around(ghost, filling.to);
});
corner.addEventListener("pointercancel", fillOver);
corner.addEventListener("pointerup", () => {
  const did = filling;
  fillOver();
  if (did?.to) fill(did.from, did.to);
});
function fill(from: Area, to: Area): void {
  change.fill(from, to);
  grid.go(to.top, to.left, { to: { line: to.bottom, x: to.right }, show: false });
}
// Pressed twice, as far down as the column beside has something.
corner.addEventListener("dblclick", () => {
  const a = grid.area;
  const has = (line: number, x: number) => grid.cellAt(line, x) != null;
  const beside = [a.left - 1, a.right + 1].find((x) => has(a.bottom + 1, x));
  if (beside === undefined) return;
  let { bottom } = a;
  while (has(bottom + 1, beside)) bottom++;
  fill(a, { ...a, bottom });
});

/* ---------- keys and the mouse ---------- */

const finder = new Finder(bar, {
  lines: () =>
    grid.view.lines.map(({ row }, line) =>
      grid.view.columns.map((c, x) =>
        grid.covered(line, x) ? "" : shownIn(grid.cellAt(line, x), column(isHead(row), c), store.book.locale),
      ),
    ),
  go: (line, x) => grid.go(line, x),
  at: () => grid.at,
  done: toGrid,
});
bar.append(more);
// Tab goes to the next cell. Once Escape has been pressed, with nothing to give up, it goes on from the grid.
let goesOn = false;
// The button in it that adds a column has keys of its own.
host.addEventListener("keydown", (e) => e.target === host && pressed(e));
function pressed(e: KeyboardEvent): void {
  if (e.defaultPrevented) return;
  if (e.key === "Escape" && (filling || grid.stop() || copied?.cut)) {
    if (!filling && copied) copied.cut = false;
    fillOver();
    corners();
    return e.preventDefault();
  }
  if (e.key === "Tab" && goesOn) return;
  if (e.key !== "Shift") goesOn = e.key === "Escape";
  const far = e.metaKey || e.ctrlKey;
  if (!composes(e) && (does(e, far) || grid.key(e, far))) return e.preventDefault();
  // A letter, or the start of one (an accent, a word a keyboard puts together): typed in the cell, in an empty box that
  // has the keyboard by the time it lands. In the one that waits, it begins once something has.
  if (typing.waiting) return;
  if (!far && (e.key.length === 1 || e.key === "Dead" || composes(e))) typing.start({ quick: true });
}
function does(e: KeyboardEvent, far: boolean): boolean {
  const a = grid.area;
  const { line, x } = grid.at;
  const key = keyOf(e);
  if (key === " " && e.shiftKey !== e.ctrlKey && !e.metaKey && !e.altKey) {
    // All of the rows, or of the columns.
    const what = e.shiftKey ? "row" : "letter";
    grid.select({ line: a.top, x: a.left, what });
    grid.select({ line: a.bottom, x: a.right, what }, true);
    return true;
  }
  if (far && !e.altKey) {
    if (key === "a") grid.select({ line: 0, x: 0, what: "all" });
    else if (!can.edit) return false;
    else if (key === "z") back(e.shiftKey);
    else if (key === "y") back(true);
    // The first line goes in the rest, or the one above in this one. The same across.
    else if (key === "d") {
      const top = a.bottom > a.top ? a.top : Math.max(0, a.top - 1);
      change.fill({ ...a, top, bottom: top }, { ...a, top }, true);
    } else if (key === "r") {
      const left = a.right > a.left ? a.left : Math.max(0, a.left - 1);
      change.fill({ ...a, left, right: left }, { ...a, left }, true);
    } else return false;
    return true;
  }
  if (far || e.altKey || !can.edit) return false;
  if (key === "contextmenu" || (key === "f10" && e.shiftKey)) menuHere();
  else if (key === "delete" || key === "backspace") change.clear(a);
  else if (key === " " && change.ticks(line, x)) change.tick(a);
  else if (key === "enter" && e.shiftKey) grid.step(-1, 0);
  else if (key === "enter" || key === "f2") typing.start();
  else if (key === "tab") grid.step(0, e.shiftKey ? -1 : 1);
  else return false;
  return true;
}
addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || keyOf(e) !== "f") return;
  e.preventDefault();
  finder.open();
});
host.addEventListener("dblclick", (e) => {
  const size = (e.target as Element).closest<HTMLElement>(".size");
  if (size) {
    const x = Number(size.parentElement!.dataset.x);
    return change.setColumn(x, { width: fits(x) });
  }
  const h = grid.hit(e.target);
  if (h?.what === "cell" && !change.ticks(h.line, h.x) && !(e.target as Element).closest("a")) typing.start();
});
host.addEventListener("click", (e) => {
  // When a box of the page around it had the keyboard, Firefox gives it to nothing in here.
  if (!typing.on && !isOpen() && !details.takes) toGrid();
  const link = (e.target as Element).closest("a");
  if (link) return openLink(link.href);
  // A tick by the mouse: on the box itself.
  if (byFinger() || !(e.target as Element).closest(".tick")) return;
  const h = grid.hit(e.target);
  if (h && change.ticks(h.line, h.x) && !grid.many) change.tick(grid.area);
});
holds.addEventListener("click", (e) => {
  const link = (e.target as Element).closest("a");
  if (link) openLink(link.href);
});
// How wide a column is for what's in it.
function fits(x: number): number {
  const ink = document.createElement("canvas").getContext("2d")!;
  const { fontFamily, fontSize } = getComputedStyle(host);
  const col = grid.view.columns[x];
  let w = 40;
  for (const [i, line] of grid.view.lines.slice(0, 5000).entries()) {
    const { row } = line;
    const c = cellOf(row, col.id);
    // What a merged cell says has more room than that.
    if (c == null || grid.home(i, x).line !== line) continue;
    ink.font = `${isHead(row) ? 600 : 400} ${fontSize} ${fontFamily}`;
    const words = shownIn(c, column(isHead(row), col), store.book.locale).slice(0, 200);
    w = Math.max(w, ink.measureText(words).width + (typeOf(col) === "dropdown" ? 40 : 24));
  }
  return Math.round(Math.min(480, w));
}
host.addEventListener("contextmenu", (e) => {
  const h = grid.hit(e.target);
  if (!h || (e.target as Element).closest("a") || (!can.edit && h.what !== "letter")) return;
  e.preventDefault();
  const at = { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY };
  if (h.what === "letter") menus.column(at, h.x);
  else if (h.what === "row") menus.row(at, h.line);
  else if (h.what === "cell") {
    const a = grid.area;
    if (h.line < a.top || h.line > a.bottom || h.x < a.left || h.x > a.right) grid.go(h.line, h.x);
    menus.cell(at);
  }
});

// The menu of what's selected, for those who don't point at it.
function menuHere(at?: At): void {
  const { area: a, many } = grid;
  grid.show(grid.at.line, grid.at.x);
  at ??= placeOf(document.getElementById("at"));
  const isAll = (what: "row" | "letter") => many && grid.whole({ line: a.top, x: a.left, what });
  if (isAll("letter") && !isAll("row")) menus.column(at, a.left);
  else if (isAll("row") && !isAll("letter")) menus.row(at, a.top);
  else menus.cell(at);
}

/* ---------- the clipboard ---------- */

let copied: Copied | null = null;
const atGrid = () =>
  !typing.on && !isOpen() && picked.name === null && (typing.waiting || host.contains(document.activeElement));
// What's selected, as a block that other sheets take: words between tabs, and a table. Here, it's pasted as what it is: the
// table says so.
function taken(cut: boolean): { text: string; html: string } | null {
  const { lines, columns } = grid.view;
  if (!lines.length) return null;
  const { at, many } = grid;
  const a = many ? { ...grid.area } : { top: at.line, bottom: at.line, left: at.x, right: at.x };
  let last = lines.length - 1;
  while (last > a.top && !lines[last].row) last--;
  a.bottom = Math.min(a.bottom, last);
  const rows: string[][] = [];
  for (let line = a.top; line <= a.bottom; line++) {
    const head = isHead(grid.home(line, a.left).line?.row);
    const cells = columns.slice(a.left, a.right + 1);
    rows.push(
      cells.map((c, n) =>
        grid.covered(line, a.left + n)
          ? ""
          : saidOut(grid.cellAt(line, a.left + n), column(head, c), store.book.locale),
      ),
    );
  }
  copied = change.copy(a, cut);
  // One cell alone is its words, whatever's in them but a line of its own.
  const parts = rows.length > 1 || rows[0].length > 1 ? /[\t\n]|^"/ : /[\t\n]/;
  const said = (s: string) => (parts.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const table = el("table");
  table.dataset.copied = copied.id;
  for (const r of rows) {
    const tr = table.insertRow();
    for (const s of r) tr.insertCell().innerText = s;
  }
  corners();
  return { text: rows.map((r) => r.map(said).join("\t")).join("\n"), html: table.outerHTML };
}
for (const what of ["copy", "cut"] as const) {
  document.addEventListener(what, (e) => {
    const block = atGrid() && taken(what === "cut" && can.edit);
    if (!block) return;
    e.clipboardData!.setData("text/plain", block.text);
    e.clipboardData!.setData("text/html", block.html);
    e.preventDefault();
  });
  // A menu's asks first whether there's something, and to the browser there isn't.
  document.addEventListener(`before${what}`, (e) => atGrid() && e.preventDefault());
}
// From a menu. What's pasted then is what was copied here: nobody may look at the rest without being asked to paste.
function clip(what: "cut" | "copy" | "paste"): void {
  if (what === "paste") pasted(copied!);
  else if (!document.execCommand(what)) taken(what === "cut");
}
function copyWords(text: string): void {
  const box = el("textarea");
  box.value = text;
  document.body.append(box);
  box.select();
  document.execCommand("copy");
  box.remove();
  toGrid();
}
document.addEventListener("paste", (e) => {
  if (!atGrid() || !can.edit) return;
  const [text, html] = ["text/plain", "text/html"].map((type) => e.clipboardData?.getData(type) ?? "");
  const mine = copied && html.includes(copied.id) ? copied : null;
  // Something else has been copied since, somewhere else.
  copied = mine;
  if (!text && !mine) return corners();
  e.preventDefault();
  pasted(mine ?? blockFrom(text));
});
function pasted(what: Copied | string[][]): void {
  const a = change.paste(what);
  if (a) grid.go(a.top, a.left, { to: { line: a.bottom, x: a.right }, show: false });
  // What moved is where it is now, and pasted again, it's a copy of that.
  if (a && "cut" in what && what.cut) copied = { ...change.copy(a, false), id: what.id };
  corners();
}

// Taken off the page, by an app that goes on to another, it still has what's being typed.
addEventListener("pagehide", () => typing.commit(0, 0, false));

export const hears: Hears = {
  start(rows) {
    if (typing.on) typing.cancel();
    menus.again();
    store.start(rows);
  },
  take: (patch, n, both, off) => store.take(patch, n, both, off),
  has: (n) => store.has(n),
  files() {},
  look({ edit, formulas, sheet }) {
    const could = can.edit;
    can = { edit, values: !!sheet?.values, people: !!sheet?.people };
    store.none = !formulas && !can.values;
    if (could === edit) return;
    if (!edit) {
      shut();
      picked.off();
    }
    typing.turned();
    if (here) drawAll();
  },
  go,
};

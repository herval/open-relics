// The menus of a sheet: a column's (its order, its filter, its type and how its numbers look), a row's, a cell's and a
// tab's; and the two panels that come from one: a dropdown's options, and what a filter lets through.

import { formatNumber, isDateFormat, marksOf, serialOf } from "../../../sheet-values.js";
import { rowsIn } from "../../workbook/book.js";
import {
  Areas,
  blankTab,
  cellOf,
  formatOf,
  frozenOf,
  HUES,
  isHead,
  letters,
  newId,
  OPTIONS_MAX,
  optionsOf,
  typeOf,
  valueOf,
} from "../../workbook/cells.js";
import type { Area, Cell, Column, ColumnType, Option, SheetRow, Tab } from "../../workbook/cells.js";
import type { CellAt } from "../../workbook/edits.js";
import { mergedOf } from "../../workbook/looks.js";
import { csvText, saidOut, shownIn } from "../../workbook/words.js";
import { byFinger, composes, el, iconButton, menu, panel, shortcut, shut } from "../ui.js";
import type { At, Item } from "../ui.js";
import type { Change } from "./change.js";
import { chip, picked } from "./draw.js";
import type { Grid } from "./grid.js";
import type { Store } from "./store.js";

interface Does {
  store: Store;
  grid: Grid;
  change: Change;
  tab(): Tab;
  open(tab: string): void;
  // What's shown is something else: a filter is on, or off.
  filtered(): void;
  rename(tab: string): void;
  save(name: string, text: string): void;
  // What's selected, to the clipboard, or what was copied here from it.
  clip(what: "cut" | "copy" | "paste"): void;
  clips(): boolean;
  // Colors, merging and a chart, of what's selected.
  looks(at: At): Item[];
  // Whether anything can be changed.
  edits(): boolean;
}
const TYPES: [ColumnType | "", string][] = [
  ["", "Any"],
  ["text", "Text"],
  ["number", "Number"],
  ["checkbox", "Checkbox"],
  ["dropdown", "Dropdown"],
  ["date", "Date"],
  ["time", "Time"],
  ["dateTime", "Date and time"],
  ["person", "Person"],
];
const NUMBERS = ["", "#,##0", "#,##0.00", "0%", "0.0%", "$#,##0.00", "€#,##0.00", "£#,##0.00"];
const DATES = ["", "d mmm yyyy", "ddd, d mmm", "dd/mm/yyyy", "m/d/yyyy", "yyyy-mm-dd", "d mmm yyyy h:mm"];
const some = (n: number, one: string): string => (n === 1 ? one : `${n} ${one}s`);

/** What each tab lets through, for whoever has it open alone: a column's words, by its id. */
export type Filters = Map<string, Set<string>>;
export class Menus {
  #filters = new Map<string, Filters>();
  // The rows that they leave out, by the columns they go by. That's as it was when one was last set or looked at: nothing
  // goes out of view because somebody types in it, or as it's put in.
  #out = new Map<string, { by: string; rows: ReadonlySet<string> }>();
  #d: Does;
  constructor(d: Does) {
    this.#d = d;
  }
  get #locale(): string {
    return this.#d.store.book.locale;
  }
  #rows(tab: string): readonly SheetRow[] {
    return rowsIn(this.#d.store.book, tab);
  }

  /* ---------- a column ---------- */

  column(at: At, x: number): void {
    const { store, change, grid } = this.#d;
    const t = this.#d.tab();
    const col = t.columns[x];
    if (!col) return;
    if (!grid.whole({ line: 0, x, what: "letter" })) grid.select({ line: 0, x, what: "letter" });
    const a = grid.area;
    const n = a.right - a.left + 1;
    const frozen = frozenOf(t).columns === x + 1;
    const looks = this.#formats(col, x);
    const type = typeOf(col) ?? "";
    const filter = { label: "Filter", says: this.filtered(t, col) ? "On" : undefined, run: () => this.#filter(at, x) };
    if (!this.#d.edits()) return menu(at, [filter]);
    menu(at, [
      { label: "Sort A → Z", run: () => change.sort(x, false) },
      { label: "Sort Z → A", run: () => change.sort(x, true) },
      filter,
      null,
      {
        label: "Type",
        says: TYPES.find(([k]) => k === type)?.[1],
        more: () => TYPES.map(([k, label]) => ({ label, on: type === k, run: () => this.#type(at, x, k) })),
      },
      ...(type === "dropdown" ? [{ label: "Options", run: () => this.options(at, x) }] : []),
      ...(looks.length ? [{ label: "Format", says: looks.find((i) => i.on)?.label, more: () => looks }] : []),
      null,
      ...this.#clip(),
      null,
      ...this.#d.looks(at),
      null,
      { label: `Insert ${some(n, "column")} left`, run: () => change.insertColumns(a.left, n) },
      { label: `Insert ${some(n, "column")} right`, run: () => change.insertColumns(a.right + 1, n) },
      ...this.#moves(a, "letter"),
      {
        label: frozen ? "Unfreeze" : `Freeze to ${letters(x)}`,
        run: () => void store.make([{ kind: "setFrozen", tab: t.id, columns: frozen ? 0 : x + 1 }]),
      },
      ...(n < t.columns.length
        ? [{ label: `Delete ${some(n, "column")}`, bad: true, run: () => change.deleteColumns(a) }]
        : []),
    ]);
  }
  #clip(): Item[] {
    const { clip, clips } = this.#d;
    const item = (label: string, what: "cut" | "copy" | "paste", key: string): Item => ({
      label,
      says: byFinger() ? undefined : shortcut(key),
      run: () => clip(what),
    });
    return [item("Cut", "cut", "X"), item("Copy", "copy", "C"), ...(clips() ? [item("Paste", "paste", "V")] : [])];
  }
  // For those who don't drag them.
  #moves(a: Area, what: "row" | "letter"): Item[] {
    const { change, grid } = this.#d;
    const [first, last, n, back, on] =
      what === "row"
        ? [a.top, a.bottom, grid.view.lines.filter((l) => l.row).length, "Move up", "Move down"]
        : [a.left, a.right, grid.view.columns.length, "Move left", "Move right"];
    return [
      ...(first > 0 ? [{ label: back, run: () => change.drop(what, a, first - 1) }] : []),
      ...(last < n - 1 ? [{ label: on, run: () => change.drop(what, a, last + 2) }] : []),
    ];
  }
  // How a column's numbers or dates may look, each said by one of its own.
  #formats(col: Column, x: number): Item[] {
    const [type, format = ""] = [typeOf(col), formatOf(col)];
    if (type && !["number", "date", "time", "dateTime"].includes(type)) return [];
    const { change, tab } = this.#d;
    const values = this.#rows(tab().id).flatMap((r) => (isHead(r) ? [] : [valueOf(cellOf(r, col.id))]));
    const moment = (v: unknown) => !!v && typeof v === "object" && ("date" in v || "dateTime" in v);
    const dated = (type && type !== "number") || isDateFormat(format) || (!type && values.some(moment));
    const now = new Date();
    const n = dated
      ? serialOf(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 14, 30))
      : (values.find((v) => typeof v === "number") ?? (/%/.test(format) ? 0.125 : 1234.5));
    const list = dated ? DATES : NUMBERS;
    return (list.includes(format) ? list : [...list, format]).map((f) => ({
      label: f ? formatNumber(n, f, this.#locale) : "Automatic",
      on: format === f,
      run: () => change.setColumn(x, { format: f || null }),
    }));
  }
  #type(at: At, x: number, type: ColumnType | ""): void {
    const { change, tab } = this.#d;
    const col = tab().columns[x];
    if (type === (typeOf(col) ?? "")) return;
    if (type !== "dropdown") return change.setColumn(x, { type: type || null, options: null, several: null });
    // Its options start as what's there.
    const had = new Set<string>();
    for (const r of this.#rows(tab().id)) {
      const words = isHead(r) ? "" : shownIn(cellOf(r, col.id), col, this.#locale).trim();
      if (words && words.length <= 100 && had.size < OPTIONS_MAX) had.add(words);
    }
    this.options(
      at,
      x,
      [...had].map((label, i) => ({ label, color: HUES[(i + 1) % HUES.length] })),
    );
  }

  /* ---------- a dropdown's options ---------- */

  options(at: At, x: number, start?: readonly Option[]): void {
    const { change, tab } = this.#d;
    const col = tab().columns[x];
    const had = Array.isArray(col.options) ? (col.options as unknown[]) : [];
    const list = (start ?? optionsOf(col)).map((o) => ({
      was: start ? null : o.label,
      label: o.label,
      color: o.color ?? "",
    }));
    const next = (hue: string) => HUES[(HUES.indexOf(hue as (typeof HUES)[number]) + 1) % HUES.length];
    if (!list.length) list.push({ was: null, label: "", color: HUES[0] });
    const box = el("div", "opts");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Options");
    const rows = el("div", "opts-list");
    const button = (cls: string, label: string, run: () => void) => {
      const b = el("button", cls, label);
      b.type = "button";
      b.onclick = run;
      return b;
    };
    // The keyboard goes to an option's words, or to what takes it out.
    const draw = (to: { words?: number; out?: number } = {}) => {
      rows.replaceChildren(
        ...list.map((o, i) => {
          const r = el("div", "opt");
          const hue = button("sw", "", () => {
            o.color = next(o.color);
            hue.replaceChildren(chip(" ", o.color));
          });
          hue.title = "Color";
          hue.setAttribute("aria-label", "Color");
          hue.append(chip(" ", o.color));
          const input = el("input");
          Object.assign(input, { value: o.label, placeholder: "Option", maxLength: 100 });
          input.setAttribute("aria-label", "Option");
          input.oninput = () => (o.label = input.value);
          input.onkeydown = (e) => {
            if (e.key !== "Enter" || composes(e)) return;
            e.preventDefault();
            if (e.metaKey || e.ctrlKey) return done();
            list.splice(i + 1, 0, { was: null, label: "", color: next(o.color) });
            draw({ words: i + 1 });
          };
          const out = iconButton("x", "Remove", () => {
            list.splice(i, 1);
            draw({ out: Math.min(i, list.length - 1) });
          });
          r.append(hue, input, out);
          return r;
        }),
      );
      rows.querySelectorAll("input")[to.words ?? -1]?.focus();
      if (to.out !== undefined) (rows.querySelectorAll<HTMLElement>(".ib")[to.out] ?? more).focus();
    };
    const many = el("label", "switch", "Pick several");
    const several = el("input");
    Object.assign(several, { type: "checkbox", checked: col.several === true });
    many.prepend(several);
    // Not a form: the frame's sandbox sends none.
    const done = () => {
      const seen = new Set<string>();
      const options = list.flatMap((o) => {
        const label = o.label.trim();
        if (!label || seen.has(label.toLowerCase()) || seen.size === OPTIONS_MAX) return [];
        seen.add(label.toLowerCase());
        return [{ ...o, label }];
      });
      if (!options.length) return void rows.querySelector("input")?.focus();
      // Cells go by an option's words, so they change with them.
      const names = new Map(options.flatMap((o) => (o.was && o.was !== o.label ? [[o.was, o.label] as const] : [])));
      const t = tab();
      const cells: CellAt[] = [];
      if (names.size)
        for (const r of this.#rows(t.id)) {
          const v = cellOf(r, col.id);
          if (typeof v !== "string" || isHead(r)) continue;
          const now = picked(col, v)
            .map((s) => names.get(s) ?? s)
            .join(", ");
          if (now !== v) cells.push([r.id, col.id, now]);
        }
      shut();
      // What else the file says of an option stays.
      const said = options.map(({ was, label, color }) => {
        const own = had.find((o) => !!was && !!o && typeof o === "object" && (o as Option).label === was);
        return { ...(own as object | undefined), label, ...(color ? { color } : {}) };
      });
      change.setColumn(
        x,
        { type: "dropdown", options: said, several: several.checked || null },
        cells.length ? [{ kind: "writeCells", tab: t.id, cells }] : [],
      );
    };
    const more = button("quiet", "Add option", () => {
      list.push({ was: null, label: "", color: next(list.at(-1)?.color ?? "") });
      draw({ words: list.length - 1 });
    });
    box.append(rows, more, many, button("go", "Save", done));
    panel(at, box);
    draw(list.length === 1 && !list[0].label ? { words: 0 } : {});
  }

  /* ---------- a filter ---------- */

  filtered(t: Tab, c: Column): boolean {
    return !!this.#filters.get(t.id)?.has(c.id);
  }
  // What each row says in each column: a merged cell says it in all of its rows.
  #words(t: Tab): (y: number, x: number) => string {
    const { book } = this.#d.store;
    const rows = this.#rows(t.id);
    const merged = new Areas(mergedOf(book, t));
    return (y, x) => {
      const under = merged.at(y, x);
      const c: Cell | undefined = under ? cellOf(rows[under.area.top], under.column) : cellOf(rows[y], t.columns[x].id);
      return shownIn(c, t.columns[under?.area.left ?? x], this.#locale);
    };
  }
  /** Which rows of a tab its filters let through: its header, and those whose words are ticked. null: all of them. */
  lets(t: Tab): ((y: number) => boolean) | null {
    const f = this.#filters.get(t.id);
    const on = t.columns.flatMap((c, x) => (f?.has(c.id) ? [{ id: c.id, x, lets: f.get(c.id)! }] : []));
    if (!on.length) return null;
    const [rows, held] = [this.#rows(t.id), frozenOf(t).rows];
    const by = JSON.stringify(on.map(({ id }) => id).sort());
    let out = this.#out.get(t.id);
    if (out?.by !== by) {
      const words = this.#words(t);
      const isOut = (y: number) => !on.every(({ x, lets }) => lets.has(words(y, x)));
      out = { by, rows: new Set(rows.flatMap((r, y) => (isOut(y) ? [r.id] : []))) };
      this.#out.set(t.id, out);
    }
    const { rows: gone } = out;
    return (y) => y < held || isHead(rows[y]) || !gone.has(rows[y].id);
  }
  /** Filters go by what's there now. */
  again(tab?: string): void {
    if (tab === undefined) this.#out.clear();
    else this.#out.delete(tab);
  }
  #filter(at: At, x: number): void {
    const t = this.#d.tab();
    const col = t.columns[x];
    const words = this.#words(t);
    const all = new Map<string, number>();
    this.#rows(t.id).forEach((r, y) => {
      if (isHead(r) || y < frozenOf(t).rows) return;
      const said = words(y, x);
      all.set(said, (all.get(said) ?? 0) + 1);
    });
    const order = [...all.keys()].sort((a, b) =>
      !a ? 1 : !b ? -1 : a.localeCompare(b, this.#locale, { numeric: true }),
    );
    const mine = this.#filters.get(t.id) ?? new Map<string, Set<string>>();
    this.#filters.set(t.id, mine);
    const on = new Set(mine.get(col.id) ?? order);
    const show = () => {
      this.again(t.id);
      this.#d.filtered();
    };
    const set = () => {
      if (order.every((w) => on.has(w))) mine.delete(col.id);
      else mine.set(col.id, new Set(on));
      show();
    };
    if (mine.size) show();
    const box = el("div", "filt");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Filter");
    const q = el("input");
    Object.assign(q, { type: "search", placeholder: "Find" });
    q.setAttribute("aria-label", "Find");
    const list = el("div", "filt-list");
    const row = (label: Node | string, n: number | null, checked: boolean, change: (on: boolean) => void) => {
      const l = el("label", "fi");
      const c = el("input");
      Object.assign(c, { type: "checkbox", checked });
      c.onchange = () => {
        const n = [...list.children].indexOf(l);
        change(c.checked);
        set();
        draw();
        list.children[n].querySelector("input")!.focus({ preventScroll: true });
      };
      const s = el("span");
      s.append(label);
      l.append(c, s);
      if (n != null) l.append(el("small", "", n.toLocaleString(this.#locale)));
      return l;
    };
    const draw = () => {
      const find = q.value.trim().toLowerCase();
      const like = order.filter((w) => w.toLowerCase().includes(find));
      const put = (words: readonly string[]) => (yes: boolean) => {
        for (const w of words)
          if (yes) on.add(w);
          else on.delete(w);
      };
      const inked = (w: string) =>
        typeOf(col) === "dropdown" && picked(col, w).length === 1
          ? chip(w, optionsOf(col).find((o) => o.label === w)?.color)
          : w || "Blank";
      list.replaceChildren(
        ...(like.length > 1
          ? [
              row(
                "All",
                null,
                like.every((w) => on.has(w)),
                put(like),
              ),
            ]
          : []),
        ...like.slice(0, 500).map((w) => row(inked(w), all.get(w)!, on.has(w), put([w]))),
      );
    };
    q.oninput = draw;
    box.append(q, list);
    draw();
    panel(at, box);
    if (matchMedia("(pointer: fine)").matches) q.focus({ preventScroll: true });
  }

  /* ---------- rows, cells and tabs ---------- */

  row(at: At, line: number): void {
    const { change, grid } = this.#d;
    if (!grid.whole({ line, x: 0, what: "row" })) grid.select({ line, x: 0, what: "row" });
    const a = grid.area;
    const row = grid.view.lines[line]?.row;
    if (!row) return;
    menu(at, [
      ...this.#clip(),
      null,
      ...this.#d.looks(at),
      null,
      ...this.#rowItems(a),
      ...this.#moves(a, "row"),
      { label: "Header", on: isHead(row) ? true : undefined, run: () => change.header(a.bottom) },
      { label: `Delete ${some(a.bottom - a.top + 1, "row")}`, bad: true, run: () => change.deleteRows(a) },
    ]);
  }
  #rowItems(a: Area): Item[] {
    const [n, { change }] = [a.bottom - a.top + 1, this.#d];
    return [
      { label: `Insert ${some(n, "row")} above`, run: () => change.insertRows(a, true) },
      { label: `Insert ${some(n, "row")} below`, run: () => change.insertRows(a, false) },
    ];
  }
  cell(at: At): void {
    const { change, grid, tab } = this.#d;
    const a = grid.area;
    const [h, w] = [a.bottom - a.top + 1, a.right - a.left + 1];
    const there = !!grid.view.lines[a.top]?.row;
    menu(at, [
      ...this.#clip(),
      { label: "Clear", run: () => change.clear(a) },
      ...(h > 1 ? [{ label: "Fill down", run: () => change.fillRest(a, true) }] : []),
      ...(w > 1 ? [{ label: "Fill right", run: () => change.fillRest(a, false) }] : []),
      null,
      ...this.#d.looks(at),
      null,
      ...(there ? this.#rowItems(a) : []),
      { label: `Insert ${some(w, "column")} left`, run: () => change.insertColumns(a.left, w) },
      { label: `Insert ${some(w, "column")} right`, run: () => change.insertColumns(a.right + 1, w) },
      null,
      ...(there ? [{ label: `Delete ${some(h, "row")}`, bad: true, run: () => change.deleteRows(a) }] : []),
      ...(w < tab().columns.length
        ? [{ label: `Delete ${some(w, "column")}`, bad: true, run: () => change.deleteColumns(a) }]
        : []),
    ]);
  }
  tab(at: At, id: string): void {
    const { store } = this.#d;
    const { tabs } = store.book.shape;
    const i = tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const save = { label: "Download CSV", run: () => this.#save(tabs[i]) };
    if (!this.#d.edits()) return menu(at, [save]);
    const n = this.#rows(id).length;
    const move = (label: string, after: string | null): Item => ({
      label,
      run: () => void store.make([{ kind: "moveTabs", tabs: [id], after }]),
    });
    menu(at, [
      { label: "Rename", run: () => this.#d.rename(id) },
      ...(i ? [move("Move left", tabs[i - 2]?.id ?? null)] : []),
      ...(i < tabs.length - 1 ? [move("Move right", tabs[i + 1].id)] : []),
      save,
      ...(tabs.length > 1
        ? [
            {
              label: "Delete",
              says: n ? (n === 1 ? "1 row" : `${n.toLocaleString(this.#locale)} rows`) : undefined,
              bad: true,
              run: () => {
                this.#d.open(tabs[i ? i - 1 : 1].id);
                store.make([{ kind: "deleteTab", tab: id }]);
              },
            },
          ]
        : []),
    ]);
  }
  // A tab as a CSV, its cells as they're shown. Where a comma is in the numbers, a ; is between the cells, as Excel has it.
  #save(t: Tab): void {
    const rows = this.#rows(t.id).map((r) =>
      t.columns.map((c) => saidOut(cellOf(r, c.id), isHead(r) ? undefined : c, this.#locale)),
    );
    const text = csvText(rows, marksOf(this.#locale).point === "," ? ";" : ",");
    this.#d.save(`${t.name}.csv`, `\ufeff${text || "\r\n"}`);
  }
  addTab(): void {
    const { store } = this.#d;
    const { tabs } = store.book.shape;
    const names = new Set(tabs.map((t) => t.name.toLowerCase()));
    let n = tabs.length + 1;
    while (names.has(`sheet${n}`)) n++;
    const id = newId("t");
    if (store.make([{ kind: "addTab", tab: blankTab(id, `Sheet${n}`), after: tabs.at(-1)!.id }])) this.#d.open(id);
  }
}

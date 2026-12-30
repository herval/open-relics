// Cells that are cut and pasted: what they hold, how they look, and the merged cells and conditional formats among them, at
// another place. What names them follows them (refs.ts, `carrier`), which is done by then.

import { isObj, own, put, same } from "../rows.js";
import type { Row } from "../rows.js";
import { isKeyed, isThing, pathOf, rowsIn, tabIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, isFormula, isHead, isSpill, meet, valueOf } from "./cells.js";
import type { Area, SheetRow, Tab } from "./cells.js";
import { CELLS, columnsTested, mergedOf, testing } from "./looks.js";
import { areaIn, indexOf, isKept } from "./refs.js";
import type { Carrier } from "./refs.js";

/** What some rows have in some columns, each in order. */
export interface BlockAt {
  readonly tab: string;
  readonly rows: readonly string[];
  readonly columns: readonly string[];
}

// What of a row goes with its cells, while they're on their way.
interface Fields {
  cells: Row;
  styles: Row;
  merged: Row;
  style: unknown;
  head: unknown;
}
const fieldsOf = ({ cells, styles, merged, style, head }: SheetRow): Fields => ({
  cells: { ...cells },
  styles: isObj(styles) ? { ...styles } : {},
  merged: isObj(merged) ? { ...merged } : {},
  ...{ style, head },
});
const withThem = (r: SheetRow, { styles, merged, ...rest }: Fields): SheetRow => {
  const some = (fields: Row) => (Object.keys(fields).length ? fields : undefined);
  return withFields(r, { ...rest, styles: some(styles), merged: some(merged) });
};
const set = (fields: Row, key: string, value: unknown): void => {
  if (value === undefined) delete fields[key];
  else put(fields, key, value);
};
// Whether a row holds nothing in a tab's columns but in those that `but` says.
const isBlank = (r: SheetRow, t: Tab, but: (column: string) => boolean): boolean =>
  t.columns.every(({ id }) => {
    const cell = cellOf(r, id);
    return but(id) || (!isFormula(cell) && valueOf(cell) === null);
  });
// How the cells of a row look in a column that say nothing of it themselves.
const lookIn = (t: Tab, column: string, { style, head }: { style?: unknown; head?: unknown }): Row => {
  const its = isHead({ head }) ? undefined : t.columns.find(({ id }) => id === column)?.style;
  return { ...(isObj(its) ? its : {}), ...(isObj(style) ? style : {}) };
};

/**
 * `now`, with what's in `from` over what's in `to`. `was`: the book before `along` had anything follow. `alone`: how a row
 * looks stays, though all that was in it goes.
 */
export function movedCells(was: Book, now: Book, from: BlockAt, to: BlockAt, along: Carrier, alone = false): Book {
  const [here, there] = [tabIn(was, from.tab)!, tabIn(was, to.tab)!];
  const at = new Map([here, there].map(({ id }) => [id, indexOf(rowsIn(was, id))]));
  const before = ({ id: tab }: Tab, id: string): SheetRow => rowsIn(was, tab)[at.get(tab)!.get(id)!];
  const open = new Map<string, { tab: string; y: number; fields: Fields }>();
  const fieldsIn = ({ id: tab }: Tab, id: string): Fields => {
    const path = pathOf(tab, id);
    let one = open.get(path);
    if (!one) {
      const y = at.get(tab)!.get(id)!;
      open.set(path, (one = { tab, y, fields: fieldsOf(rowsIn(now, tab)[y]) }));
    }
    return one.fields;
  };

  // They're all taken before the first is put anywhere: that may be where another one was.
  const [rows, columns, others] = [new Set(from.rows), new Set(from.columns), new Set(to.columns)];
  const merged: Area[] = [];
  const taken = from.rows.map((id) => {
    const [r, fields] = [before(here, id), fieldsIn(here, id)];
    const cells = from.columns.map((column) => {
      const [cell, size] = [cellOf(r, column), isObj(r.merged) ? own(r.merged, column) : undefined];
      // One that a formula elsewhere fills stays, and what it says goes.
      const isFilled = isSpill(cell) && !along.has(`=${cell.spill}`, here.id);
      const isWhole = isObj(size) && isKept(size[CELLS]) && along.has(`=${size[CELLS]}`, here.id);
      const out = {
        cell: isFilled ? cell.value : own(fields.cells, column),
        style: own(fields.styles, column),
        merged: isWhole ? (own(fields.merged, column) as Row) : undefined,
        look: lookIn(here, column, r),
      };
      if (!isFilled) delete fields.cells[column];
      delete fields.styles[column];
      if (isWhole) delete fields.merged[column];
      const area = out.merged && areaIn(out.merged[CELLS] as string, there.id, was)?.area;
      if (area) merged.push(area);
      return out;
    });
    // With all that's in a row goes how the row looks.
    if (alone || !isBlank(r, here, (column) => columns.has(column))) return { cells, look: null };
    const { style, head } = fields;
    fields.style = fields.head = undefined;
    return { cells, look: { style, head } };
  });
  // Merged cells that are there make room for those that come.
  if (merged.length)
    for (const { row, column, area } of mergedOf(was, there))
      if (merged.some((one) => meet(one, area))) delete fieldsIn(there, row).merged[column];

  to.rows.forEach((id, i) => {
    const [fields, { cells, look }] = [fieldsIn(there, id), taken[i]];
    const goes = (column: string) => here === there && rows.has(id) && columns.has(column);
    if (look && isBlank(before(there, id), there, (column) => others.has(column) || goes(column)))
      Object.assign(fields, look);
    to.columns.forEach((column, j) => {
      const { cell, style, merged: size, look: had } = cells[j];
      // A blank one clears what's there, but for what a formula fills.
      if (cell !== undefined || !isSpill(own(fields.cells, column))) set(fields.cells, column, cell);
      // It looks as it did, where its new row and column make it look otherwise.
      const has = lookIn(there, column, fields);
      const more = Object.entries(had).filter(([key, value]) => !same(own(has, key), value));
      const isPlain = !more.length || (style !== undefined && !isObj(style));
      set(fields.styles, column, isPlain ? style : { ...Object.fromEntries(more), ...(style as Row) });
      if (size) put(fields.merged, column, size);
    });
  });
  const next = new Map(now.rows);
  for (const { id } of [here, there]) {
    const list = [...next.get(id)!];
    for (const { tab, y, fields } of open.values()) if (tab === id) list[y] = withThem(rowsIn(now, tab)[y], fields);
    next.set(id, list);
  }
  return { ...now, rows: next };
}

/**
 * A tab whose cells have moved: the conditional formats that are for some of those alone go along, with the columns that
 * they look at.
 */
export function movedFormats(
  tab: Tab,
  rows: ReadonlyMap<string, string>,
  columns: ReadonlyMap<string, string>,
  along: Carrier,
): Tab {
  const all = tab.conditionalFormats;
  if (!isKeyed(all)) return tab;
  // In the same rows, one may look at a column that stays.
  const isBeside = [...rows].every(([from, to]) => from === to);
  const now: Row = { ...all };
  for (const [name, rule] of Object.entries(all)) {
    if (!isThing(rule) || !isKept(rule.range) || !along.has(`=${rule.range}`, tab.id)) continue;
    if (!isBeside && !columnsTested(rule).every((id) => columns.has(id))) continue;
    const range = along.to(`=${rule.range}`, tab.id).slice(1);
    put(now, name, { ...(rule.when === undefined ? rule : testing(rule, columns)), range });
  }
  return same(now, all) ? tab : withFields(tab, { conditionalFormats: now });
}

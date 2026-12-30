// A whiteboard while it's edited: its rows as a board, each edit as the format has it be, and no more of them than a board
// holds.

import { Live, Refused } from "../../live.js";
import { applied, isObj, orderMended } from "../../rows.js";
import type { RowChange, RowChanges, Rows } from "../../rows.js";
import {
  BOARD_JSON,
  ELEMENTS_MAX,
  PAGES,
  ROWS_MAX,
  ROW_MAX,
  boardFrom,
  ends,
  idOf,
  isElement,
  pathOf,
} from "../../../board.js";
import type { Board } from "../../../board.js";
import { settledPages } from "./pages.js";
import { ordered, settled } from "./rules.js";

const bytes = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length;
const weight = (rows: Rows): number => bytes(Object.fromEntries([...rows].filter(([path]) => path !== BOARD_JSON)));

export class Store extends Live {
  #of: Rows | null = null;
  #board!: Board;
  // The elements that were put here (true) or taken out.
  #mine = new Map<string, boolean>();
  #pages = new Set<string>(); // and the pages
  #locked = new Set<string>(); // those that were locked as they were put here, which the step back takes out all the same
  // No less than its rows weigh: they're only weighed again once that's too much.
  #most = Infinity;

  get now(): Board {
    if (this.#of !== this.rows) [this.#of, this.#board] = [this.rows, boardFrom(this.rows)];
    return this.#board;
  }
  protected override fit(rows: Rows, patch: RowChanges, back: boolean): RowChanges {
    const b = rows === this.rows ? this.now : boardFrom(rows);
    const out = settledPages(b, rows, settled(b, patch, back, this.#locked), back, this.#pages);
    const now = applied(rows, out);
    const paths = Object.keys(out).filter(isElement);
    const more = paths.filter((path) => now.has(path) && !rows.has(path)).length;
    if (more && b.elements.size + more > ELEMENTS_MAX)
      throw new Refused(`A whiteboard holds up to ${ELEMENTS_MAX.toLocaleString("en")} elements.`);
    if (paths.some((path) => out[path] && bytes(now.get(path)) > ROW_MAX))
      throw new Refused("That's more than one element holds.");
    if (out[PAGES] && bytes(now.get(PAGES)) > ROW_MAX) throw new Refused("A whiteboard doesn't hold that many pages.");
    this.#most += bytes(out);
    if (this.#most > ROWS_MAX) {
      const heavy = weight(now);
      if (heavy > ROWS_MAX && heavy > weight(rows)) throw new Refused("The whiteboard is full.");
      this.#most = heavy;
    }
    const isLocked = (row: unknown) => isObj(row) && row.locked === true;
    for (const path of paths) {
      if (now.has(path) === rows.has(path)) continue;
      this.#mine.set(idOf(path), now.has(path));
      if (isLocked(now.get(path))) this.#locked.add(idOf(path));
    }
    if (out[PAGES])
      for (const id of Object.keys(boardFrom(now).pages)) if (!Object.hasOwn(b.pages, id)) this.#pages.add(id);
    return out;
  }
  // Somebody else's edit, made while ours was on its way, may have an order without what's new here, or with what's gone,
  // and may have taken out what a new arrow joins.
  protected override mend(was: Rows): RowChanges {
    this.#most = Infinity;
    const [had, b] = [boardFrom(was), this.now];
    const out: Record<string, RowChange> = {};
    for (const [id, d] of b.elements)
      if (d.type === "arrow" && ends(d).some((e) => had.elements.has(e) && !b.elements.has(e))) out[pathOf(id)] = null;
    const order = orderMended(b.order, had.order, this.#mine, (id) => b.elements.has(id));
    if (order) Object.assign(out, ordered(b, order));
    return Object.keys(out).length ? settled(b, out) : out;
  }
}

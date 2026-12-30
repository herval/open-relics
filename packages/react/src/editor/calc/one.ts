// One formula as the calculator (calc.ts) has it.

import { rowsIn, tabIn } from "../workbook/book.js";
import type { Book } from "../workbook/book.js";
import type { Area, Column, Formula, SheetRow, Value } from "../workbook/cells.js";
import { addressed, refsIn } from "../workbook/refs.js";
import { mayBeDate } from "./dates.js";
import { fitted, isSign, many, SIZED } from "./dialect.js";
import { LIMIT, workbook } from "./engine.js";
import type { Engine } from "./engine.js";
import { functionsOf, partsOf, refsOf, textOf } from "./formula.js";
import type { Parts } from "./formula.js";
import { CLOCKS, RANDOM, register } from "./functions.js";
import { keyOf, tabCalled, whereIs } from "./places.js";
import type { Place, Size, Where } from "./places.js";
import { isError, isWorded } from "./values.js";

export interface One extends Place {
  /** Its place in one (`keyOf`). */
  key: string;
  /** In the engine's words, and in their parts, where it's one that can be read. */
  text: string;
  fit: Parts | null;
  /** Cells that a formula filled with a blank are so to it (dialect.ts, `blankly`). */
  soft: boolean;
  /** It may name others, in a text that it works out. */
  others: boolean;
  /** It keeps the value it came with because there's no room for what it fills, until there is. */
  crowded: boolean;
  /** What it names, where that's in the sheet. */
  names: readonly Where[];
  /** Where what it gives may be a date, whatever the engine says. */
  dated: Parts | null;
  /** It may fill cells: */
  fills: boolean;
  /** as many as what's in others makes it, */
  sized: boolean;
  /** or as its own tab has rows, or columns. */
  open: boolean;
  /** It's in the engine as if its tab had so many, to see whether that's enough for it. */
  given: Size | null;
  /** It has a function that nothing here knows, or a random one, or one that goes by the clock. */
  lacks: boolean;
  random: boolean;
  ticks: boolean;
  /** What it's in the engine as (calc.ts). */
  as: "itself" | "kept" | "held" | "blocked" | "endless" | "unread";
  /** The cells that it fills. */
  filled: readonly Place[];
  /** The value it has, or that of a cell it fills, says more than the engine does: 5 kg. */
  worded: boolean;
  /** Something that it names has changed: the value it came with says nothing any more. */
  free: boolean;
}
/** And what it says then. */
export const SAYS = { blocked: "#SPILL!", endless: "#REF!", unread: "#ERROR!" } as const;
/** There's no room for what it fills. */
export const isBlocked = (value: Value | null): boolean => isError(value) && value.error === SAYS.blocked;

const known = new Map<string, boolean>();
// Whether anything here has a function by this name: the engine says #NAME? for one it doesn't.
function knows(engine: Engine, name: string): boolean {
  let has = isSign(name) || known.get(name);
  if (has === undefined) {
    const b = workbook(engine, "S", { maxEvalTimeMs: LIMIT, enableChangelog: false });
    try {
      register(b, engine.patterns, undefined);
      b.setFormula("S", 1, 1, `=${name}()`);
      b.evaluateAllWithDelta({ maxDeltaRecords: 10 });
      const s = b.sheet("S");
      has = s.getValue(1, 1) !== "#NAME?";
      s.free();
    } catch {
      // It took too long, on a slow machine say, and that says nothing: the formula is calculated, whatever that comes to.
      return true;
    } finally {
      b.free();
    }
    if (known.size > 2000) known.clear();
    known.set(name, has);
  }
  return has;
}

export function read(engine: Engine, book: Book, { tab, y, x }: Place, { formula, value = null }: Formula): One {
  const MAX = Number.MAX_SAFE_INTEGER;
  const said = addressed(formula, tab, book, true);
  const parts = partsOf(said);
  const fit = parts && fitted(parts, { tab: tabIn(book, tab)!.name, y, x });
  const calls = parts ? functionsOf(parts) : new Set<string>();
  const fills = !!fit && many(fit);
  const isOpen = ({ tab: name, area }: { tab: string | null; area: Area }) =>
    (area.bottom === MAX || area.right === MAX) && (name === null || tabCalled(book, name) === tab);
  return {
    ...{ tab, y, x, key: keyOf(tab, y, x) },
    text: fit ? `=${textOf(fit)}` : said,
    fit,
    soft: false,
    others: calls.has("INDIRECT") || calls.has("OFFSET"),
    crowded: false,
    names: fit ? refsOf(fit).flatMap((r) => whereIs(book, tab, r) ?? []) : [],
    dated: parts && mayBeDate(parts) ? parts : null,
    fills,
    sized: [...calls].some((name) => SIZED.has(name)),
    open: fills && refsIn(addressed(formula, tab, book)).some(isOpen),
    given: null,
    lacks: [...calls].some((name) => !knows(engine, name)),
    random: RANDOM.some((name) => calls.has(name)),
    ticks: CLOCKS.some((name) => calls.has(name)),
    as: "itself",
    filled: [],
    worded: isWorded(value),
    free: false,
  };
}
/** A book whose tab has so many rows and columns, blank ones after its own. */
export function withRoom(book: Book, tab: string, { rows, columns }: Size): Book {
  const more = <T>(list: readonly T[], n: number, blank: T): readonly T[] =>
    n > list.length ? [...list, ...Array.from({ length: n - list.length }, () => blank)] : list;
  const row: SheetRow = { id: "", at: "", cells: {} };
  const column = { id: "" } as Column;
  const tabs = book.shape.tabs.map((t) => (t.id === tab ? { ...t, columns: more(t.columns, columns, column) } : t));
  return {
    ...book,
    shape: { ...book.shape, tabs },
    rows: new Map([...book.rows, [tab, more(rowsIn(book, tab), rows, row)]]),
  };
}

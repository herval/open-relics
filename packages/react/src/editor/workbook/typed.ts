// What's put in the cells of a tab by somebody who types or pastes it: words as they read (words.ts), formulas with the
// cells they name by id, and each column's format as its first number asks for it.

import { formatNumber } from "../../sheet-values.js";
import { rowsIn } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, formatOf, isFormula, isHead, valueOf } from "./cells.js";
import type { Cell, Column } from "./cells.js";
import type { Edit } from "./edits.js";
import { kept } from "./refs.js";
import { typed } from "./words.js";

/** A formula as it's meant: its brackets closed. */
export function closed(formula: string): string {
  const text = formula.replace(/"(?:[^"]|"")*"?/g, "");
  const open = (text.match(/\(/g) ?? []).length - (text.match(/\)/g) ?? []).length;
  return open > 0 ? formula + ")".repeat(open) : formula;
}
// What a format is about: a percentage, a currency by its sign, or neither.
const kindOf = (format: string | undefined): string =>
  /%/.test(format ?? "") ? "%" : (/[$€£¥₹₩₪₫₱฿]|R\$/.exec(format ?? "")?.[0] ?? "");

export class Typed {
  #book: Book;
  #tab: string;
  #looks = new Map<string, string>(); // a column's format, as its first number asks for
  #numbers = new Map<string, boolean>(); // whether a column has numbers already
  #over: ReadonlySet<string>;
  /** `over`: the rows that are written over, which don't say what format a column has. */
  constructor(book: Book, tab: string, over: Iterable<string> = []) {
    this.#book = book;
    this.#tab = tab;
    this.#over = new Set(over);
  }
  /** Words, as they read in a column. In a header they're words. */
  words(text: string, col: Column, head = false): Cell | null {
    if (head && !text.startsWith("=")) return text.replace(/^'/, "") || null;
    const { cell, format } = typed(text, col, this.#book.locale);
    if (isFormula(cell)) return { formula: kept(closed(cell.formula), this.#tab, this.#book), value: null };
    return format && typeof cell === "number" ? this.#number(cell, format, col) : cell;
  }
  // How a number is typed, $5 or 5%, is how its column shows numbers when it's the first one there, and how its own cell
  // does when the column shows them otherwise.
  #number(n: number, format: string, col: Column): Cell {
    const now = this.#looks.get(col.id) ?? formatOf(col);
    if (now === undefined) {
      if (!this.#hasNumbers(col.id)) {
        this.#looks.set(col.id, format);
        return n;
      }
    } else if (kindOf(now) === kindOf(format) || !kindOf(format)) return n;
    return { number: n, shown: formatNumber(n, format, this.#book.locale) };
  }
  #hasNumbers(column: string): boolean {
    let has = this.#numbers.get(column);
    if (has === undefined) {
      has = rowsIn(this.#book, this.#tab).some(
        (r) => !this.#over.has(r.id) && !isHead(r) && typeof valueOf(cellOf(r, column)) === "number",
      );
      this.#numbers.set(column, has);
    }
    return has;
  }
  /** The columns whose format is the one that their first number asked for. */
  formats(): Edit[] {
    return [...this.#looks].map(([column, format]) => ({ kind: "setColumn", tab: this.#tab, column, to: { format } }));
  }
}

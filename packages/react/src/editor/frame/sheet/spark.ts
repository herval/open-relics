// SPARKLINE, which comes to nothing: what its cell has is a small drawing of the numbers that it names.

import { cellNumber } from "../../../sheet-cells.js";
import { rowsIn } from "../../workbook/book.js";
import type { Book } from "../../workbook/book.js";
import { cellOf, isFormula, valueOf } from "../../workbook/cells.js";
import type { Cell } from "../../workbook/cells.js";
import { addressed, refsIn } from "../../workbook/refs.js";
import { el } from "../ui.js";

const IS = /^=\s*SPARKLINE\(/i;
const KIND = /"charttype"\s*[,;\\]\s*"(\w+)"/i;
const MOST = 2000; // rows
const [WIDE, HIGH, EDGE] = [100, 20, 2];

/** The drawing for a cell of a tab, or null for one that isn't such a formula, or names no numbers. */
export function sparkIn(cell: Cell | undefined, tab: string, book: Book): HTMLElement | null {
  if (!isFormula(cell) || !IS.test(cell.formula)) return null;
  const said = addressed(cell.formula, tab, book);
  const [ref] = refsIn(said);
  const { tabs } = book.shape;
  const on = tabs.find((t) => (ref?.tab ? t.name.toLowerCase() === ref.tab.toLowerCase() : t.id === tab));
  if (!ref || !on) return null;
  const { top, bottom, left, right } = ref.area;
  const columns = on.columns.slice(left, right + 1);
  const numbers = rowsIn(book, on.id)
    .slice(top, Math.min(bottom + 1, top + MOST))
    .flatMap((r) => columns.flatMap((c) => cellNumber(valueOf(cellOf(r, c.id))) ?? []));
  return numbers.length ? drawn(numbers, KIND.exec(said)?.[1].toLowerCase()) : null;
}
function drawn(numbers: readonly number[], kind = "line"): HTMLElement {
  const box = el("span", "spark");
  if (kind === "bar") {
    const parts = numbers.map((n) => Math.max(0, n));
    const all = parts.reduce((sum, n) => sum + n, 0) || 1;
    box.classList.add("is-bar");
    for (const part of parts) {
      const bar = el("i");
      bar.style.width = `${(part / all) * 100}%`;
      box.append(bar);
    }
    return box;
  }
  const isColumns = kind === "column";
  const from = isColumns ? [0, ...numbers] : numbers;
  const [low, high] = [from.reduce((a, b) => Math.min(a, b)), from.reduce((a, b) => Math.max(a, b))];
  const y = (n: number) => (high === low ? HIGH / 2 : HIGH - EDGE - ((n - low) / (high - low)) * (HIGH - 2 * EDGE));
  const step = WIDE / (isColumns ? numbers.length : Math.max(1, numbers.length - 1));
  const column = (n: number, i: number) =>
    `<rect x="${(i + 0.1) * step}" y="${Math.min(y(n), y(0))}" width="${step * 0.8}" height="${Math.max(0.5, Math.abs(y(n) - y(0)))}" fill="currentColor"/>`;
  const line = `<polyline points="${numbers.map((n, i) => `${i * step},${y(n)}`).join(" ")}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
  box.innerHTML = `<svg viewBox="0 0 ${WIDE} ${HIGH}" preserveAspectRatio="none" aria-hidden="true">${isColumns ? numbers.map(column).join("") : line}</svg>`;
  return box;
}

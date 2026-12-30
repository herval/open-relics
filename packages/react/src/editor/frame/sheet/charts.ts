// A tab's charts, over its cells. What each shows is read from the cells and drawn by the reader's own code
// (../../../sheet-chart-data.ts, plot.tsx, drawing.tsx), again when any of that is something else.

import { Drawing } from "../../../drawing.js";
import { plot } from "../../../plot.js";
import { chartData, chartsOf, LINE_MAX } from "../../../sheet-chart-data.js";
import type { Book as SaidBook, SheetChart } from "../../../sheet-chart-data.js";
import type { Tab as SaidTab } from "../../../sheet-cells.js";
import { inTurn } from "../../workbook/book.js";
import type { Book } from "../../workbook/book.js";
import { frozenOf } from "../../workbook/cells.js";
import type { Area, Tab } from "../../workbook/cells.js";
import { readerRows, readerTab } from "../../workbook/looks.js";
import { el } from "../ui.js";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Drawn {
  box: HTMLElement;
  said: string;
}
const LEAST = { w: 220, h: 180 }; // a chart can't be read in less
const LINE = 24; // the title, and what it says of numbers it leaves out
const EDGE = { w: 30, h: 22 }; // its border and the room inside it (sheet.css)

const books = new WeakMap<Book, SaidBook>();
/** The workbook as the reader's code has it. */
export function saidBook(book: Book): SaidBook {
  let out = books.get(book);
  if (!out) {
    out = {
      tabs: book.shape.tabs.map((t) => readerTab(book, t)),
      rowsOf: (tab: SaidTab) => readerRows(book, tab),
      locale: book.locale,
    };
    books.set(book, out);
  }
  return out;
}
/** A chart, and what it's called here: "" for one that can't be edited. */
export interface Named {
  readonly name: string;
  readonly item: SheetChart;
}
/** The charts of a tab that the reader would draw, and where. */
export function chartsIn(book: Book, tab: Tab): Named[] {
  const names = new Map<unknown, string>();
  for (const [name, { id }] of inTurn(tab.charts)) if (!names.has(id)) names.set(id, name);
  return chartsOf(readerTab(book, tab)).map((item) => ({ name: names.get(item.id) ?? "", item }));
}

export class Charts {
  /** Drawn while the frame had no size, as one that isn't in view yet has none: they have to be drawn again. */
  unsized = false;
  #layer = el("div");
  #drawn = new Map<string, Drawn>();
  constructor(laid: HTMLElement) {
    laid.append(this.#layer);
  }
  /** The box of one, by its name. */
  figure(name: string): HTMLElement | null {
    return this.#layer.querySelector(`[data-chart="${CSS.escape(name)}"]`);
  }
  /** `boxOf`: where an area of cells is, in the layer. */
  show(book: Book, tab: Tab, charts: readonly (Named & { area: Area })[], boxOf: (a: Area) => Box): void {
    const held = frozenOf(tab);
    const now = new Map<string, Drawn>();
    for (const { name, item, area } of charts) {
      const at = boxOf(area);
      const key = `${tab.id}/${item.id}`;
      // In less room than it takes to read one, it's drawn smaller.
      const scale = Math.min(1, at.w / LEAST.w, at.h / LEAST.h);
      const size = { w: at.w / scale, h: at.h / scale };
      const had = this.#drawn.get(key);
      const one = drawn(item, readerTab(book, tab), saidBook(book), size, this.#layer, had);
      Object.assign(one.box.style, {
        left: `${at.x}px`,
        top: `${at.y}px`,
        width: `${size.w}px`,
        height: `${size.h}px`,
        transform: scale < 1 ? `scale(${scale})` : "",
      });
      one.box.classList.toggle("is-left", area.left < held.columns);
      one.box.classList.toggle("is-top", area.top < held.rows);
      if (name) {
        one.box.tabIndex = 0;
        one.box.setAttribute("aria-describedby", "chart-way");
        one.box.dataset.chart = name;
      } else for (const own of ["tabindex", "aria-describedby", "data-chart"]) one.box.removeAttribute(own);
      now.set(key, one);
      this.#drawn.delete(key);
    }
    for (const { box } of this.#drawn.values()) box.remove();
    this.#drawn = now;
    this.unsized = [...now.values()].some(({ said }) => !said);
  }
}
// As sheet-charts.tsx and chart.tsx have it for the reader, without what a pointer finds there.
function drawn(
  item: SheetChart,
  tab: SaidTab,
  book: SaidBook,
  size: Pick<Box, "w" | "h">,
  layer: HTMLElement,
  had?: Drawn,
): Drawn {
  const { title, chart } = item;
  const { total, ...drawing } = chartData(chart, tab, book);
  const cut = total > LINE_MAX;
  const width = Math.max(240, Math.round(size.w - EDGE.w));
  const model = (tall: number) => plot(drawing, width, tall);
  const height = size.h - EDGE.h - (title ? LINE : 0) - (cut ? LINE : 0);
  const said = JSON.stringify([title, cut && total, size, model(120)]);
  if (had?.said === said) return had;

  // One that's picked has the keyboard, and stays the same box.
  const box = had?.box ?? el("figure", "chart");
  box.setAttribute("aria-label", title ? `Chart, ${title}` : "Chart");
  box.replaceChildren(...(title ? [el("figcaption", "", title)] : []));
  const inside = el("div", "or-chart");
  const area = el("div", "or-chart-area");
  const first = model(120);
  if (!first) inside.append(el("p", "", "No chart data."));
  else {
    if (first.series.length > 1) {
      const legend = el("div", "or-legend");
      for (const s of first.series) {
        const [name, line] = [el("span"), el("i")];
        line.style.borderColor = s.color;
        name.append(line, s.name);
        legend.append(name);
      }
      inside.append(legend);
    }
    inside.append(area);
  }
  box.append(inside);
  if (cut) {
    const [some, all] = [LINE_MAX, total].map((n) => n.toLocaleString(book.locale));
    box.append(el("small", "", `The first ${some} of ${all} values`));
  }
  // It has to be there to be measured.
  box.style.width = `${size.w}px`;
  if (!had) layer.append(box);
  const m = first && model(Math.max(120, (height - inside.offsetHeight) * Math.max(1, 240 / (size.w - EDGE.w))));
  if (m) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "or-plot-svg");
    svg.setAttribute("viewBox", `0 0 ${m.width} ${m.height}`);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", title || "Chart");
    svg.append(Drawing({ model: m, data: drawing.data }) as unknown as Node);
    area.append(svg);
  }
  return { box, said: box.offsetWidth ? said : "" };
}

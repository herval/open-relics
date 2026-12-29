// The draft charts of a sheet: a dashboard's chart, its labels and numbers read from cells.
import { useMemo } from "react";
import { Chart } from "./chart.js";
import { field, record } from "./data.js";
import { text } from "./files.js";
import {
  areaOf,
  cellNumber,
  cellText,
  decimalsOf,
  formattedNumber,
  type Area,
  type Row,
  type Tab,
} from "./sheet-cells.js";
import { markOf, mergedIn } from "./sheet-looks.js";
import { place, type Box } from "./viewport.js";

const LINE_MAX = 1000;

export type SheetChart = { id: string; title: string; chart: Row; area: Area };
/** A tab's charts that have a place and something to show. */
export function chartsOf(tab: Tab): SheetChart[] {
  if (!Array.isArray(tab.charts)) return [];
  const ids = new Set<string>();
  return tab.charts.slice(0, 20).flatMap((chart) => {
    const id = text(field(chart, "id")),
      area = areaOf(field(chart, "at"), 0);
    if (!record(chart) || !Array.isArray(chart.series) || !area || !id || ids.has(id)) return [];
    ids.add(id);
    return [{ id, title: text(chart.title), chart, area }];
  });
}

export type Book = { tabs: Tab[]; rowsOf: (tab: Tab) => Row[]; locale: string };
type Read = { cells: { value: unknown; format: string }[]; total: number; name: string };

// One row or one column of cells, of this tab or of one the range names, and what the cell just before them says.
function lineOf(ref: unknown, tab: Tab, { tabs, rowsOf, locale }: Book): Read | undefined {
  const source = text(ref),
    cut = source.lastIndexOf("!");
  const name = source.slice(0, Math.max(0, cut)).replace(/^'(.*)'$/s, "$1").replaceAll("''", "'");
  const from = cut < 0 ? tab : tabs.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (!from) return;
  const list = rowsOf(from);
  const area = areaOf(source.slice(cut + 1), list.length);
  if (!area) return;
  const { top, left } = area;
  const across = area.top === area.bottom && area.right > left;
  const total = across ? area.right - left + 1 : area.bottom - top + 1;
  const cell = (row: number, col: number) => {
    const column = from.columns[col];
    const value = column && field(list[row]?.cells, column.id);
    return { value, format: list[row]?.head === true ? "" : text(column?.format) };
  };
  const [row, col] = across ? [top, left - 1] : [top - 1, left];
  const merged = mergedIn(list, from.columns, row, row + 1).get(row + ":" + col);
  const before = merged ? cell(merged.row, merged.col) : cell(row, col);
  return {
    cells: Array.from({ length: Math.min(total, LINE_MAX) }, (_, i) =>
      across ? cell(top, left + i) : cell(top + i, left),
    ),
    total,
    name: cellText(before.value, before.format, locale),
  };
}

function read(chart: Row, tab: Tab, book: Book) {
  const x = lineOf(chart.x, tab, book);
  const scatter = chart.kind === "scatter";
  const lines = (Array.isArray(chart.series) ? chart.series : []).slice(0, 8).flatMap((series) => {
    const line = lineOf(field(series, "values"), tab, book);
    return line ? [{ line, name: text(field(series, "name")) || line.name, color: markOf(field(series, "color")) }] : [];
  });
  const data = {
    kind: chart.kind,
    x: scatter ? undefined : x?.cells.map(({ value, format }) => cellText(value, format, book.locale)),
    series: lines.map(({ line, name }) => {
      const values = line.cells.map(({ value }) => cellNumber(value));
      if (!scatter) return { name, values };
      return { name, points: values.map((y, i) => ({ x: cellNumber(x?.cells[i]?.value), y })) };
    }),
  };
  // A series' numbers show as its first does in its cell, and the axis' as they all do. Where they differ, and on a
  // scatter's two axes, it has plain ones.
  const patterns = lines.map(({ line }) => {
    const first = line.cells.find(({ value }) => cellNumber(value) !== null);
    return first && text(field(first.value, "format"), first.format);
  });
  const [shared = "", ...others] = new Set(patterns.filter((pattern) => !scatter && pattern !== undefined));
  const axis = others.length ? "" : shared;
  return {
    data,
    colors: lines.map(({ color }) => color),
    // Steps such as 0.1 add up to 0.30000000000000004.
    formatNumber: (n: number) => formattedNumber(Number(n.toPrecision(15)), axis, book.locale),
    formatValue: (n: number, i: number) => formattedNumber(n, (!scatter && patterns[i]) || "", book.locale),
    decimals: decimalsOf(axis),
    total: Math.max(0, ...lines.map(({ line }) => line.total)),
  };
}

/** With a `box` it lies there, over the cells, and fills it. Without one it's as wide as there's room for. */
export function ChartOfCells({ item, tab, book, box }: { item: SheetChart; tab: Tab; book: Book; box?: Box }) {
  const { title, chart } = item;
  const { total, ...drawing } = useMemo(() => read(chart, tab, book), [chart, tab, book]);
  const cut = total > LINE_MAX;
  // documents.css sets the frame's 22 px and a line's 24.
  const height = box && box.h - 22 - (title ? 24 : 0) - (cut ? 24 : 0);
  return (
    <figure className="or-sheet-chart" style={box && { ...place(box), left: undefined, insetInlineStart: box.x }}>
      {title && <figcaption title={title}>{title}</figcaption>}
      <Chart {...drawing} title={title || undefined} height={height} />
      {cut && (
        <small>
          The first {LINE_MAX.toLocaleString(book.locale)} of {total.toLocaleString(book.locale)} values
        </small>
      )}
    </figure>
  );
}

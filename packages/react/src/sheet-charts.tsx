// The draft charts of a sheet: a dashboard's chart, its labels and numbers read from cells.
import { useMemo } from "react";
import { Chart } from "./chart.js";
import type { Tab } from "./sheet-cells.js";
import { chartData, LINE_MAX, type Book, type SheetChart } from "./sheet-chart-data.js";
import { place, type Box } from "./viewport.js";

/** With a `box` it lies there, over the cells, and fills it. Without one it's as wide as there's room for. */
export function ChartOfCells({ item, tab, book, box }: { item: SheetChart; tab: Tab; book: Book; box?: Box }) {
  const { title, chart } = item;
  const { total, ...drawing } = useMemo(() => chartData(chart, tab, book), [chart, tab, book]);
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

import { useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import type { About, Ask } from "./asks.js";
import { field, record, scalar } from "./data.js";
import { columnFormats } from "./formats.js";
import type { PanelData } from "./registry.js";
import { StatusBadge } from "./status.js";

function cellValue(cell: unknown) {
  return record(cell) ? cell.meter ?? cell.text ?? cell.status : cell;
}

function Cell({ value, show }: { value: unknown; show?: (value: unknown) => string | undefined }) {
  if (record(value) && typeof value.meter === "number" && Number.isFinite(value.meter)) {
    const n = Math.max(0, Math.min(100, value.meter));
    return (
      <>
        <meter min={0} max={100} value={n} aria-label={n + "%"} /> {Math.round(n)}%
      </>
    );
  }
  if (record(value) && value.status) return <StatusBadge value={value} />;
  const text = cellValue(value);
  return <>{show?.(text) ?? (scalar(text) ? text : "—")}</>;
}

/** Which of two cells comes first, smallest first. */
export function compareCells(a: unknown, b: unknown): number {
  const x = cellValue(a), y = cellValue(b);
  return typeof x === "number" && typeof y === "number"
    ? x - y
    : String(scalar(x) ? x : "").localeCompare(String(scalar(y) ? y : ""), undefined, { numeric: true });
}

export type TableSort = { col: number; dir: "asc" | "desc" };
export type TableProps = {
  data: PanelData;
  /** For host-sorted rows, supply the current sort and a handler for header clicks. */
  manualSort?: { by: TableSort | null; onSort?: (column: number) => void };
  /** Column index to bar percentages in the original input row order. */
  bars?: ReadonlyMap<number, readonly (number | null)[]>;
  empty?: ReactNode;
  /** Rows to show at once. Default data.pageSize; without either, every row shows. */
  pageSize?: number;
  /** How its columns show numbers and dates, by their names. Default data.formats. */
  formats?: unknown;
  /** The language of those, as in "pt-BR". Default: the browser's. */
  locale?: string;
  /** What a click on a row asks. */
  ask?: Ask;
  /** Whose rows these are: while it's the same, more of them don't take the reader back to the first page. Default data.rows. */
  of?: unknown;
  /** Under it, beside its pages: a button for more rows, or for a file of them. */
  children?: ReactNode;
};

export function Table({
  data, manualSort, bars, empty, pageSize = Number(data.pageSize), formats = data.formats, locale, ask, of = data.rows, children,
}: TableProps) {
  const [picked, setPicked] = useState<TableSort>();
  // New data or a new sort starts at the first page: a page belongs to the rows it was picked in.
  const [place, setPlace] = useState<{ rows: unknown; page: number }>();
  const raw = Array.isArray(data.rows) ? data.rows : [];
  const columns = Array.isArray(data.columns) && data.columns.length
    ? data.columns.filter(scalar)
    : Object.keys(raw.find(record) ?? {});
  const defaultSort = scalar(data.sort) ? String(data.sort) : "";
  const by = manualSort ? manualSort.by : (picked ?? {
    col: columns.findIndex((c) => String(c) === defaultSort.replace(/^-/, "")),
    dir: defaultSort.startsWith("-") ? "desc" : "asc",
  });
  const rows = raw.map((row, id) => ({
    id,
    cells: columns.map((c, i) => (Array.isArray(row) ? row[i] : field(row, String(c)))),
  }));
  if (!rows.length || !columns.length) return <>{empty ?? <p>No rows.</p>}{children && <div className="or-pages">{children}</div>}</>;
  const shows = columnFormats(formats, columns, locale);
  if (!manualSort && by && by.col >= 0 && by.col < columns.length) {
    rows.sort((a, b) => {
      const order = compareCells(a.cells[by.col], b.cells[by.col]);
      return by.dir === "desc" ? -order : order;
    });
  }
  const sort = manualSort ? manualSort.onSort && ((col: number) => {
    setPlace(undefined);
    manualSort.onSort?.(col);
  }) : (col: number) => {
    setPlace(undefined);
    setPicked({ col, dir: col === by?.col && by.dir === "asc" ? "desc" : "asc" });
  };
  const size = pageSize >= 1 ? Math.floor(pageSize) : rows.length;
  const pages = Math.ceil(rows.length / size);
  const page = place && place.rows === of ? Math.min(place.page, pages - 1) : 0;
  const start = page * size;
  const go = (to: number) => setPlace({ rows: of, page: to });
  const numeric = columns.map((_, i) => i > 0 && rows.every(({ cells }) => {
    const v = cells[i];
    return v == null || v === "" || (scalar(v) && /^[\s$€£+−-]*[\d.,]+\s*[%kKmMbB]?$/.test(String(v)));
  }));
  // What a row says, by its columns: as it is, and as it's shown.
  const about = (cells: readonly unknown[]): [About, About] => {
    const own: Record<string, string | number> = {}, shown: Record<string, string | number> = {};
    columns.forEach((name, i) => {
      const value = cellValue(cells[i]);
      if (!scalar(value)) return;
      own[name] = value;
      shown[name] = shows[i]?.(value) ?? value;
    });
    return [own, shown];
  };
  // Words that somebody selects in a row aren't a question about it.
  const asks = (cells: readonly unknown[]) => ask && ((event: MouseEvent) => {
    if (event.detail && getSelection()?.toString()) return;
    ask.send(...about(cells));
  });
  const table = (
    <div className="or-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((col, i) => {
              const direction = by?.col === i ? by.dir : undefined;
              return (
                <th key={i} scope="col" data-numeric={numeric[i] || undefined}
                  aria-sort={direction ? direction === "desc" ? "descending" : "ascending" : undefined}>
                  {sort ? (
                    <button type="button" onClick={() => sort(i)}>
                      {col}
                      <span aria-hidden="true">{direction ? direction === "desc" ? "↓" : "↑" : ""}</span>
                    </button>
                  ) : col}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.slice(start, start + size).map(({ cells, id }) => (
            <tr key={id} data-asks={ask ? "" : undefined} onClick={asks(cells)} title={ask?.says(about(cells)[1])}>
              {cells.map((cell, i) => {
                const bar = bars?.get(i)?.[id];
                const style = bar != null && Number.isFinite(bar)
                  ? { "--or-bar": Math.min(100, Math.max(0, bar)) + "%" } as CSSProperties
                  : undefined;
                return (
                  <td key={i} data-numeric={numeric[i] || undefined} data-shown={shows[i] ? "" : undefined} data-bar={style ? "" : undefined} style={style}>
                    {ask && !i ? (
                      <button type="button" className="or-row-ask"><Cell value={cell} show={shows[i]} /></button>
                    ) : <Cell value={cell} show={shows[i]} />}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  if (pages <= 1 && !children) return table;
  return (
    <>
      {table}
      <div className="or-pages" role="group" aria-label={pages > 1 ? "Pages" : "Rows"}>
        {children}
        {pages > 1 && (
          <>
            <span role="status">{start + 1}–{Math.min(start + size, rows.length)} of {rows.length}</span>
            <button type="button" disabled={!page} aria-label="Previous page" onClick={() => go(page - 1)}>‹</button>
            <button type="button" disabled={page === pages - 1} aria-label="Next page" onClick={() => go(page + 1)}>›</button>
          </>
        )}
      </div>
    </>
  );
}

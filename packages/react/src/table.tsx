import { useState, type CSSProperties, type ReactNode } from "react";
import { field, record, scalar } from "./data.js";
import type { PanelData } from "./registry.js";
import { StatusBadge } from "./status.js";

function cellValue(cell: unknown) {
  return record(cell) ? cell.meter ?? cell.text ?? cell.status : cell;
}

function Cell({ value }: { value: unknown }) {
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
  return <>{scalar(text) ? text : "—"}</>;
}

export type TableSort = { col: number; dir: "asc" | "desc" };
export type TableProps = {
  data: PanelData;
  /** For host-sorted rows, supply the current sort and a handler for header clicks. */
  manualSort?: { by: TableSort | null; onSort?: (column: number) => void };
  /** Column index to bar percentages in the original input row order. */
  bars?: ReadonlyMap<number, readonly (number | null)[]>;
  empty?: ReactNode;
};

export function Table({ data, manualSort, bars, empty }: TableProps) {
  const [picked, setPicked] = useState<TableSort>();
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
  if (!rows.length || !columns.length) return <>{empty ?? <p>No rows.</p>}</>;
  if (!manualSort && by && by.col >= 0 && by.col < columns.length) {
    rows.sort((a, b) => {
      const x = cellValue(a.cells[by.col]), y = cellValue(b.cells[by.col]);
      const order = typeof x === "number" && typeof y === "number"
        ? x - y
        : String(scalar(x) ? x : "").localeCompare(String(scalar(y) ? y : ""), undefined, { numeric: true });
      return by.dir === "desc" ? -order : order;
    });
  }
  const sort = manualSort ? manualSort.onSort : (col: number) =>
    setPicked({ col, dir: col === by?.col && by.dir === "asc" ? "desc" : "asc" });
  const numeric = columns.map((_, i) => i > 0 && rows.every(({ cells }) => {
    const v = cells[i];
    return v == null || v === "" || (scalar(v) && /^[\s$€£+−-]*[\d.,]+\s*[%kKmMbB]?$/.test(String(v)));
  }));
  return (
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
          {rows.map(({ cells, id }) => (
            <tr key={id}>
              {cells.map((cell, i) => {
                const size = bars?.get(i)?.[id];
                const style = size != null && Number.isFinite(size)
                  ? { "--or-bar": Math.min(100, Math.max(0, size)) + "%" } as CSSProperties
                  : undefined;
                return (
                  <td key={i} data-numeric={numeric[i] || undefined} data-bar={style ? "" : undefined} style={style}>
                    <Cell value={cell} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

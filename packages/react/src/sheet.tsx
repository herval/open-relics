import { useMemo, useState, type CSSProperties } from "react";
import { field, record, uniqueIds } from "./data.js";
import { color, jsonObject, number, text, useRows } from "./files.js";
import { Markdown } from "./markdown.js";
import { defineReader, type Files, type Host, type Rows } from "./registry.js";
import { Picker } from "./viewport.js";

type Column = {
  id: string;
  width?: number;
  type?: string;
  format?: string;
  options?: { label: string; color?: string }[];
  several?: boolean;
};
type Tab = { id: string; name: string; columns: Column[]; frozen?: { rows?: number; columns?: number } };
type Workbook = { locale?: string; timeZone?: string; tabs: Tab[] };

function shape(raw: unknown) {
  if (!record(raw) || !Array.isArray(raw.tabs) || !raw.tabs.length) throw Error("Missing tabs.");
  uniqueIds(raw.tabs);
  for (const tab of raw.tabs) {
    if (typeof tab.name !== "string" || !Array.isArray(tab.columns) || !tab.columns.length) throw Error("Invalid tab.");
    uniqueIds(tab.columns);
  }
  return raw as Workbook;
}
export const readSheet = (source: string) => shape(jsonObject(source));

function tabRows(rows: Rows, id: string) {
  const list = field(rows, id);
  if (Array.isArray(list)) return list.filter(record);
  const ordered = Object.entries(rows)
    .filter(([key]) => key.startsWith(id + "/") && key.split("/").length === 2)
    .map(([, row]) => row)
    .filter(record);
  return ordered.sort((a, b) => (text(a.at) < text(b.at) ? -1 : text(a.at) > text(b.at) ? 1 : 0));
}

function address(index: number) {
  let result = "";
  for (let i = index + 1; i; i = Math.floor((i - 1) / 26)) result = String.fromCharCode(65 + ((i - 1) % 26)) + result;
  return result;
}
function formattedNumber(n: number, pattern: string, locale: string) {
  const spec = pattern.match(/([#$€£¥]*)([#,0]*0)(?:\.([0#]+))?(%?)/);
  if (!spec) return String(n);
  const digits = spec[3] ?? "";
  const decimals = Math.min(digits.length, 20);
  const amount = new Intl.NumberFormat(locale, {
    useGrouping: spec[2].includes(","),
    minimumFractionDigits: Math.min(decimals, digits.replace(/#/g, "").length),
    maximumFractionDigits: decimals,
    style: spec[4] ? "percent" : "decimal",
  }).format(n);
  return pattern.replace(spec[0], () => spec[1].replace(/#/g, "") + amount);
}

function formattedDate(cell: Record<string, unknown>, format: string, locale: string) {
  const value = text(cell.date) || text(cell.dateTime) || text(cell.time);
  if (!value || !/[ymdhs]/i.test(format) || /[0#%]/.test(format)) return value;
  const date = new Date((cell.time ? "2000-01-01T" + value : value.includes("T") ? value : value + "T00:00") + "Z");
  if (!Number.isFinite(date.getTime())) return value;
  // The file stores local calendar values without a zone offset.
  const pad = (n: number) => String(n).padStart(2, "0");
  return format.replace(/yyyy|yy|mmmm|mmm|mm|dd|hh|ss|m|d|h/gi, (token, index) => {
    const time = !!cell.time || /h/i.test(format.slice(0, index));
    switch (token.toLowerCase()) {
      case "yyyy":
        return String(date.getUTCFullYear());
      case "yy":
        return pad(date.getUTCFullYear() % 100);
      case "mmmm":
      case "mmm":
        return date.toLocaleString(locale, { month: token.length === 3 ? "short" : "long", timeZone: "UTC" });
      case "mm":
        return pad(time ? date.getUTCMinutes() : date.getUTCMonth() + 1);
      case "m":
        return String(time ? date.getUTCMinutes() : date.getUTCMonth() + 1);
      case "dd":
        return pad(date.getUTCDate());
      case "d":
        return String(date.getUTCDate());
      case "hh":
        return pad(date.getUTCHours());
      case "h":
        return String(date.getUTCHours());
      default:
        return pad(date.getUTCSeconds());
    }
  });
}

function unwrap(cell: unknown) {
  return record(cell) && ("formula" in cell || "spill" in cell) ? cell.value : cell;
}
export function cellText(cell: unknown, pattern = "", locale = "en-US"): string {
  const value = unwrap(cell);
  const format = text(field(cell, "format"), pattern);
  if (typeof value === "number") return formattedNumber(value, format, locale);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (Array.isArray(value)) return value.map((v) => text(field(v, "name"), text(v))).join(", ");
  if (!record(value)) return text(value);
  return (
    text(value.shown) ||
    text(value.error) ||
    text(value.name) ||
    text(value.markdown) ||
    formattedDate(value, format, locale)
  );
}
function Cell({
  value,
  column,
  locale,
  files,
  host,
}: {
  value: unknown;
  column?: Column;
  locale: string;
  files: Files;
  host?: Host;
}) {
  const actual = unwrap(value);
  if (typeof actual === "boolean")
    return <input type="checkbox" checked={actual} disabled aria-label={actual ? "Checked" : "Unchecked"} />;
  if (record(actual) && typeof actual.markdown === "string")
    return <Markdown source={actual.markdown} files={files} host={host} inline />;
  const label = cellText(value, column?.format, locale);
  if (column?.type === "dropdown" && label) {
    const choices = Array.isArray(actual)
      ? actual.filter((s) => typeof s === "string")
      : column.several
        ? label.split(/,\s*/)
        : [label];
    return (
      <>
        {choices.map((s, i) => {
          const option = column.options?.find((o) => o.label === s);
          return (
            <span key={i} className="or-chip" style={{ background: color(option?.color, "#e6eeef") }}>
              {s}
            </span>
          );
        })}
      </>
    );
  }
  if (record(actual) && actual.error) return <span className="or-error">{label}</span>;
  return label;
}

function Cells({
  tab,
  rows,
  locale,
  files,
  host,
}: {
  tab: Tab;
  rows: Rows;
  locale: string;
  files: Files;
  host?: Host;
}) {
  const list = useMemo(() => tabRows(rows, tab.id), [rows, tab.id]);
  const [current, set] = useState(0);
  const [picked, select] = useState<{ row: number; col: number }>();
  const frozen = Math.min(list.length, number(tab.frozen?.rows));
  const count = Math.max(12, Math.min(100, Math.floor(4500 / tab.columns.length)));
  const pages = Math.max(1, Math.ceil((list.length - frozen) / count));
  const page = Math.min(current, pages - 1);
  const start = frozen + count * page;
  const labels = tab.columns.map((col, i) => ({ label: address(i), width: number(col.width, 120) }));
  let edge = 48;
  const offsets = labels.map(({ width }) => {
    const x = edge;
    edge += width;
    return x;
  });
  const pinned = (col: number, row: number): CSSProperties => {
    const top = row < frozen,
      left = col < number(tab.frozen?.columns);
    return {
      position: top || left ? "sticky" : undefined,
      zIndex: top && left ? 3 : top ? 2 : left ? 1 : undefined,
      top: top ? (row + 1) * 36 : undefined,
      left: left ? (col < 0 ? 0 : offsets[col]) : undefined,
    };
  };
  function rowCells(row: Record<string, unknown>, r: number) {
    return (
      <tr key={r} data-head={row.head === true}>
        <th scope="row" style={pinned(-1, r)}>
          {r + 1}
        </th>
        {tab.columns.map((column, i) => {
          const value = field(row.cells, column.id);
          const addr = labels[i].label + (r + 1);
          const selected = picked?.row === r && picked.col === i;
          const formula = text(field(value, "formula"));
          const Tag = row.head ? "th" : "td";
          return (
            <Tag
              key={column.id}
              data-selected={selected}
              data-number={typeof unwrap(value) === "number"}
              style={pinned(i, r)}
              scope={row.head ? "col" : undefined}
              onClick={() => select({ row: r, col: i })}
            >
              <div title={formula || cellText(value, column.format, locale)} className="or-cell">
                {formula && (
                  <button type="button" className="or-fx" aria-label={"Show formula " + addr}>
                    ƒ
                  </button>
                )}
                <Cell value={value} column={row.head ? undefined : column} locale={locale} files={files} host={host} />
              </div>
            </Tag>
          );
        })}
      </tr>
    );
  }
  const selected =
    picked && tab.columns[picked.col] ? field(list[picked.row]?.cells, tab.columns[picked.col].id) : undefined;
  if (!list.length) return <p>No rows.</p>;
  return (
    <>
      {picked && labels[picked.col] && (
        <output className="or-formula">
          <b>
            {labels[picked.col].label}
            {picked.row + 1}
          </b>{" "}
          {text(field(selected, "formula"), cellText(selected))}
        </output>
      )}
      <div className="or-sheet-scroll" tabIndex={0}>
        <table style={{ width: edge }} aria-label={tab.name}>
          <colgroup>
            <col style={{ width: 48 }} />
            {labels.map(({ label, width }) => (
              <col key={label} style={{ width }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th style={pinned(-1, -1)} />
              {labels.map(({ label }, i) => (
                <th scope="col" key={label} style={pinned(i, -1)}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.slice(0, frozen).map(rowCells)}
            {list.slice(start, start + count).map((row, i) => rowCells(row, start + i))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="or-tools">
          <button type="button" disabled={page === 0} onClick={() => set(page - 1)}>
            Previous
          </button>
          <output>
            {start + 1}–{Math.min(list.length, start + count)} of {list.length}
          </output>
          <button type="button" disabled={page === pages - 1} onClick={() => set(page + 1)}>
            Next
          </button>
        </div>
      )}
    </>
  );
}

export function Sheet({ model, files, host }: { model: Workbook; files: Files; host?: Host }) {
  const rows = useRows(files, host);
  const [active, set] = useState(model.tabs[0].id);
  if (!rows) return <p role="alert">Cannot open rows.json.</p>;
  let workbook = model;
  if (Object.hasOwn(rows, "sheet/shape")) {
    try {
      workbook = shape(rows["sheet/shape"]);
    } catch {
      return <p role="alert">Invalid sheet layout.</p>;
    }
  }
  const tab = workbook.tabs.find((t) => t.id === active) ?? workbook.tabs[0];
  let locale = "en-US";
  try {
    locale = Intl.getCanonicalLocales(workbook.locale?.replaceAll("_", "-"))[0] ?? locale;
  } catch {
    /* Use default locale. */
  }
  return (
    <section className="or-reader or-sheet">
      <Picker items={workbook.tabs} current={tab.id} select={set} label="Sheets" />
      <Cells key={tab.id} tab={tab} rows={rows} files={files} host={host} locale={locale} />
    </section>
  );
}

export const sheet = defineReader({ marker: "sheet.json", read: readSheet, View: Sheet });

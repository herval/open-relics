import { useMemo, useState, type CSSProperties } from "react";
import { filled } from "./colors.js";
import { field, record } from "./data.js";
import { Designed } from "./designed.js";
import { number, text, useRows } from "./files.js";
import { Markdown, unmarked } from "./markdown.js";
import { defineReader, type Files, type Host, type Rows } from "./registry.js";
import {
  cellNumber,
  cellSource,
  cellText,
  letters,
  readShape,
  readSheet,
  tabRows,
  unwrap,
  type Column,
  type Row,
  type Tab,
  type Workbook,
} from "./sheet-cells.js";
import { chartsOf, type Book } from "./sheet-chart-data.js";
import { ChartOfCells } from "./sheet-charts.js";
import { lookOf, mergedIn, rulesOf, todayIn } from "./sheet-looks.js";
import { Picker, useSize, type Box } from "./viewport.js";

export { readSheet };

// Conditional formats may ask for the same cell's words many times.
const known = new Map<string, string>();
function unmark(markdown: string) {
  const words = known.get(markdown) ?? unmarked(markdown);
  if (known.size > 5000) known.clear();
  known.set(markdown, words);
  return words;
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
  const label = cellText(value, column?.format, locale, unmark);
  if (column?.type === "dropdown" && label) {
    const options = Array.isArray(column.options) ? column.options : [];
    const choices = Array.isArray(actual)
      ? actual.filter((s) => typeof s === "string")
      : column.several
        ? label.split(/,\s*/)
        : [label];
    return (
      <>
        {choices.map((s, i) => {
          const option = options.find((o) => o?.label === s);
          return (
            <span key={i} className="or-chip" style={filled(option?.color)}>
              {s}
            </span>
          );
        })}
      </>
    );
  }
  const people = [actual].flat().flatMap((p) => (field(p, "user") ? text(field(p, "name")) || [] : []));
  if (people.length)
    return (
      <>
        {people.map((name, i) => (
          <span key={i} className="or-chip">
            {name}
          </span>
        ))}
      </>
    );
  if (record(actual) && actual.error) return <span className="or-error">{label}</span>;
  return label;
}

const ROW = 36; // As documents.css has a row, its border included.
const COLUMN = 120;
const CHART = { w: 220, h: 180 }; // The least a chart can be read in: two such columns, six rows.

function Cells({
  tab,
  book,
  today,
  files,
  host,
}: {
  tab: Tab;
  book: Book;
  today: string;
  files: Files;
  host?: Host;
}) {
  const { locale } = book;
  const list = book.rowsOf(tab);
  const charts = useMemo(() => chartsOf(tab), [tab]);
  const rules = useMemo(() => rulesOf(tab, list, today, unmark), [tab, list, today]);
  const { ref, w: room } = useSize();
  const [current, set] = useState(0);
  const [picked, select] = useState<{ row: number; col: number }>();
  const frozen = Math.min(list.length, number(tab.frozen?.rows));
  const frozenColumns = number(tab.frozen?.columns);
  const count = Math.max(12, Math.min(100, Math.floor(4500 / tab.columns.length)));
  const pages = Math.max(1, Math.ceil((list.length - frozen) / count));
  const page = Math.min(current, pages - 1);
  const start = frozen + count * page;
  const merged = useMemo(
    () =>
      new Map([
        ...mergedIn(list, tab.columns, 0, frozen),
        ...mergedIn(list, tab.columns, start, start + count),
      ]),
    [list, tab.columns, frozen, start, count],
  );
  const labels = tab.columns.map((col, i) => ({ label: letters(i), width: number(col.width, COLUMN) }));
  let edge = 48;
  const offsets = labels.map(({ width }) => {
    const x = edge;
    edge += width;
    return x;
  });
  // A merged cell stays in place only when all of it is in what's frozen.
  const pinned = (col: number, row: number, across = 1): CSSProperties => {
    const top = row < frozen,
      left = col + across - 1 < frozenColumns;
    return {
      position: top || left ? "sticky" : undefined,
      zIndex: top && left ? 3 : top ? 2 : left ? 1 : undefined,
      top: top ? (row + 1) * ROW : undefined,
      left: left ? (col < 0 ? 0 : offsets[col]) : undefined,
    };
  };

  // Where a chart lies. Past the last column and row, cells are as big as most.
  const x = (col: number) => (col < labels.length ? offsets[col] : edge + (col - labels.length) * COLUMN);
  const placed = charts.map((item) => {
    const { top, left, bottom, right } = item.area;
    const box: Box = {
      x: x(left) + 6,
      y: (top < start ? top + 1 : top - start + frozen + 1) * ROW + 6,
      w: x(right + 1) - x(left) - 12,
      h: Math.min(bottom - top + 1, 100) * ROW - 12,
    };
    const shown = top < frozen ? page === 0 : top >= start && (top < start + count || page === pages - 1);
    return { item, box, shown, fits: box.w >= CHART.w && box.h >= CHART.h };
  });
  // One whose cells are too small for it goes after them all. With no room for one of the others, so does each.
  // They're back only with a scrollbar's width to spare: the page's may come and go with them, over and over.
  const [over, setOver] = useState(true);
  const need = Math.max(0, ...placed.map(({ box, fits }) => (fits ? box.x + box.w + 8 : 0)));
  const roomy = need + (over ? 0 : 20) <= room;
  if (roomy !== over) setOver(roomy);
  const drawn = placed.filter(({ shown, fits }) => over && fits && shown),
    after = placed.filter(({ fits }) => !over || !fits);

  // The frame draws the table's outer edge, which a merged cell may reach from a row or a column before the last.
  // The letters above have no line under them either.
  const lastRow = Math.min(list.length, start + count) - 1;
  const last = (row: number, col: number) =>
    [row >= lastRow && "row", col === labels.length - 1 && "column"].filter(Boolean).join(" ") || undefined;

  function rowCells(row: Row, r: number) {
    return (
      <tr key={r} data-head={row.head === true}>
        <th scope="row" style={pinned(-1, r)} data-last={last(r, -1)}>
          {r + 1}
        </th>
        {tab.columns.map((column, i) => {
          const cell = merged.get(r + ":" + i);
          if (cell && (cell.top !== r || cell.col !== i)) return null;
          // A merged cell that starts on the page before says the same here. One that starts in the frozen rows
          // says it there, always in view.
          const from = cell ? cell.row : r;
          const blank = from < frozen && r >= frozen;
          const source = cell ? list[from] : row;
          const value = field(source.cells, column.id);
          const addr = letters(i) + (from + 1);
          const selected = picked?.row === from && picked.col === i;
          const formula = text(field(value, "formula"));
          const look = lookOf(rules, source, column, from, i);
          const { rows: down = 1, columns: across = 1 } = cell ?? {};
          const Tag = source.head ? "th" : "td";
          return (
            <Tag
              key={column.id}
              data-selected={selected}
              data-number={cellNumber(value) !== null}
              data-look={!!look?.background || undefined}
              data-last={last(r + down - 1, i + across - 1)}
              colSpan={across > 1 ? across : undefined}
              rowSpan={down > 1 ? down : undefined}
              style={{ ...pinned(i, r, across), ...look }}
              scope={source.head ? (across > 1 ? "colgroup" : "col") : undefined}
              onClick={() => select({ row: from, col: i })}
            >
              <div title={cellSource(value, column.format, locale)} className="or-cell">
                {formula && !blank && (
                  <button type="button" className="or-fx" aria-label={"Show formula " + addr}>
                    ƒ
                  </button>
                )}
                {!blank && (
                  <Cell
                    value={value}
                    column={source.head ? undefined : column}
                    locale={locale}
                    files={files}
                    host={host}
                  />
                )}
              </div>
            </Tag>
          );
        })}
      </tr>
    );
  }
  const selected =
    picked && tab.columns[picked.col] ? field(list[picked.row]?.cells, tab.columns[picked.col].id) : undefined;
  // Whatever it shows, it's in the element that's measured: rows may come later.
  if (!list.length && !charts.length)
    return (
      <div ref={ref}>
        <p>No rows.</p>
      </div>
    );
  return (
    <div ref={ref}>
      {picked && labels[picked.col] && (
        <output className="or-formula">
          <b>
            {labels[picked.col].label}
            {picked.row + 1}
          </b>{" "}
          {cellSource(selected)}
        </output>
      )}
      <div className="or-sheet-scroll" tabIndex={0}>
        <div
          style={{
            position: "relative",
            width: Math.max(edge, ...drawn.map(({ box }) => box.x + box.w + 6)),
            minHeight: Math.max(0, ...drawn.map(({ box }) => box.y + box.h + 6)),
          }}
        >
          <table style={{ width: edge }} aria-label={tab.name}>
            <colgroup>
              <col style={{ width: 48 }} />
              {labels.map(({ label, width }) => (
                <col key={label} style={{ width }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th style={pinned(-1, -1)} data-last={last(lastRow, -1)} />
                {labels.map(({ label }, i) => (
                  <th scope="col" key={label} style={pinned(i, -1)} data-last={last(lastRow, i)}>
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
          {drawn.map(({ item, box }) => (
            <ChartOfCells key={item.id} item={item} tab={tab} book={book} box={box} />
          ))}
        </div>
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
      {after.map(({ item }) => (
        <ChartOfCells key={item.id} item={item} tab={tab} book={book} />
      ))}
    </div>
  );
}

function bookOf({ tabs, locale: said }: Workbook, rows: Rows): Book {
  let locale = "en-US";
  try {
    locale = Intl.getCanonicalLocales(said?.replaceAll("_", "-"))[0] ?? locale;
  } catch {
    /* Use default locale. */
  }
  // Each tab's rows are sorted once, for the grid and for every chart that reads them.
  const lists = new Map<string, Row[]>();
  const rowsOf = ({ id }: Tab) => {
    const list = lists.get(id) ?? tabRows(rows, id);
    lists.set(id, list);
    return list;
  };
  return { tabs, rowsOf, locale, unmark };
}

export function Sheet({ model, files, host }: { model: Workbook; files: Files; host?: Host }) {
  const rows = useRows(files, host);
  const [active, set] = useState(model.tabs[0].id);
  const workbook = useMemo(() => {
    if (!rows || !Object.hasOwn(rows, "sheet/shape")) return model;
    try {
      return readShape(rows["sheet/shape"]);
    } catch {
      return null;
    }
  }, [model, rows]);
  const book = useMemo(() => (workbook && rows ? bookOf(workbook, rows) : null), [workbook, rows]);
  if (!rows) return <p role="alert">Cannot open rows.json.</p>;
  if (!workbook || !book) return <p role="alert">Invalid sheet layout.</p>;
  const tab = workbook.tabs.find((t) => t.id === active) ?? workbook.tabs[0];
  return (
    <Designed files={files} host={host}>
      <section className="or-reader or-sheet">
        <Picker items={workbook.tabs} current={tab.id} select={set} label="Sheets" />
        <Cells key={tab.id} tab={tab} book={book} today={todayIn(workbook.timeZone)} files={files} host={host} />
      </section>
    </Designed>
  );
}

export const sheet = defineReader({ marker: "sheet.json", read: readSheet, View: Sheet });

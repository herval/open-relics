// A table to type in, as its reader has it: names over its columns, words in its cells, and one row more than there are, for
// what comes next. Arrows and Enter go from one cell to another, and rows from a spreadsheet go in where they're pasted.

import { useRef, useState, type ReactNode } from "react";
import { beside, Icon, Menu, stay, type Choice } from "../view/ui.js";
import { caretAt, Words, type Key, type WordsProps } from "../view/words.js";
import { atEnd, atStart, useNext, useTyped, type Keys } from "./fields.js";
import { gridIn } from "./values.js";

export type Items = (Choice | null)[];
export interface CellsProps {
  label: string;
  names: readonly string[];
  rows: readonly (readonly string[])[];
  /** What its rows and its columns go by. */
  lines: Pick<Keys, "all" | "next" | "took">;
  cols: Pick<Keys, "all">;
  /** What a name or a cell shows while there's nothing in it. */
  hint: (r: number, c: number) => string;
  /** undefined: its names are what they are. */
  rename?: (c: number, typed: string) => void;
  /** `r` may be one past the last. */
  type: (r: number, c: number, typed: string) => void;
  /** How a cell, or a name (`r` is -1), shows what's typed in it: undefined when it can't be that. */
  reads?: (r: number, c: number, typed: string) => string | undefined;
  /** What's typed in this column goes in once it's left: its row may be somewhere else then. */
  later?: (c: number) => boolean;
  /** `r` is -1 for what's pasted in a name. */
  fill: (r: number, c: number, grid: string[][]) => void;
  /** undefined for a column that nothing can be done with. */
  columnMenu?: (c: number) => Items | undefined;
  rowMenu: (r: number) => Items;
  drop: (r: number) => void;
  move?: (r: number, by: 1 | -1) => void;
  addColumn?: () => void;
  /** Beside a cell's words. */
  look?: (r: number, c: number) => ReactNode;
  /** The one that has the keyboard, or had it last. */
  here?: (r: number, c: number) => void;
  numeric?: (c: number) => boolean;
  /** The column that its reader has its rows by. */
  sorted?: { col: number; down: boolean };
  /** It can't have more rows. */
  full?: boolean;
}
interface CellProps extends Omit<WordsProps, "set" | "bad"> {
  reads: (typed: string) => string | undefined;
  type: (typed: string) => void;
  later?: boolean;
}
function Cell({ value, reads, type, later, ...rest }: CellProps) {
  const typed = useTyped(value, reads, type, later);
  return <Words {...rest} value={typed.value} set={typed.type} bad={typed.bad} leave={typed.leave} />;
}
export function Cells(props: CellsProps) {
  const { label, names, rows, lines, cols, hint, rename, type, reads, later, fill, columnMenu, rowMenu, drop, move, addColumn, look, here, numeric, sorted, full } = props;
  const box = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ of: "row" | "column"; key: string; by: HTMLElement } | null>(null);
  const next = useNext();
  const at = (r: number, c: number) => box.current?.querySelector<HTMLTextAreaElement>(`[name="${r < 0 ? "name" : `cell-${r}`}-${c}"]`);
  const go = (r: number, c: number, to: "start" | "end" | "all" = "end"): boolean => {
    const field = at(r, c);
    if (field) caretAt(field, to);
    return !!field;
  };
  const keys = (r: number, c: number) => (e: Key) => {
    const field = e.currentTarget;
    const { key } = e;
    if (e.metaKey || e.ctrlKey) return false;
    if (e.altKey && move && (key === "ArrowUp" || key === "ArrowDown")) {
      const by = key === "ArrowUp" ? -1 : 1;
      if (r < 0 || r >= rows.length || !rows[r + by]) return true;
      next(() => void go(r + by, c));
      move(r, by);
      return true;
    }
    if (e.altKey) return false;
    if (key === "Enter") return e.shiftKey ? go(r - 1, c, "all") || true : go(r + 1, c, "all") || true;
    // In one that's on several lines the caret goes through those first.
    const tall = field.scrollHeight > 1.8 * Number.parseFloat(getComputedStyle(field).lineHeight);
    if (key === "ArrowDown" && (!tall || atEnd(field))) return go(r + 1, c);
    if (key === "ArrowUp" && (!tall || atStart(field))) return go(r - 1, c);
    if (key === "ArrowLeft" && atStart(field)) return go(r, c - 1);
    if (key === "ArrowRight" && atEnd(field)) return go(r, c + 1, "start");
    // A row with nothing in it goes.
    if (key === "Backspace" && r >= 0 && r < rows.length && !field.value && rows[r].every((says) => !says)) {
      next(() => void (go(r - 1, c) || go(r, c)));
      drop(r);
      return true;
    }
    return false;
  };
  const paste = (r: number, c: number) => (e: React.ClipboardEvent) => {
    const grid = gridIn(e.clipboardData.getData("text/plain"));
    if (!grid || (grid.length === 1 && grid[0].length === 1)) return false;
    next(() => void go(Math.max(0, r) + grid.length - 1, c));
    fill(r, c, grid);
    return true;
  };
  const open = (of: "row" | "column", key: string) => ({
    "aria-haspopup": "menu" as const,
    onClick: (e: React.MouseEvent<HTMLElement>) => setMenu(menu?.by === e.currentTarget ? null : { of, key, by: e.currentTarget }),
  });
  // What it's about may be somewhere else since it was opened, or gone.
  const about = menu ? (menu.of === "row" ? lines : cols).all.indexOf(menu.key) : -1;
  const items = menu && about >= 0 ? (menu.of === "row" ? rowMenu(about) : columnMenu?.(about)) : undefined;
  return (
    <div className="or-scroll or-cells" ref={box} onMouseDown={(e) => (e.target as Element).closest("button") && stay(e)}>
      <table aria-label={label}>
        <thead>
          <tr>
            {names.map((name, c) => (
              <th key={cols.all[c]} scope="col" data-numeric={numeric?.(c) || undefined} aria-sort={sorted?.col === c ? (sorted.down ? "descending" : "ascending") : undefined}>
                {rename ? (
                  <Cell
                    name={`name-${c}`}
                    label={`Name of column ${c + 1}`}
                    value={name}
                    hint={hint(-1, c)}
                    reads={(typed) => (reads ? reads(-1, c, typed) : typed)}
                    type={(typed) => rename(c, typed)}
                    keys={keys(-1, c)}
                    paste={paste(-1, c)}
                  />
                ) : (
                  name
                )}
                {columnMenu?.(c) && (
                  <button type="button" className="or-cell-more" aria-label={`${name || `Column ${c + 1}`}: more`} {...open("column", cols.all[c])}>
                    <Icon name={sorted?.col !== c ? "down" : sorted.down ? "under" : "up"} size={13} />
                  </button>
                )}
              </th>
            ))}
            <th className="or-cell-end">
              {addColumn && (
                <button
                  type="button"
                  title="Add a column"
                  aria-label="Add a column"
                  onClick={() => {
                    next(() => void go(-1, names.length, "all"));
                    addColumn();
                  }}
                >
                  <Icon name="plus" size={15} />
                </button>
              )}
            </th>
          </tr>
        </thead>
        <tbody>
          {[...rows, ...(full ? [] : [null])].map((row, r) => (
            <tr key={row ? lines.all[r] : lines.next} data-next={row ? undefined : ""}>
              {names.map((name, c) => (
                <td key={cols.all[c]} data-numeric={numeric?.(c) || undefined}>
                  {look?.(r, c)}
                  <Cell
                    name={`cell-${r}-${c}`}
                    label={`${name || hint(-1, c)}, row ${r + 1}`}
                    value={row?.[c] ?? ""}
                    hint={hint(r, c)}
                    reads={(typed) => (reads ? reads(r, c, typed) : typed)}
                    later={later?.(c)}
                    type={(typed) => {
                      if (!row) lines.took();
                      type(r, c, typed);
                    }}
                    keys={keys(r, c)}
                    paste={paste(r, c)}
                    enter={() => here?.(r, c)}
                  />
                </td>
              ))}
              <td className="or-cell-end">
                {row && (
                  <button type="button" title="More" aria-label={`Row ${r + 1}: more`} {...open("row", lines.all[r])}>
                    <Icon name="more" size={15} />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {menu && items && <Menu key={menu.key} at={beside(menu.by)} by={menu.by} label={menu.of === "row" ? "Row" : names[about] || "Column"} items={items} close={() => setMenu(null)} />}
    </div>
  );
}

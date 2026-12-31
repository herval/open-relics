// What a table has around it while it's edited: a handle for the row and the column that the pointer is in, a way to add one
// at its end, and the edges of its columns, to drag.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { hues } from "../../colors.js";
import { beside, Icon, Menu, stay, type Choice } from "../view/ui.js";
import type { Table } from "./blocks.js";
import { blockEl } from "./caret.js";
import * as edits from "./edits.js";
import { COLORS, Dot, titled, useSelected } from "./menus.js";
import type { Editing } from "./state.js";
import {
  addColumn,
  addRow,
  alignsOf,
  cellIn,
  cellsWithin,
  dropColumn,
  dropRow,
  looksOf,
  merge,
  moveColumn,
  moveRow,
  sizeOf,
  unmerge,
  withAlign,
  withFill,
  withWidth,
  type Align,
  type Cell,
} from "./table.js";

const tableAt = (ed: Editing, id: number): Table | undefined => {
  const block = ed.block(id);
  return block?.kind === "table" ? block : undefined;
};
/** The cells that are selected in a table: from one to another. */
export function cellsIn(ed: Editing, id: number): [Cell, Cell] | undefined {
  const { sel } = ed;
  if (sel?.anchor.id !== id || sel.focus.id !== id || !sel.anchor.cell || !sel.focus.cell) return undefined;
  return [sel.anchor.cell, sel.focus.cell];
}
/** What's done to a table from a menu about some of its cells: where they are by then, if somebody else changed it since. */
function about(ed: Editing, id: number, ...cells: readonly Cell[]) {
  const was = tableAt(ed, id)!;
  return (make: (table: Table, cells: readonly Cell[]) => readonly [now: Table | undefined, caret?: Cell]) => () => {
    const table = tableAt(ed, id);
    if (!table) return;
    const there = table === was ? cells : cells.map((cell) => cellIn(was, table, cell)).filter((cell) => cell !== undefined);
    if (!there.length) return;
    const [now, caret] = make(table, there);
    if (!now) return ed.do(edits.remove(ed.doc, [id]));
    const doc = edits.withBlock(ed.doc, now);
    if (!caret) return ed.do(doc);
    const { rows, columns } = sizeOf(now);
    const cell: Cell = [Math.max(0, Math.min(caret[0], rows - 1)), Math.max(0, Math.min(caret[1], columns - 1))];
    ed.do({ doc, from: { id, cell, at: 0 } });
  };
}
const SIDES: readonly [Align, string][] = [
  ["left", "Left"],
  ["center", "Center"],
  ["right", "Right"],
];
function columnMenu(ed: Editing, id: number, column: number, row = 0): (Choice | null)[] {
  const table = tableAt(ed, id)!;
  const { columns } = sizeOf(table);
  const side = alignsOf(table)[column] ?? "left";
  const its = about(ed, id, [row, column]);
  const move = (by: number) => its((table, [[r, c]]) => [moveColumn(table, c, c + by), [r, c + by]]);
  return [
    {
      label: "Side",
      icon: <Icon name={side} />,
      more: () =>
        SIDES.map(([to, label]) => ({
          label,
          on: side === to,
          run: its((table, [at]) => [withAlign(table, at[1], to === "left" ? undefined : to), at]),
        })),
    },
    { label: "Add a column before", icon: <Icon name="before" />, run: its((table, [at]) => [addColumn(table, at[1]), at]) },
    { label: "Add a column after", icon: <Icon name="after" />, run: its((table, [[r, c]]) => [addColumn(table, c + 1), [r, c + 1]]) },
    ...(column > 0 ? [{ label: "Move left", icon: <Icon name="before" />, run: move(-1) }] : []),
    ...(column < columns - 1 ? [{ label: "Move right", icon: <Icon name="after" />, run: move(1) }] : []),
    { label: "Delete the column", icon: <Icon name="trash" />, bad: true, run: its((table, [at]) => [dropColumn(table, at[1]), at]) },
  ];
}
function rowMenu(ed: Editing, id: number, row: number, column = 0): (Choice | null)[] {
  const { rows } = sizeOf(tableAt(ed, id)!);
  const its = about(ed, id, [row, column]);
  const move = (by: number) => its((table, [[r, c]]) => [moveRow(table, r, r + by), [r + by, c]]);
  return [
    { label: "Add a row above", icon: <Icon name="up" />, run: its((table, [at]) => [addRow(table, at[0]), at]) },
    { label: "Add a row below", icon: <Icon name="under" />, run: its((table, [[r, c]]) => [addRow(table, r + 1), [r + 1, c]]) },
    ...(row > 0 ? [{ label: "Move up", icon: <Icon name="up" />, run: move(-1) }] : []),
    ...(row < rows - 1 ? [{ label: "Move down", icon: <Icon name="under" />, run: move(1) }] : []),
    { label: "Delete the row", icon: <Icon name="trash" />, bad: true, run: its((table, [at]) => [dropRow(table, at[0]), at]) },
  ];
}
/** What a table's block can be done with, for the cells that are selected or the one with the caret. */
export function tableMenu(ed: Editing, id: number): (Choice | null)[] {
  const table = tableAt(ed, id)!;
  const [a, b] = cellsIn(ed, id) ?? [[0, 0], [0, 0]];
  const some = cellsWithin(table, a, b);
  const { fills, spans } = looksOf(table);
  const fill = fills.get(`${a[0]},${a[1]}`);
  const one = some.length === 1;
  const color = (hue?: string) => about(ed, id, ...some)((table, cells) => [withFill(table, cells, hue)]);
  const merged = about(ed, id, a, b)((table, [from, to]) => {
    if (!to) return [table];
    return [merge(table, from, to, ed.names), [Math.min(from[0], to[0]), Math.min(from[1], to[1])]];
  });
  return [
    {
      label: one ? "Color of the cell" : "Color of the cells",
      icon: <Dot of={fill && (hues[fill] ?? fill)} />,
      more: () => [
        { label: "None", says: fill ? "" : "✓", run: color() },
        ...COLORS.map((name) => ({ label: titled(name), icon: <Dot of={hues[name]} />, says: fill === name ? "✓" : "", run: color(name) })),
      ],
    },
    ...(!one ? [{ label: "Merge the cells", icon: <Icon name="merge" />, run: merged }] : []),
    ...(one && spans.has(`${a[0]},${a[1]}`)
      ? [{ label: "Split the cell", icon: <Icon name="merge" />, run: about(ed, id, a)((table, [at]) => [unmerge(table, at), at]) }]
      : []),
    { label: "Row", icon: <Icon name="more" />, more: () => rowMenu(ed, id, a[0], a[1]) },
    { label: "Column", icon: <Icon name="more" />, more: () => columnMenu(ed, id, a[1], a[0]) },
    null,
  ];
}

interface Spots {
  id: number;
  cell: Cell;
}
export function TableTools({ ed, page }: { ed: Editing; page: React.RefObject<HTMLDivElement | null> }) {
  const sel = useSelected(ed);
  const [over, setOver] = useState<Spots | null>(null);
  const [menu, setMenu] = useState<{ of: "row" | "column"; at: Spots; by: Element; table: Table } | null>(null);
  const [, measured] = useState(0);
  const dragging = useRef(false);
  const caret: Spots | null = sel?.focus.cell ? { id: sel.focus.id, cell: sel.focus.cell } : null;
  const at = menu?.at ?? over ?? caret;
  const table = at && tableAt(ed, at.id);
  // Somebody else changed the table that a menu is open for.
  if (menu && table !== menu.table) {
    const cell = table && cellIn(menu.table, table, menu.at.cell);
    setMenu(table && cell ? { ...menu, table, at: { id: menu.at.id, cell } } : null);
  }
  useEffect(() => {
    const el = page.current;
    if (!el) return;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.buttons || dragging.current) return;
      const target = e.target as Element;
      if (target.closest(".or-tabletools")) return;
      const cell = target.closest<HTMLElement>("[data-w]");
      const block = cell?.closest<HTMLElement>("[data-b]");
      if (cell?.dataset.w && block) {
        const [r, c] = cell.dataset.w.split(",").map(Number);
        setOver((was) => (was?.id === Number(block.dataset.b) && was.cell[0] === r && was.cell[1] === c ? was : { id: Number(block.dataset.b), cell: [r, c] }));
      } else if (!target.closest(".or-roll")) setOver(null);
    };
    const leave = () => setOver(null);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [page]);
  // The cells between the two that a selection is from and to.
  useLayoutEffect(() => {
    const { root } = ed;
    for (const el of root?.querySelectorAll("[data-in]") ?? []) el.removeAttribute("data-in");
    const range = caret && cellsIn(ed, caret.id);
    const one = range && range[0].join() === range[1].join();
    const own = caret && tableAt(ed, caret.id);
    if (!root || !range || one || !own) return;
    const el = blockEl(root, caret.id);
    for (const cell of cellsWithin(own, ...range)) el?.querySelector(`[data-w="${cell.join(",")}"]`)?.setAttribute("data-in", "");
  });
  const el = at && ed.root && blockEl(ed.root, at.id)?.querySelector(".or-roll");
  // It may be scrolled, its cells made larger, or what's above it.
  useEffect(() => {
    if (!el) return;
    const again = () => measured((n) => n + 1);
    const seen = new ResizeObserver(again);
    seen.observe(el);
    if (ed.root) seen.observe(ed.root);
    el.addEventListener("scroll", again, { passive: true });
    return () => {
      seen.disconnect();
      el.removeEventListener("scroll", again);
    };
  }, [ed, el]);
  if (!at || !table || !el || !page.current) return null;
  const cell = el.querySelector<HTMLElement>(`[data-w="${at.cell.join(",")}"]`);
  if (!cell) return null;
  const { rows, columns } = sizeOf(table);
  const base = page.current.getBoundingClientRect();
  const [t, c] = [el.getBoundingClientRect(), cell.getBoundingClientRect()];
  const right = Math.min(t.right, Math.max(...[...el.querySelectorAll("thead th")].map((one) => one.getBoundingClientRect().right)));
  const shown = c.right > t.left && c.left < t.right;
  const open = (of: "row" | "column") => (e: React.MouseEvent<HTMLButtonElement>) => setMenu(menu?.of === of ? null : { of, at, by: e.currentTarget, table });
  const heads = [...el.querySelectorAll<HTMLElement>("thead th")];
  // By the edge of a column. All of them keep the widths that they have, so that only this one is other.
  function drag(e: React.PointerEvent<HTMLElement>, column: number) {
    e.preventDefault();
    const [handle, head] = [e.currentTarget, heads.find((one) => Number(one.dataset.w!.split(",")[1]) === column)!];
    const [x, was] = [e.clientX, head.offsetWidth];
    const now = Array.from({ length: columns }, (_, i) => heads.find((one) => Number(one.dataset.w!.split(",")[1]) === i)?.offsetWidth ?? 0);
    const done = about(ed, at!.id, [0, column]);
    let width = was;
    dragging.current = true;
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove = (m) => {
      width = Math.round(Math.max(40, Math.min(900, was + m.clientX - x)));
      head.style.width = head.style.minWidth = `${width}px`;
      measured((n) => n + 1);
    };
    handle.onpointerup = handle.onpointercancel = () => {
      handle.onpointermove = handle.onpointerup = handle.onpointercancel = null;
      dragging.current = false;
      head.style.minWidth = "";
      if (width !== was) done((table, [cell]) => [withWidth(table, cell[1], width, now)])();
    };
  }
  return (
    <div className="or-tabletools" onMouseDown={stay}>
      {shown && (
        <button
          type="button"
          className="or-of-column"
          aria-label="Column"
          aria-haspopup="menu"
          style={{ left: Math.max(c.left, t.left) - base.left, top: t.top - base.top - 13, width: Math.min(c.right, t.right) - Math.max(c.left, t.left) }}
          onClick={open("column")}
        >
          <Icon name="more" size={14} />
        </button>
      )}
      <button
        type="button"
        className="or-of-row"
        aria-label="Row"
        aria-haspopup="menu"
        style={{ left: t.left - base.left - 13, top: c.top - base.top, height: c.height }}
        onClick={open("row")}
      >
        <Icon name="more" size={14} />
      </button>
      <button type="button" className="or-more-columns" title="Add a column" aria-label="Add a column" style={{ left: right - base.left + 3, top: t.top - base.top, height: t.height }} onClick={about(ed, at.id, at.cell)((table, [[r]]) => [addColumn(table, columns), [r, columns]])}>
        <Icon name="plus" size={14} />
      </button>
      <button type="button" className="or-more-rows" title="Add a row" aria-label="Add a row" style={{ left: t.left - base.left, top: t.bottom - base.top + 3, width: right - t.left }} onClick={about(ed, at.id, at.cell)((table, [[, c]]) => [addRow(table, rows), [rows, c]])}>
        <Icon name="plus" size={14} />
      </button>
      {heads.map((head) => {
        const r = head.getBoundingClientRect();
        const column = Number(head.dataset.w!.split(",")[1]) + ((head as HTMLTableCellElement).colSpan || 1) - 1;
        if (r.right < t.left || r.right > t.right + 4) return null;
        return <i key={column} className="or-edge" style={{ left: r.right - base.left - 4, top: t.top - base.top, height: t.height }} onPointerDown={(e) => drag(e, column)} />;
      })}
      {menu && (
        <Menu
          at={beside(menu.by)}
          by={menu.by}
          label={menu.of === "row" ? "Row" : "Column"}
          items={menu.of === "row" ? rowMenu(ed, menu.at.id, menu.at.cell[0], menu.at.cell[1]) : columnMenu(ed, menu.at.id, menu.at.cell[1], menu.at.cell[0])}
          close={() => {
            setMenu(null);
            ed.focus();
          }}
        />
      )}
    </div>
  );
}

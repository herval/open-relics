import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BOARD_JSON,
  boardFrom,
  elementFrom,
  fillOf,
  inkOf,
  pageOf,
  pagesOf,
  stacked,
  type Board,
  type El,
} from "./board.js";
import { arrowsOf } from "./board-arrows.js";
import { Around, Arrow, Element, PenLine } from "./board-drawing.js";
import { boxOf, readBoard } from "./board-model.js";
import type { Path, Rect } from "./board-route.js";
import { strokeBox } from "./board-shape.js";
import { field } from "./data.js";
import { Designed } from "./designed.js";
import { text, useRows } from "./files.js";
import { defineReader, type Files, type Host } from "./registry.js";
import { Picker, Viewport } from "./viewport.js";

export { readBoard };

// The pages by name, each a step further in than the one it's under.
function pagesNamed(board: Board) {
  const deep = new Map([["", -1]]);
  return pagesOf(board).map(({ id, name, under }) => {
    deep.set(id, (deep.get(under) ?? -1) + 1);
    return { id, name: "› ".repeat(deep.get(id)!) + name };
  });
}
// An element that says no color of its own has none here, so that it's drawn in the design system's where the board
// follows one. The board's plain ink is no color of an element's own.
function own(el: El, data: unknown): El {
  if (el.type === "image" || el.type === "other" || el.type === "note") return el;
  const color = field(data, "color");
  const said = ["shape", "container", "table"].includes(el.type) ? fillOf(color) : inkOf(color).replace(/^ink$/, "");
  return said ? el : { ...el, color: "" };
}
// A page's elements back to front.
const elementsOn = (board: Board, page: string): El[] =>
  stacked(board).flatMap((id) => {
    const data = board.elements.get(id);
    const el = pageOf(board, id, data) === page && elementFrom(id, data);
    return el ? own(el, data) : [];
  });

type Sizes = ReadonlyMap<string, { w: number; h: number }>;
type Arrows = ReadonlyMap<string, { path: Path; key: string }>;
const isSaid = (el: El) => el.type === "text" || el.type === "table";
// Each where it goes, its arrows with the way they go. `sizes`: of those that are as large as what they say, as they're
// drawn. `last`: the arrows as they were, which most of them still are.
function laid(all: readonly El[], sizes: Sizes, last: { arrows: Arrows }) {
  const none: Rect = { x: 0, y: 0, w: 0, h: 0 };
  const items = all.map((el) => ({ el, box: el.type === "arrow" ? none : { ...boxOf(el), ...sizes.get(el.id) } }));
  const arrows = (last.arrows = arrowsOf(items, last.arrows));
  return items.flatMap(({ el, box }) => {
    const path = arrows.get(el.id)?.path;
    if (el.type === "arrow") return path ? { el, path, box: strokeBox([...path.points, path.label], el.weight) } : [];
    // A section's name is over its box.
    return { el, box: el.type === "container" ? { ...box, y: box.y - 26, h: box.h + 26 } : box };
  });
}
// How large free words and tables are is only known once they're drawn, before anybody sees it, and again as a font comes.
function useSizes(all: readonly El[]) {
  const ref = useRef<HTMLElement>(null);
  const [sizes, set] = useState<Sizes>(new Map());
  useLayoutEffect(() => {
    const ids = all.filter(isSaid).map((el) => el.id);
    const nodes = [
      ...(ref.current?.querySelectorAll<HTMLElement>('[data-element="text"],[data-element="table"]') ?? []),
    ];
    if (!ids.length || nodes.length !== ids.length) return;
    const look = () => {
      // One that's out of sight has none.
      const now = nodes.flatMap((node, i) =>
        node.offsetWidth ? [[ids[i], { w: node.offsetWidth, h: node.offsetHeight }] as const] : [],
      );
      const same = (was: Sizes) =>
        was.size === now.length && now.every(([id, { w, h }]) => was.get(id)?.w === w && was.get(id)?.h === h);
      set((was) => (same(was) ? was : new Map(now)));
    };
    look();
    const observer = new ResizeObserver(look);
    for (const node of nodes) observer.observe(node);
    return () => observer.disconnect();
  }, [all]);
  return { ref, sizes };
}

export function Whiteboard({ model, files, host }: { model: Record<string, unknown>; files: Files; host?: Host }) {
  const rows = useRows(files, host);
  const [id, set] = useState("");
  const board = useMemo(
    () => rows && boardFrom(new Map([...Object.entries(rows), [BOARD_JSON, model]])),
    [rows, model],
  );
  const pages = useMemo(() => (board ? pagesNamed(board) : []), [board]);
  const current = pages.some((p) => p.id === id) ? id : (pages[0]?.id ?? "");
  const all = useMemo(() => (board ? elementsOn(board, current) : []), [board, current]);
  const { ref, sizes } = useSizes(all);
  const [last] = useState<{ arrows: Arrows }>({ arrows: new Map() });
  const items = useMemo(() => laid(all, sizes, last), [all, sizes, last]);
  const around = useMemo(() => ({ files, host }), [files, host]);
  if (!board) return <p role="alert">Cannot open rows.json.</p>;
  return (
    <Designed files={files} host={host} still>
      <section className="or-reader or-board" ref={ref}>
        <Picker items={pages} current={current} select={set} label="Board pages" />
        {!items.length ? (
          <p>No elements.</p>
        ) : (
          <Viewport label={text(model.title, "Whiteboard")} key={current} boxes={items.map(({ box }) => box)}>
            <Around value={around}>
              {items.map(({ el, path }) => {
                if (el.type === "arrow") return path && <Arrow key={el.id} el={el} path={path} />;
                if (el.type === "stroke") return <PenLine key={el.id} el={el} />;
                return <Element key={el.id} el={el} />;
              })}
            </Around>
          </Viewport>
        )}
      </section>
    </Designed>
  );
}

export const whiteboard = defineReader({ marker: "board.json", read: readBoard, View: Whiteboard });

import { useMemo, useState } from "react";
import { BOARD_JSON, boardFrom, elementFrom, pageOf, pagesOf, stacked, type Board } from "./board.js";
import { arrowsOf } from "./board-arrows.js";
import { Arrow, Element, PenLine } from "./board-drawing.js";
import { boxOf, readBoard } from "./board-model.js";
import type { Rect } from "./board-route.js";
import { strokeBox } from "./board-shape.js";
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
// A page's elements back to front, its arrows with the way they go.
function drawnOn(board: Board, page: string) {
  const none: Rect = { x: 0, y: 0, w: 0, h: 0 };
  const items = stacked(board).flatMap((id) => {
    const el = pageOf(board, id) === page ? elementFrom(id, board.elements.get(id)) : null;
    return el ? { el, box: el.type === "arrow" ? none : boxOf(el) } : [];
  });
  const arrows = arrowsOf(items);
  return items.flatMap(({ el, box }) => {
    const path = arrows.get(el.id)?.path;
    if (el.type === "arrow") return path ? { el, path, box: strokeBox([...path.points, path.label], el.weight) } : [];
    // A section's name is over its box.
    return { el, box: el.type === "container" ? { ...box, y: box.y - 26, h: box.h + 26 } : box };
  });
}

export function Whiteboard({ model, files, host }: { model: Record<string, unknown>; files: Files; host?: Host }) {
  const rows = useRows(files, host);
  const [id, set] = useState("p1");
  const board = useMemo(
    () => rows && boardFrom(new Map([...Object.entries(rows), [BOARD_JSON, model]])),
    [rows, model],
  );
  const pages = useMemo(() => (board ? pagesNamed(board) : []), [board]);
  const current = pages.some((p) => p.id === id) ? id : (pages[0]?.id ?? "p1");
  const items = useMemo(() => (board ? drawnOn(board, current) : []), [board, current]);
  if (!board) return <p role="alert">Cannot open rows.json.</p>;
  return (
    <section className="or-reader or-board">
      <Picker items={pages} current={current} select={set} label="Board pages" />
      {!items.length ? (
        <p>No elements.</p>
      ) : (
        <Viewport label={text(model.title, "Whiteboard")} key={current} boxes={items.map(({ box }) => box)}>
          {items.map(({ el, path }) => {
            if (el.type === "arrow") return path && <Arrow key={el.id} el={el} path={path} />;
            if (el.type === "stroke") return <PenLine key={el.id} el={el} />;
            return <Element key={el.id} el={el} files={files} host={host} />;
          })}
        </Viewport>
      )}
    </section>
  );
}

export const whiteboard = defineReader({ marker: "board.json", read: readBoard, View: Whiteboard });

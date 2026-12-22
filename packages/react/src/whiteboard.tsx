import { Fragment, useState, type CSSProperties } from "react";
import { field, record } from "./data.js";
import { asset, color, Link, number, text, useRows } from "./files.js";
import { Markdown } from "./markdown.js";
import { defineReader, type Host, type Files } from "./registry.js";
import { Picker, place, Viewport } from "./viewport.js";
import {
  boardItems,
  boardPages,
  colWidth,
  connector,
  elementBox,
  font,
  ordered,
  readBoard,
  type Item,
} from "./board-model.js";
import { Arrow, Shape, Stroke } from "./board-drawing.js";

export { readBoard };
const alignment = (value: unknown): CSSProperties["textAlign"] =>
  value === "left" || value === "right" || value === "center" ? value : undefined;

function BoardTable({ item }: { item: Item }) {
  const cols = ordered(item.cols);
  return (
    <table>
      <colgroup>
        {cols.map(([id, c]) => (
          <col key={id} style={{ width: colWidth(c) }} />
        ))}
      </colgroup>
      <tbody>
        {ordered(item.rows).map(([rowId, row], i) => {
          const Cell = i === 0 && item.head !== false ? "th" : "td";
          return (
            <tr key={rowId}>
              {cols.map(([id]) => {
                const value = field(row, id);
                const fill = field(field(item.fills, rowId), id);
                return (
                  <Cell
                    key={id}
                    style={{
                      background: color(fill, Cell === "th" ? color(item.color, "#e5edea") : "#fff"),
                      textAlign: alignment(field(item.aligns, id)),
                    }}
                  >
                    {typeof value === "number" ? value : text(value)}
                  </Cell>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function BoardElement({ item, files, host }: { item: Item; files: Files; host?: Host }) {
  const { type } = item;
  if (type === "stroke") return <Stroke item={item} />;
  const box = elementBox(item);
  const style: CSSProperties = {
    ...place(box),
    fontSize: font(item),
    color: color(type === "text" ? item.color : item.ink, "#233037", true),
    textAlign: alignment(item.textAlign),
    transform: "rotate(" + (number(item.turn) + number(item.tilt)) + "deg)",
  };
  const words = <Markdown files={files} host={host} source={text(item.text, text(item.placeholder))} />;
  function body() {
    switch (type) {
      case "table":
        return <BoardTable item={item} />;
      case "shape":
        return (
          <>
            <Shape item={item} />
            <div>{words}</div>
          </>
        );
      case "note":
        style.backgroundColor = color(item.color, "#fff1ab");
        return (
          <>
            {words}
            {text(item.author) && <small>{text(item.author)}</small>}
          </>
        );
      case "text":
        return words;
      case "container":
        style.backgroundColor = color(item.color, "#fff");
        return <strong>{text(item.text)}</strong>;
      case "image": {
        const src = asset(text(item.src), files, host);
        if (!src) return text(item.alt, "Image unavailable.");
        const crop = record(item.crop) ? item.crop : {};
        const image = (
          <img
            src={src}
            alt={text(item.alt)}
            draggable={false}
            style={{
              transform: "scale(" + number(crop.zoom, 1) + ")",
              transformOrigin: number(crop.x, 0.5) * 100 + "% " + number(crop.y, 0.5) * 100 + "%",
            }}
          />
        );
        return item.href ? (
          <Link href={text(item.href)} files={files} host={host}>
            {image}
          </Link>
        ) : (
          image
        );
      }
      default:
        return <div className="or-unknown">{text(type)}</div>;
    }
  }
  const content = body();
  return (
    <div className="or-element" data-element={text(type)} style={style}>
      {content}
    </div>
  );
}

export function Whiteboard({ model, files, host }: { model: Item; files: Files; host?: Host }) {
  const rows = useRows(files, host);
  const [id, set] = useState("p1");
  if (!rows) return <p role="alert">Cannot open rows.json.</p>;
  const pages = boardPages(rows);
  const current = pages.some((p) => p.id === id) ? id : "p1";
  const items = boardItems(model, rows, current);
  const boxes = new Map(items.filter(([, row]) => row.type !== "arrow").map(([key, row]) => [key, elementBox(row)]));
  const lines = new Map(
    items.filter(([, row]) => row.type === "arrow").map(([key, row]) => [key, connector(row, boxes)]),
  );
  const all = [...boxes.values(), ...[...lines.values()].flatMap((line) => (line ? [line.box] : []))];
  return (
    <section className="or-reader or-board">
      <Picker items={pages} current={current} select={set} label="Board pages" />
      {!items.length ? (
        <p>No elements.</p>
      ) : (
        <Viewport label={text(model.title, "Whiteboard")} key={current} boxes={all}>
          {items.map(([key, row]) => {
            const line = lines.get(key);
            return (
              <Fragment key={key}>
                {line ? (
                  <Arrow item={row} line={line} />
                ) : row.type === "arrow" ? null : (
                  <BoardElement item={row} files={files} host={host} />
                )}
              </Fragment>
            );
          })}
        </Viewport>
      )}
    </section>
  );
}

export const whiteboard = defineReader({ marker: "board.json", read: readBoard, View: Whiteboard });

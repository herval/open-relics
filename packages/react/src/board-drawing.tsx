import { createContext, Fragment, useContext, type CSSProperties, type ReactNode } from "react";
import {
  linesIn,
  PAINT,
  weightOf,
  type ArrowEl,
  type El,
  type ImageEl,
  type Run,
  type ShapeEl,
  type StrokeEl,
  type TableEl,
} from "./board.js";
import { boxOf } from "./board-model.js";
import { drawn, type Path } from "./board-route.js";
import { outline, room, strokeLine } from "./board-shape.js";
import { color, hues, inkOn, inks, readable } from "./colors.js";
import { asset, Link } from "./files.js";
import type { Files, Host } from "./registry.js";
import { place } from "./viewport.js";

// An element that says no color of its own, where the reader draws it, is in those of the design system that it follows.
const fill = (name: string, usual = hues.green) => (name ? color(name, usual) : `var(--or-own-fill, ${usual})`);
const ink = (name: string) => (name ? inkOn(name, inks.ink) : `var(--or-own-ink, ${inks.ink})`);
// What words are in on a fill, when they don't say.
const on = (name: string) => (name ? readable(color(name, hues.green), inks.ink) : ink(""));
const filled = (own: unknown) => (own ? "" : undefined);
/** What the board's words and pictures are from. Not a prop of each: a full board has 3,000 elements. */
export const Around = createContext<{ files: Files; host?: Host }>({ files: {} });

function Words({ text }: { text: string }) {
  const around = useContext(Around);
  const said = ({ text, bold, italic, code, link }: Run) => {
    let run: ReactNode = code ? <code>{text}</code> : text;
    if (italic) run = <em>{run}</em>;
    if (bold) run = <strong>{run}</strong>;
    return link ? (
      <Link href={link} {...around}>
        {run}
      </Link>
    ) : (
      run
    );
  };
  const line = (runs: Run[]) => runs.map((run, i) => <Fragment key={i}>{said(run)}</Fragment>);
  const lines = linesIn(text);
  // Items that follow each other are one list.
  const kind = (i: number) => (!lines[i]?.item ? "p" : lines[i].item === "•" ? "ul" : "ol");
  const starts = lines.flatMap((_, i) => (kind(i) !== "p" && i && kind(i - 1) === kind(i) ? [] : i));
  return starts.map((start, n) => {
    const List = kind(start);
    if (List === "p") return <p key={start}>{lines[start].runs[0].text ? line(lines[start].runs) : <br />}</p>;
    return (
      <List key={start}>
        {lines.slice(start, starts[n + 1]).map(({ item, runs }, i) => (
          <li key={i} value={List === "ol" ? parseInt(item) : undefined}>
            {line(runs)}
          </li>
        ))}
      </List>
    );
  });
}

function Shape({ el }: { el: ShapeEl }) {
  const { path, over } = outline(el.kind, el.w, el.h);
  const { top, right, bottom, left } = room(el.kind, el.w, el.h);
  return (
    <>
      <svg
        viewBox={`0 0 ${el.w} ${el.h}`}
        aria-hidden="true"
        fill={el.hollow ? "none" : fill(el.color)}
        stroke={el.stroke ? ink(el.stroke) : "var(--or-own-edge, #425258)"}
        strokeWidth={1.8}
        strokeLinejoin="round"
      >
        <path d={path} />
        {over && <path d={over} fill="none" />}
      </svg>
      <div style={{ padding: `${top}px ${right}px ${bottom}px ${left}px` }}>
        <Words text={el.text} />
      </div>
    </>
  );
}

function Table({ el }: { el: TableEl }) {
  return (
    <table>
      <colgroup>
        {el.cols.map(({ id, w }) => (
          <col key={id} style={{ width: w }} />
        ))}
      </colgroup>
      <tbody>
        {el.rows.map((row, i) => {
          const Cell = el.head && !i ? "th" : "td";
          return (
            <tr key={row.id}>
              {el.cols.map(({ id }) => {
                const own = el.fills[row.id]?.[id];
                const name = own ?? (Cell === "th" && el.color !== "white" ? el.color : "");
                const style: CSSProperties = {
                  background: Cell === "th" && !name ? "var(--or-own-head, #e5edea)" : fill(name, hues.white),
                  color: on(name),
                  textAlign: el.aligns[id] ?? el.align,
                };
                return (
                  <Cell key={id} style={style} data-filled={filled(name)}>
                    <Words text={row.cells[id]} />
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

function Picture({ el }: { el: ImageEl }) {
  const around = useContext(Around);
  const src = asset(el.src, around.files, around.host);
  if (!src) return <div className="or-unknown">{el.alt || "Image unavailable."}</div>;
  // As much of it as fills the box, brought closer about the place that the crop says.
  const at = el.crop && `${el.crop.x * 100}% ${el.crop.y * 100}%`;
  const crop: CSSProperties | undefined =
    el.crop && at ? { objectPosition: at, transform: `scale(${el.crop.zoom})`, transformOrigin: at } : undefined;
  const image = <img src={src} alt={el.alt} draggable={false} style={crop} />;
  return el.href ? (
    <Link href={el.href} {...around}>
      {image}
    </Link>
  ) : (
    image
  );
}

export function PenLine({ el }: { el: StrokeEl }) {
  return (
    <svg className="or-ink" width={1} height={1} role="img" aria-label="Pen line">
      <path
        d={strokeLine(el.points)}
        fill="none"
        stroke={ink(el.color)}
        strokeWidth={el.width}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={PAINT[el.brush]}
        style={el.brush === "highlighter" ? { mixBlendMode: "var(--or-marked, multiply)" as "multiply" } : undefined}
      />
    </svg>
  );
}

export function Arrow({ el, path }: { el: ArrowEl; path: Path }) {
  const { line, heads } = drawn(path, el.heads, el.weight);
  const [left, top] = path.label;
  return (
    <>
      <svg className="or-ink" width={1} height={1} aria-hidden="true" stroke={ink(el.color)} strokeLinejoin="round">
        <path
          d={line}
          fill="none"
          strokeWidth={el.weight}
          strokeLinecap="round"
          strokeDasharray={el.dash ? `${el.weight * 3} ${el.weight * 3}` : undefined}
        />
        {heads && <path d={heads} fill={ink(el.color)} />}
      </svg>
      {el.label && (
        <span className="or-arrow-label" style={{ left, top }}>
          {el.label}
        </span>
      )}
    </>
  );
}

export function Element({ el }: { el: Exclude<El, ArrowEl | StrokeEl> }) {
  const turn = el.turn + (el.type === "note" ? el.tilt : 0);
  const style: CSSProperties & { "--or-bold"?: number } = {
    ...place(boxOf(el)),
    transform: turn ? `rotate(${turn}deg)` : undefined,
  };
  let body: ReactNode;
  if ("align" in el) {
    const weights = { fontWeight: weightOf(el.size), "--or-bold": weightOf(el.size, true) };
    Object.assign(style, { fontSize: el.size, textAlign: el.align, ...weights });
  }
  // With nothing behind them, words are on the board.
  const under = (el.type === "shape" && !el.hollow) || el.type === "note" ? el.color : "";
  if (el.type === "shape" || el.type === "note")
    style.color = !el.ink ? on(under) : under ? color(el.ink, inks.ink, true) : ink(el.ink);
  switch (el.type) {
    case "shape":
      body = <Shape el={el} />;
      break;
    case "note":
      style.background = fill(el.color);
      body = (
        <>
          <div>
            <Words text={el.text} />
          </div>
          {el.author && <small>{el.author}</small>}
        </>
      );
      break;
    case "text":
      style.color = ink(el.color);
      // Each line as long as it is, when it doesn't say how wide it is.
      if (!el.wrap) Object.assign(style, { width: "max-content", whiteSpace: "pre" });
      style.height = undefined;
      body = <Words text={el.text || el.hint} />;
      break;
    case "container":
      // What's under it shows through.
      style.background = `color-mix(in srgb, ${fill(el.color, hues.white)} 25%, transparent)`;
      body = el.text && <strong>{el.text}</strong>;
      break;
    case "table":
      style.height = undefined;
      body = <Table el={el} />;
      break;
    case "image":
      body = <Picture el={el} />;
      break;
    default:
      body = <div className="or-unknown">{el.name}</div>;
  }
  return (
    <div className="or-element" data-element={el.type} style={style} data-filled={filled(under)}>
      {body}
    </div>
  );
}

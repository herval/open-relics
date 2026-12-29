import { color, fade, gradient, px } from "./css.js";
import {
  bounds,
  flatten,
  mapPath,
  pathPoints,
  polygon,
  rounded,
  type Box,
  type Command,
  type Geometry,
  type Item,
  type Line,
  type Paint,
  type Point,
  type Run,
  type Shape,
} from "./scene.js";
import { LINE, reach, UNDER, type Look } from "./text.js";

/** The lines and curves of an SVG path, with every other kind of step turned into those. */
function parsePath(d: string): Command[] {
  const path: Command[] = [];
  const sizes: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  let [x, y, startX, startY] = [0, 0, 0, 0];
  let bend: Point | undefined;
  let last = "";
  for (const [, letter, list] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const kind = letter.toUpperCase();
    // A path that starts any other way isn't drawn, and one that goes on after it closed starts where it did before.
    if (!path.length && kind !== "M") return [];
    if (path.at(-1)?.[0] === "Z" && kind !== "M" && kind !== "Z") path.push(["M", startX, startY]);
    const near = letter !== kind;
    // The two flags of an arc may be written without a space after them.
    const numbers =
      kind === "A"
        ? Array.from(
            list.matchAll(
              /([-+.\de]+)[\s,]+([-+.\de]+)[\s,]+([-+.\de]+)[\s,]*([01])[\s,]*([01])[\s,]*([-+]?[\d.]+(?:e[-+]?\d+)?)[\s,]*([-+]?[\d.]+(?:e[-+]?\d+)?)/gi,
            ),
            (m) => m.slice(1),
          )
            .flat()
            .map(Number)
        : (list.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    const size = sizes[kind];
    if (kind === "Z") {
      path.push(["Z"]);
      [x, y] = [startX, startY];
    }
    for (let i = 0; size && i + size <= numbers.length; i += size) {
      const n = numbers.slice(i, i + size);
      const px = near ? x : 0;
      const py = near ? y : 0;
      const at = (j: number): Point => [n[j] + px, n[j + 1] + py];
      const mirrored = (kinds: string): Point =>
        bend && kinds.includes(last) ? [2 * x - bend[0], 2 * y - bend[1]] : [x, y];
      let to: Point = [x, y];
      if (kind === "M" || kind === "L") {
        to = at(0);
        path.push([kind === "M" && !i ? "M" : "L", ...to]);
        if (kind === "M" && !i) [startX, startY] = to;
      } else if (kind === "H" || kind === "V") {
        to = kind === "H" ? [n[0] + px, y] : [x, n[0] + py];
        path.push(["L", ...to]);
      } else if (kind === "C" || kind === "S") {
        const first = kind === "C" ? at(0) : mirrored("CS");
        const second = at(size - 4);
        to = at(size - 2);
        path.push(["C", ...first, ...second, ...to]);
        bend = second;
      } else if (kind === "Q" || kind === "T") {
        const middle: Point = kind === "Q" ? at(0) : mirrored("QT");
        to = at(size - 2);
        const third = (from: Point): Point => [
          from[0] + ((middle[0] - from[0]) * 2) / 3,
          from[1] + ((middle[1] - from[1]) * 2) / 3,
        ];
        path.push(["C", ...third([x, y]), ...third(to), ...to]);
        bend = middle;
      } else if (kind === "A") {
        to = at(5);
        path.push(...arc([x, y], to, n));
      }
      [x, y] = to;
      last = kind;
    }
    if (!"CSQT".includes(kind)) bend = undefined;
    last = kind;
  }
  return path.filter((step, i) => step[0] !== "M" || (path[i + 1] ?? step)[0] !== "M");
}
function arc([x1, y1]: Point, [x2, y2]: Point, [rx, ry, tilt, large, sweep]: number[]): Command[] {
  if (!rx || !ry) return [["L", x2, y2]];
  const phi = (tilt * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2];
  const [ux, uy] = [cos * dx + sin * dy, -sin * dx + cos * dy];
  let [a, b] = [Math.abs(rx), Math.abs(ry)];
  const stretch = Math.sqrt((ux / a) ** 2 + (uy / b) ** 2);
  if (stretch > 1) [a, b] = [a * stretch, b * stretch];
  const under = (a * b) ** 2 - (a * uy) ** 2 - (b * ux) ** 2;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, under / ((a * uy) ** 2 + (b * ux) ** 2 || 1)));
  const [cx, cy] = [(k * a * uy) / b, (-k * b * ux) / a];
  const [mx, my] = [cos * cx - sin * cy + (x1 + x2) / 2, sin * cx + cos * cy + (y1 + y2) / 2];
  const from = Math.atan2((uy - cy) / b, (ux - cx) / a);
  let by = Math.atan2((-uy - cy) / b, (-ux - cx) / a) - from;
  if (sweep && by < 0) by += 2 * Math.PI;
  if (!sweep && by > 0) by -= 2 * Math.PI;
  const steps = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 0.001));
  const t = (4 / 3) * Math.tan(by / steps / 4);
  const spot = (u: number, v: number): Point => [mx + a * u * cos - b * v * sin, my + a * u * sin + b * v * cos];
  return Array.from({ length: steps }, (_, i): Command => {
    const p = from + (by * i) / steps;
    const q = from + (by * (i + 1)) / steps;
    return [
      "C",
      ...spot(Math.cos(p) - t * Math.sin(p), Math.sin(p) + t * Math.cos(p)),
      ...spot(Math.cos(q) + t * Math.sin(q), Math.sin(q) - t * Math.cos(q)),
      ...spot(Math.cos(q), Math.sin(q)),
    ];
  });
}

const shapes = "path,circle,ellipse,rect,line,polyline,polygon";
/** How much there is to a drawing. One with a great many parts is better off as a picture. */
export const partsOf = (svg: Element) => svg.querySelectorAll(shapes).length;

/** A drawing as shapes of PowerPoint's own, grouped so that it moves as one. */
export function drawing(svg: SVGSVGElement, look: Look, alt?: string): Item[] {
  const items: Item[] = [];
  for (const el of svg.querySelectorAll<SVGGraphicsElement>(shapes + ",text")) {
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") continue;
    let alpha = look.alpha;
    let click: Look = look;
    for (let up: Element = el; up !== svg; up = up.parentElement!) {
      alpha *= Number(getComputedStyle(up).opacity);
      const said = (name: string) => Number(up.getAttribute(name)) || undefined;
      click = { ...click, enter: click.enter ?? said("data-or-enter"), leave: click.leave ?? said("data-or-leave") };
    }
    const matrix = el.getScreenCTM();
    // One that's squashed to nothing has no way back to its own directions either.
    if (!matrix || !(matrix.a * matrix.d - matrix.b * matrix.c) || alpha < 0.005) continue;
    const own = { ...look, alpha, enter: click.enter, leave: click.leave };
    if (el.localName === "text") items.push(...label(el as SVGTextElement, matrix, own));
    else items.push(...figure(el as SVGGeometryElement, style, matrix, own));
  }
  const stepped = svg.querySelector("[data-or-enter],[data-or-leave]");
  if (items.length < 2 || stepped)
    return items.map((item) => ({ ...item, alt: item.alt ?? (stepped ? undefined : alt) }));
  const { enter, leave } = look;
  for (const item of items) item.enter = item.leave = undefined;
  const at = bounds(
    items.flatMap(({ x, y, w, h }): Point[] => [
      [x, y],
      [x + w, y + h],
    ]),
  );
  return [{ kind: "group", ...at, name: "Drawing", alt, items, enter, leave }];
}

function figure(
  el: SVGGeometryElement,
  style: CSSStyleDeclaration,
  matrix: DOMMatrix,
  { alpha, enter, leave }: Look,
): Item[] {
  const { a, b, c, d, e, f } = matrix;
  const map = (x: number, y: number): Point => [a * x + c * y + e, b * x + d * y + f];
  const size = Math.sqrt(Math.abs(a * d - b * c));
  const n = (name: string) => (el as unknown as Record<string, SVGAnimatedLength>)[name].baseVal.value;
  const straight = Math.abs(b) < 1e-6 && Math.abs(c) < 1e-6;
  let path: Command[] = [];
  let preset: Geometry | undefined;
  if (el.localName === "rect" || el.localName === "circle" || el.localName === "ellipse") {
    let box: Box;
    let corner: Point;
    if (el.localName === "rect") {
      box = { x: n("x"), y: n("y"), w: n("width"), h: n("height") };
      const [rx, ry] = [style.rx, style.ry].map((value) => (value === "auto" ? undefined : px(value)));
      corner = [Math.min(rx ?? ry ?? 0, box.w / 2), Math.min(ry ?? rx ?? 0, box.h / 2)];
      preset = corner[0] ? { preset: "roundRect", adjust: [corner[0] / Math.min(box.w, box.h)] } : { preset: "rect" };
    } else {
      const [rx, ry] = el.localName === "circle" ? [n("r"), n("r")] : [n("rx"), n("ry")];
      box = { x: n("cx") - rx, y: n("cy") - ry, w: 2 * rx, h: 2 * ry };
      corner = [rx, ry];
      preset = { preset: "ellipse" };
    }
    if (!box.w || !box.h) return [];
    path = rounded(box, [corner, corner, corner, corner]);
    if (!straight) preset = undefined;
  } else if (el.localName === "line")
    path = [
      ["M", n("x1"), n("y1")],
      ["L", n("x2"), n("y2")],
    ];
  else if (el.localName === "path") path = parsePath(el.getAttribute("d") ?? "");
  else {
    const points = Array.from((el as SVGPolygonElement).points, ({ x, y }): Point => [x, y]);
    path = polygon(points);
    if (el.localName === "polyline") path.pop();
  }
  path = mapPath(path, map);
  if (path.length < 2) return [];

  const at = bounds(preset ? flatten(path) : pathPoints(path));
  if (!at.w && !at.h && style.strokeLinecap !== "round") return [];
  const special = el.getAttribute("data-or-fill");
  let fill: Paint | undefined = special ? gradient(resolved(special), at) : undefined;
  if (fill && "stops" in fill)
    fill.stops = fill.stops.map(([stop, c]) => [stop, fade(c, alpha * Number(style.fillOpacity))]);
  if (!special && /^(?:rgb|color|ok|la|lc)/.test(style.fill))
    fill = fade(color(style.fill), alpha * Number(style.fillOpacity));
  if (fill && "hex" in fill && !fill.alpha) fill = undefined;
  if (el.localName === "line") fill = undefined;

  const width = px(style.strokeWidth) * size;
  const heads = el.getAttribute("data-or-heads") ?? "";
  const line: Line | undefined =
    width && /^(?:rgb|color|ok|la|lc)/.test(style.stroke) && color(style.stroke).alpha
      ? {
          width,
          color: fade(color(style.stroke), alpha * Number(style.strokeOpacity)),
          round: style.strokeLinecap === "round",
          start: heads.includes("start"),
          end: heads.includes("end"),
        }
      : undefined;
  if (!fill && !line) return [];
  const base = { enter, leave, alt: el.getAttribute("aria-label") ?? undefined };
  const dashes = style.strokeDasharray === "none" ? [] : style.strokeDasharray.split(/[\s,]+/).map(px);
  if (line && dashes.some(Boolean)) {
    const long = Math.max(...dashes.filter((_, i) => i % 2 === 0)) * size;
    if (long > Math.max(24, width * 4) || el.getTotalLength() * size < long * 6) {
      // Few and long, as in a ring chart: each is a line of its own.
      const pieces = dashed(el, dashes, px(style.strokeDashoffset), size).map((points): Shape => {
        const mapped = points.map(([x, y]) => map(x, y));
        return { kind: "shape", ...base, ...bounds(mapped), geometry: { path: polygon(mapped).slice(0, -1) }, line };
      });
      return [
        ...(fill ? [{ kind: "shape" as const, ...base, ...at, geometry: preset ?? { path }, fill }] : []),
        ...pieces,
      ];
    }
    line.dash = long <= width * 1.5 ? "sysDot" : long <= width * 3.5 ? "sysDash" : "dash";
  }
  if (path.length === 2 && path[0][0] === "M" && path[1][0] === "L" && line) {
    const from: Point = [path[0][1], path[0][2]];
    const to: Point = [path[1][1], path[1][2]];
    return [{ kind: "line", ...base, ...bounds([from, to]), line, from, to }];
  }
  return [{ kind: "shape", ...base, ...at, geometry: preset ?? { path }, fill, line }];
}
/** A gradient as the browser would have worked it out. */
function resolved(value: string) {
  const probe = document.createElement("div");
  probe.style.backgroundImage = value;
  document.body.append(probe);
  const image = getComputedStyle(probe).backgroundImage;
  probe.remove();
  return image;
}

function dashed(el: SVGGeometryElement, dashes: number[], offset: number, size: number): Point[][] {
  const all = dashes.length % 2 ? [...dashes, ...dashes] : dashes;
  const period = all.reduce((sum, n) => sum + n, 0);
  const whole = el.getTotalLength();
  // An author may count its length in units of their own.
  const unit = el.hasAttribute("pathLength") ? whole / Number(el.getAttribute("pathLength")) : 1;
  const lines: Point[][] = [];
  let at = -(((offset % period) + period) % period) * unit;
  for (let i = 0; at < whole - 0.01 && lines.length < 200; i++) {
    const end = at + all[i % all.length] * unit;
    const [from, to] = [Math.max(0, at), Math.min(whole, end)];
    if (i % 2 === 0 && to - from > 0.01) {
      const steps = Math.min(240, Math.max(1, Math.ceil(((to - from) * size) / 4)));
      lines.push(
        Array.from({ length: steps + 1 }, (_, j): Point => {
          const { x, y } = el.getPointAtLength(from + ((to - from) * j) / steps);
          return [x, y];
        }),
      );
    }
    at = end;
  }
  return lines;
}

/** The words of a drawing, each line a text box. */
function label(el: SVGTextElement, matrix: DOMMatrix, { alpha, enter, leave }: Look): Item[] {
  const size = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c));
  const angle = (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
  const rows: { left: number; right: number; top: number; bottom: number; runs: Run[]; anchor: string }[] = [];
  const range = document.createRange();
  // Measured in the drawing's own directions, which its turn doesn't change.
  const back = matrix.inverse();
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let from = 0;
  while (walk.nextNode()) {
    const node = walk.currentNode as Text;
    const words = node.data.replace(/\s+/g, " ");
    if (!words.trim()) continue;
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    const style = getComputedStyle(node.parentElement!);
    const middle = new DOMPoint(rect.left + rect.width / 2, rect.top + rect.height / 2).matrixTransform(back);
    let long = 0;
    try {
      long = el.getSubStringLength(from, Math.min(node.data.trim().length, el.getNumberOfChars() - from));
    } catch {}
    from += node.data.trim().length;
    const high = px(style.fontSize) * LINE;
    if (!high || !size) continue;
    const wide = Math.abs(angle) < 0.1 ? rect.width / size : long;
    const { up, down } = reach(style);
    const bottom = middle.y + px(style.fontSize) * ((up - down) / 2 + UNDER);
    const box = { left: middle.x - wide / 2, right: middle.x + wide / 2, top: bottom - high, bottom };
    const run: Run = {
      text: words,
      font: style.fontFamily.replace(/^"|"$/g, ""),
      size: px(style.fontSize) * size,
      color: fade(color(style.fill), alpha * Number(style.fillOpacity)),
      bold: Number(style.fontWeight) >= 600,
      italic: style.fontStyle !== "normal",
      underline: false,
      strike: false,
      caps: style.textTransform === "uppercase",
      spacing: px(style.letterSpacing) * size,
      raise: 0,
    };
    const last = rows.at(-1);
    if (
      last &&
      Math.abs(last.top + last.bottom - box.top - box.bottom) < high &&
      box.left - last.right < high &&
      box.left >= last.left
    ) {
      last.right = box.right;
      last.top = Math.min(last.top, box.top);
      last.bottom = Math.max(last.bottom, box.bottom);
      last.runs.push(run);
    } else rows.push({ ...box, runs: [run], anchor: style.textAnchor });
  }
  return rows.map(({ left, right, top, bottom, runs, anchor }): Item => {
    runs[0].text = runs[0].text.trimStart();
    runs[runs.length - 1].text = runs[runs.length - 1].text.trimEnd();
    const { x, y } = new DOMPoint((left + right) / 2, (top + bottom) / 2).matrixTransform(matrix);
    const w = (right - left) * size;
    const h = (bottom - top) * size;
    return {
      kind: "shape",
      x: x - w / 2,
      y: y - h / 2,
      w,
      h,
      enter,
      leave,
      turn: Math.abs(angle) < 0.1 ? undefined : angle,
      geometry: { preset: "rect" },
      body: {
        paragraphs: [
          {
            runs,
            align: anchor === "middle" ? "ctr" : anchor === "end" ? "r" : "l",
            rtl: false,
            before: 0,
            left: 0,
            indent: 0,
            spacing: 1,
          },
        ],
        insets: [0, 0, 0, 0],
        anchor: "ctr",
        wrap: false,
      },
    };
  });
}

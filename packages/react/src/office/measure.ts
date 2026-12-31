import { color, fade, gradient, length, over, px, shadows, split } from "./css.js";
import type { Picture } from "./pictures.js";
import { columnsOf, inset, piecesOf } from "./rooms.js";
import {
  bounds,
  cut,
  flatten,
  inside,
  isColor,
  isPlaced,
  polygon,
  rounded,
  turn,
  turned,
  type Box,
  type Color,
  type Command,
  type Geometry,
  type Item,
  type Line,
  type Paint,
  type Placed,
  type Point,
  type Scene,
  type Shape,
} from "./scene.js";
import { readTable } from "./table.js";
import { afloat, createTexts, isElement, isText, LINE, type Laid, type Look } from "./text.js";
import { drawing } from "./vector.js";

/** What had to be read ahead of measuring: pictures by their address, and what's drawn as one by its element. */
export type Ready = { pictures: Map<string, Picture>; painted: Map<Element, Picture>; embeds: (Picture | string)[] };
type Layer = { z: number; ground: Item[]; items: Item[] };
type Place = Look & { layer: Layer; above: Layer[]; clip?: Point[] };

const asBox = ({ left: x, top: y, width: w, height: h }: DOMRect): Box => ({ x, y, w, h });
const boxOf = (el: Element) => asBox(el.getBoundingClientRect());
const grow = ({ x, y, w, h }: Box, by: number): Box => ({ x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by });
const meet = (a: Box, b: Box) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;
const urlOf = (image: string) => /^url\("?(.*?)"?\)$/.exec(image)?.[1];

/** The layers of an element's background, its color last, or nothing when they're for its letters. */
const images = (style: CSSStyleDeclaration) =>
  style.backgroundImage === "none" || style.backgroundClip === "text" ? [] : split(style.backgroundImage);
const zoomOf = (style: CSSStyleDeclaration) => Number(style.zoom) || 1;
const isMoved = ({ transform, rotate, scale, translate }: CSSStyleDeclaration) =>
  [transform, rotate, scale, translate].some((value) => value && value !== "none");
/** Whether a background is more than shapes can be filled with: a pattern, a cone, one that a picture cuts out. */
export const isPatterned = (style: CSSStyleDeclaration) => {
  const isCut = style.maskImage && style.maskImage !== "none";
  if (isCut && (color(style.backgroundColor).alpha || images(style).length)) return true;
  const sizes = split(style.backgroundSize);
  return images(style).some((image, i) => {
    if (urlOf(image)) return false;
    const size = sizes[i % sizes.length];
    return !/^(?:linear|radial)-gradient/.test(image) || !/^(?:auto|cover|contain|100%)(?: (?:auto|100%))?$/.test(size);
  });
};
export const picturesOf = (el: Element, style: CSSStyleDeclaration) => [
  ...(el.localName === "img" ? [(el as HTMLImageElement).src] : []),
  ...images(style).flatMap((image) => urlOf(image) ?? []),
];

const sides = ["Top", "Right", "Bottom", "Left"] as const;
const dashOf = (kind: string) => (kind === "dashed" ? "dash" : kind === "dotted" ? "sysDot" : undefined);
/** A border, an outline or a rule between columns, if it shows. */
function lineOf(width: string, said: string, kind: string, { alpha, scale }: Look): Line | undefined {
  const paint = fade(color(said), alpha);
  if (!px(width) || !paint.alpha || /^(?:none|hidden|auto)$/.test(kind)) return;
  return { width: px(width) * scale, color: paint, dash: dashOf(kind) };
}
const edgesOf = (style: CSSStyleDeclaration, look: Look) =>
  sides.map((side) =>
    lineOf(style[`border${side}Width`], style[`border${side}Color`], style[`border${side}Style`], look),
  );
const outlineLine = (style: CSSStyleDeclaration, look: Look) =>
  lineOf(style.outlineWidth, style.outlineColor, style.outlineStyle, look);
const ruleOf = (style: CSSStyleDeclaration, look: Look) =>
  lineOf(style.columnRuleWidth, style.columnRuleColor, style.columnRuleStyle, look);
/** The shadow a shape can have, and those that are only a line around its box. */
function around(style: CSSStyleDeclaration, { alpha, scale }: Look) {
  const [, dropped = ""] = /drop-shadow\(((?:[^()]|\([^()]*\))*)\)/.exec(style.filter) ?? [];
  // The blur of a filter's shadow is how far it deviates, which is half of what a box's says.
  const fallen = shadows(dropped).map((s) => ({ ...s, blur: s.blur * 2 }));
  const all = [...shadows(style.boxShadow), ...fallen].map((s) => ({
    x: s.x * scale,
    y: s.y * scale,
    blur: s.blur * scale,
    spread: s.spread * scale,
    color: fade(s.color, alpha),
  }));
  const isRing = (s: (typeof all)[number]) => !s.blur && !s.x && !s.y;
  return { shadow: all.find((s) => !isRing(s)), rings: all.filter((s) => isRing(s) && s.spread > 0) };
}
/** What a filter does to a picture that Office can do too: taking its colors, or some of its light. */
function filtered({ filter }: CSSStyleDeclaration) {
  const amount = (name: string) => Number(new RegExp(name + "\\(([\\d.]+)\\)").exec(filter)?.[1] ?? NaN);
  return { gray: amount("grayscale") >= 0.5, dark: Math.max(0, 1 - amount("brightness")) || 0 };
}
const fadesOut = (fill: Paint | Placed) =>
  "stops" in fill && !!fill.center && fill.stops[fill.stops.length - 1][1].alpha < 0.02;
/** A round shape once it's blurred: how much of its color is left at each distance from its center. */
function blurred(at: Box, { hex, alpha }: Color, blur: number) {
  const radius = at.w / 2;
  const reach = radius + 2.5 * blur;
  const left = (far: number) => {
    let sum = 0;
    for (let i = 0.5; i < 40; i++)
      for (let j = 0.5; j < 24; j++) {
        const near = (radius * i) / 40;
        const apart = near ** 2 + far ** 2 - 2 * near * far * Math.cos((Math.PI * j) / 24);
        sum += near * Math.exp(-apart / (2 * blur ** 2));
      }
    return Math.min(1, (sum * radius) / 40 / 24 / blur ** 2);
  };
  // The last color of a round gradient is at the corners of its box, outside of the circle.
  const stops = Array.from({ length: 11 }, (_, i): [number, Color] => [
    (i / 10) * Math.SQRT1_2,
    { hex, alpha: i < 10 ? alpha * left((reach * i) / 10) : 0 },
  ]);
  const fill: Paint = { stops: [...stops, [1, { hex, alpha: 0 }]], center: [0.5, 0.5] };
  return { ...grow(at, reach - radius), geometry: { preset: "ellipse" }, fill };
}
/** The part of a box that a border along one of its sides takes, from the top one and clockwise. */
const strip = ({ x, y, w, h }: Box, side: number, width: number): Box =>
  [
    { x, y, w, h: width },
    { x: x + w - width, y, w: width, h },
    { x, y: y + h - width, w, h: width },
    { x, y, w: width, h },
  ][side];
const plain: Look = { alpha: 1, scale: 1 };
const isBoxed = (style: CSSStyleDeclaration) =>
  (color(style.backgroundColor).alpha > 0 && style.backgroundClip !== "text") ||
  images(style).length > 0 ||
  style.boxShadow !== "none" ||
  [outlineLine, edgesOf].some((lines) => [lines(style, plain)].flat().some(Boolean));

function cornersOf(style: CSSStyleDeclaration, { w, h }: Box, scale: number): Point[] {
  const names = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"] as const;
  const corners = names.map((name): Point => {
    const [x, y = x] = style[`border${name}Radius`].split(" ");
    const size = (value: string, whole: number) => length(value, whole) * (value.includes("%") ? 1 : scale);
    return [size(x, w), size(y, h)];
  });
  const [a, b, c, d] = corners;
  const fit = Math.min(1, w / (a[0] + b[0]), w / (c[0] + d[0]), h / (a[1] + d[1]), h / (b[1] + c[1]));
  return corners.map(([x, y]) => [x * fit, y * fit]);
}
function rounding(at: Box, corners: Point[]): Geometry {
  const [[x, y]] = corners;
  if (corners.every(([cx, cy]) => cx < 0.5 && cy < 0.5)) return { preset: "rect" };
  if (corners.some(([cx, cy]) => Math.abs(cx - x) > 0.5 || Math.abs(cy - y) > 0.5))
    return { path: rounded(at, corners) };
  if (Math.abs(x - at.w / 2) < 0.5 && Math.abs(y - at.h / 2) < 0.5) return { preset: "ellipse" };
  if (Math.abs(x - y) > 0.5) return { path: rounded(at, corners) };
  return { preset: "roundRect", adjust: [x / Math.min(at.w, at.h)] };
}
const arrows: Record<string, string> = {
  "arrow-right": "rightArrow",
  "arrow-left": "leftArrow",
  "arrow-up": "upArrow",
  "arrow-down": "downArrow",
};
function outlineOf(el: Element, style: CSSStyleDeclaration, at: Box, scale: number, by = 0): Geometry {
  const kind = el.getAttribute("data-kind") ?? "";
  if (kind === "diamond") return { preset: "diamond" };
  if (arrows[kind]) {
    const long = /left|right/.test(kind) ? at.w : at.h;
    return { preset: arrows[kind], adjust: [0.5, (0.4 * long) / Math.min(at.w, at.h)] };
  }
  const [, shape, said = ""] = /^(polygon|circle|ellipse)\((.*)\)$/.exec(style.clipPath) ?? [];
  if (shape === "polygon") {
    const points = split(said.replace(/^(?:evenodd|nonzero),/, "")).map((pair): Point => {
      const [x, y] = split(pair, " ");
      return [at.x + length(x, at.w), at.y + length(y, at.h)];
    });
    if (points.length > 2) return { path: polygon(points) };
  }
  if (shape) return { preset: "ellipse" };
  const corners = cornersOf(style, at, scale).map(([x, y]): Point => [
    Math.max(0, x + (x && by)),
    Math.max(0, y + (y && by)),
  ]);
  return rounding(by ? grow(at, by) : at, corners);
}
/** A shape's outline as a path, for cutting it. */
function pathOf(geometry: Geometry, at: Box) {
  if ("path" in geometry) return geometry.path;
  const { w, h } = at;
  if (geometry.preset === "diamond")
    return polygon([
      [at.x + w / 2, at.y],
      [at.x + w, at.y + h / 2],
      [at.x + w / 2, at.y + h],
      [at.x, at.y + h / 2],
    ]);
  const r = geometry.preset === "roundRect" ? geometry.adjust![0] * Math.min(w, h) : 0;
  const corner: Point = geometry.preset === "ellipse" ? [w / 2, h / 2] : [r, r];
  return rounded(at, [corner, corner, corner, corner]);
}
/** What shows of a shape through the boxes around it that hide what overflows them. */
function trim(shape: Shape, clip?: Point[]): Shape[] {
  if (!clip) return [shape];
  const points = flatten(pathOf(shape.geometry, shape));
  if (inside(points, clip)) return [shape];
  const kept = cut(points, clip);
  if (kept.length < 3) return [];
  const at = bounds(kept);
  if (at.w < 0.5 || at.h < 0.5) return [];
  const square = kept.every(
    ([x, y]) =>
      (Math.abs(x - at.x) < 0.1 || Math.abs(x - at.x - at.w) < 0.1) &&
      (Math.abs(y - at.y) < 0.1 || Math.abs(y - at.y - at.h) < 0.1),
  );
  // The picture stays where it was: its shape shows less of it.
  return [{ ...shape, ...at, geometry: square ? { preset: "rect" } : { path: polygon(kept) } }];
}

/** Where a picture is, from how it's fitted to a box and which part of both meets. */
function place(picture: Picture, at: Box, size: string, spot: string, scale: number): Placed {
  const [x = "50%", y = "50%"] = split(spot, " ");
  const { width, height } = picture;
  const [across, down = "auto"] = split(size, " ");
  let w = width * scale;
  let h = height * scale;
  if (size === "cover" || size === "contain" || size === "scale-down") {
    let fit = (size === "cover" ? Math.max : Math.min)(at.w / width, at.h / height);
    if (size === "scale-down") fit = Math.min(fit, scale);
    [w, h] = [width * fit, height * fit];
  } else if (size === "fill") [w, h] = [at.w, at.h];
  else if (across !== "auto" || down !== "auto") {
    const given = (value: string, whole: number) =>
      value === "auto" ? 0 : length(value, whole) * (value.includes("%") ? 1 : scale);
    [w, h] = [given(across, at.w), given(down, at.h)];
    w ||= (h * width) / height;
    h ||= (w * height) / width;
  }
  const shift = (value: string, free: number) => (/%/.test(value) ? length(value, free) : px(value) * scale);
  return { picture, at: { x: at.x + shift(x, at.w - w), y: at.y + shift(y, at.h - h), w, h } };
}

export function measure(section: HTMLElement, ready: Ready, lose: (picture: string) => void): Scene {
  const title =
    ["h1", "h2", "h3"].map((name) => section.querySelector(name)).find((el) => el?.textContent?.trim()) ?? undefined;
  const floats = Array.from(section.querySelectorAll("*")).filter((el) => getComputedStyle(el).float !== "none");
  const texts = createTexts(isPart, floats);
  const slide = boxOf(section);

  function isPart(el: Element, style: CSSStyleDeclaration) {
    if (
      style.float !== "none" ||
      el.localName === "svg" ||
      el.localName === "img" ||
      !/^inline|^contents$/.test(style.display)
    )
      return true;
    if (style.display === "contents") return false;
    if (zoomOf(style) !== 1) return true;
    if (style.display === "inline")
      return (
        isBoxed(style) &&
        (px(style.paddingLeft) > 2 || px(style.borderTopLeftRadius) > 4 || edgesOf(style, plain).some(Boolean))
      );
    // One that only holds a few words is part of the text.
    const words = document.createRange();
    words.selectNodeContents(el);
    const spare = el.getBoundingClientRect().width - words.getBoundingClientRect().width;
    return isBoxed(style) || el.children.length > 0 || isMoved(style) || spare > 2;
  }
  const steps = (el: Element, look: Look): Look => {
    const click = (name: string) => Number(el.getAttribute(name)) || undefined;
    return { ...look, enter: click("data-or-enter") ?? look.enter, leave: click("data-or-leave") ?? look.leave };
  };
  /** Whether something that was placed before an element is under it, so that it has to be drawn after that. */
  function isOver(el: Element, style: CSSStyleDeclaration) {
    if (style.position === "static") return false;
    const at = boxOf(el);
    for (let up = el; up !== section; up = up.parentElement!)
      for (let other = up.previousElementSibling; other; other = other.previousElementSibling)
        if (getComputedStyle(other).position !== "static" && meet(boxOf(other), at)) return true;
    return false;
  }
  /** Whether nothing but text would be drawn for an element: it's only there to place what's in it. */
  const isPlain = (el: Element, style: CSSStyleDeclaration) =>
    !isBoxed(style) &&
    !/^(?:img|svg|table|hr)$/.test(el.localName) &&
    !el.matches("[data-or-line],[data-or-embed]") &&
    !(style.zIndex !== "auto" && style.position !== "static") &&
    style.opacity === "1" &&
    !isMoved(style) &&
    zoomOf(style) === 1 &&
    !(ruleOf(style, plain) && columnsOf(el, style, 1).length) &&
    style.filter === "none" &&
    style.writingMode === "horizontal-tb" &&
    (style.overflow === "visible" || !el.children.length) &&
    !isOver(el, style);

  /** The text and the parts drawn on their own under an element, in order. */
  function flow(el: Element, look: Look): (Laid | Element)[] {
    const parts: (Laid | Element)[] = [];
    let line: Node[] = [];
    const flush = () => {
      if (line.length) parts.push(...texts.paragraphs(line, el, look));
      line = [];
    };
    for (const node of el.childNodes) {
      if (isText(node)) line.push(node);
      if (!isElement(node)) continue;
      const style = getComputedStyle(node);
      if (style.display === "none") continue;
      if (style.display.startsWith("inline") || afloat(style)) line.push(node);
      else {
        flush();
        if (isPlain(node, style)) parts.push(...flow(node, steps(node, look)));
        else parts.push(node);
      }
    }
    flush();
    return parts;
  }

  const stacked = ({ ground, items }: Layer, above: Layer[]) => {
    const order = above.sort((a, b) => a.z - b.z);
    const all = (layers: Layer[]) => layers.flatMap((layer) => [...layer.ground, ...layer.items]);
    return [...ground, ...all(order.filter((l) => l.z < 0)), ...items, ...all(order.filter((l) => l.z >= 0))];
  };
  const clicks = ({ enter, leave }: Look) => ({ enter, leave });
  const linkOf = (el: Element) => el.closest("[data-or-href]")?.getAttribute("data-or-href") ?? undefined;
  const alt = (el: Element) => el.getAttribute("aria-label") ?? el.getAttribute("title") ?? undefined;

  /** The fills of an element's box, from the bottom up, and how far inside of its border each one starts. */
  function layers(el: Element, style: CSSStyleDeclaration, at: Box, { alpha, scale }: Look) {
    let list: { fill: Paint | Placed; within: number }[] = [];
    const border = px(style.borderTopWidth) * scale;
    const pick = (value: string, i: number) => {
      const all = split(value);
      return all[i % all.length];
    };
    const within = (i: number) => (pick(style.backgroundClip, i) === "border-box" ? 0 : border);
    const count = images(style).length;
    const base = color(style.backgroundColor);
    if (base.alpha && style.backgroundClip !== "text")
      list.push({ fill: base, within: within(Math.max(0, count - 1)) });
    const painted = ready.painted.get(el);
    if (painted) return [{ fill: { picture: painted, at }, within: 0 }];
    for (const [i, image] of [...images(style).entries()].reverse()) {
      const url = urlOf(image);
      const picture = url && ready.pictures.get(url);
      if (picture) {
        const placed = place(picture, at, pick(style.backgroundSize, i), pick(style.backgroundPosition, i), scale);
        if (placed.at.w > 0 && placed.at.h > 0) list.push({ fill: placed, within: within(i) });
      }
      if (url) {
        if (!picture) lose(url);
        continue;
      }
      let paint: Paint | undefined = gradient(image, grow(at, -within(i)));
      if (!paint) continue;
      const last = list.at(-1);
      // One gradient over a plain color is itself a gradient.
      if (last && isColor(last.fill) && last.fill.alpha === 1 && last.within === within(i)) {
        const { fill } = last;
        paint = { ...paint, stops: paint.stops.map(([stop, top]) => [stop, over(fill, top)]) };
        list.pop();
      }
      if (paint.stops.every(([, top]) => top.alpha === 1)) list = list.filter((other) => other.within < within(i));
      list.push({ fill: paint, within: within(i) });
    }
    const { gray, dark } = filtered(style);
    if (dark && list.length) list.push({ fill: { hex: "000000", alpha: dark }, within: 0 });
    return list.map(({ fill, within }): { fill: Paint | Placed; within: number } => {
      if (isPlaced(fill)) return { fill: { ...fill, alpha, gray }, within };
      if (isColor(fill)) return { fill: fade(fill, alpha), within };
      return { fill: { ...fill, stops: fill.stops.map(([stop, c]) => [stop, fade(c, alpha)]) }, within };
    });
  }
  const fills = (el: Element, style: CSSStyleDeclaration, at: Box, look: Look) =>
    layers(el, style, at, look).map(({ fill }) => fill);

  /** The shapes that make up an element's box, and the one that its text can be written in. */
  function boxed(el: Element, style: CSSStyleDeclaration, at: Box, place: Place): { all: Shape[]; main?: Shape } {
    const { scale, clip } = place;
    if (style.visibility === "hidden" || at.w < 0.3 || at.h < 0.3) return { all: [] };
    const all: Shape[] = [];
    const base = { kind: "shape" as const, ...clicks(place), href: linkOf(el), alt: alt(el), id: el.id || undefined };
    const blur = px(/blur\((.*?)\)/.exec(style.filter)?.[1] ?? "") * scale;
    const { shadow, rings } = around(style, place);
    for (const ring of rings)
      all.push({
        ...base,
        ...grow(at, ring.spread),
        geometry: outlineOf(el, style, at, scale, ring.spread),
        fill: ring.color,
      });

    const edges = edgesOf(style, place);
    const [edge] = edges;
    const even = edge && edges.every((other) => JSON.stringify(other) === JSON.stringify(edge));
    const frame = even && gradient(style.borderImageSource, at);
    const filled = layers(el, style, at, place);
    const outline = outlineOf(el, style, at, scale);
    const isRound = "preset" in outline && outline.preset === "ellipse" && Math.abs(at.w - at.h) < 1;
    for (const { fill, within } of filled) {
      if (blur && isRound && isColor(fill)) all.push({ ...base, ...blurred(at, fill, blur) });
      // What's blurred spreads past its edge as much as it fades inside of it.
      else if (blur && !fadesOut(fill)) {
        const spread = grow(at, blur);
        all.push({ ...base, ...spread, geometry: outlineOf(el, style, spread, scale), fill, soft: blur * 2 });
      } else if (within)
        all.push({ ...base, ...grow(at, -within), geometry: outlineOf(el, style, at, scale, -within), fill });
      else all.push({ ...base, ...at, geometry: outline, fill });
    }
    if (even && !frame) {
      // A line runs along the middle of its shape's edge, a border inside of its box.
      const last = filled.length ? all.pop()! : undefined;
      all.push({
        ...base,
        ...last,
        ...grow(at, -edge.width / 2),
        geometry: outlineOf(el, style, at, scale, -edge.width / 2),
        line: edge,
      });
    }
    let main: Shape | undefined = filled.length || (even && !frame) ? all.at(-1) : undefined;
    const lowest = all[all.length - Math.max(1, filled.length)];
    if (shadow && filled.length) lowest.shadow = shadow;
    if (frame) {
      const geometry = { preset: "frame", adjust: [edge.width / Math.min(at.w, at.h)] };
      all.push({ ...base, ...at, geometry, fill: frame });
    }
    const ring = outlineLine(style, place);
    if (ring) {
      const by = px(style.outlineOffset) * scale + ring.width / 2;
      all.push({ ...base, ...grow(at, by), geometry: outlineOf(el, style, at, scale, by), line: ring });
    }
    if (!even)
      edges.forEach((line, i) => {
        if (!line) return;
        const edge = strip(at, i, line.width);
        const { x, y, w, h } = edge;
        if (line.dash) {
          const path: Command[] =
            i % 2
              ? [
                  ["M", x + w / 2, y],
                  ["L", x + w / 2, y + h],
                ]
              : [
                  ["M", x, y + h / 2],
                  ["L", x + w, y + h / 2],
                ];
          all.push({ ...base, ...edge, geometry: { path }, line });
        } else {
          const fill = gradient(style.borderImageSource, edge) ?? line.color;
          const side: Shape = { ...base, ...edge, geometry: { preset: "rect" }, fill };
          all.push(...trim(side, flatten(pathOf(outline, at))));
        }
      });
    const shown = all.flatMap((shape) => {
      const kept = trim(shape, clip);
      if (shape === main) main = kept[0];
      return kept;
    });
    return { all: shown, main };
  }

  function image(el: HTMLImageElement, style: CSSStyleDeclaration, at: Box, look: Place) {
    if (style.visibility === "hidden") return;
    const picture = ready.pictures.get(el.src);
    if (!picture) return lose(el.src);
    const { scale } = look;
    const room = (side: (typeof sides)[number]) =>
      (px(style[`border${side}Width`]) + px(style[`padding${side}`])) * scale;
    const box = {
      x: at.x + room("Left"),
      y: at.y + room("Top"),
      w: at.w - room("Left") - room("Right"),
      h: at.h - room("Top") - room("Bottom"),
    };
    if (box.w <= 0 || box.h <= 0) return;
    const { gray, dark } = filtered(style);
    const fit = style.objectFit === "none" ? "auto" : style.objectFit;
    const fill = { ...place(picture, box, fit, style.objectPosition, scale), alpha: look.alpha, gray };
    const veil = { hex: "000000", alpha: dark * look.alpha };
    const shape: Shape = {
      kind: "shape",
      ...box,
      geometry: outlineOf(el, style, box, scale),
      fill,
      ...clicks(look),
      href: linkOf(el),
      id: el.id || undefined,
    };
    const { x, y, w, h } = fill.at;
    const whole = flatten(pathOf({ preset: "rect" }, { x, y, w, h }));
    const { shadow } = around(style, look);
    for (const part of trim(shape, whole)) {
      look.layer.items.push(...trim({ ...part, shadow, alt: el.alt, name: "Picture" }, look.clip));
      if (dark) look.layer.items.push(...trim({ ...part, fill: veil }, look.clip));
    }
  }

  function connector(el: Element, style: CSSStyleDeclaration, at: Box, look: Place) {
    const said: Record<string, string> = JSON.parse(el.getAttribute("data-or-line")!);
    const width = (px(style.borderTopWidth) || 3) * look.scale;
    const spot = (value = "0", whole: number) => (/%/.test(value) ? length(value, whole) : px(value) * look.scale);
    const flat = (n: number) => (n <= 2 * width ? 0 : n);
    const from = said.from ?? "tl";
    const start: Point =
      said.x1 !== undefined
        ? [spot(said.x1, at.w), spot(said.y1, at.h)]
        : [/r/.test(from) ? flat(at.w) : 0, /b/.test(from) ? flat(at.h) : 0];
    const end: Point =
      said.x1 !== undefined
        ? [spot(said.x2, at.w), spot(said.y2, at.h)]
        : [flat(at.w) - start[0], flat(at.h) - start[1]];
    const a: Point = [at.x + start[0], at.y + start[1]];
    const b: Point = [at.x + end[0], at.y + end[1]];
    const both = said.head ?? "end";
    const line: Line = {
      width,
      color: fade(color(style.color), look.alpha),
      dash: dashOf(style.borderTopStyle),
      start: (said["head-start"] ?? (both === "both" ? "filled" : "none")) !== "none",
      end: (said["head-end"] ?? (both === "none" ? "none" : "filled")) !== "none",
    };
    const box = bounds([a, b]);
    const [along, across] = (said.bend ?? "").split(/\s+/).map(Number);
    const straight = a[0] === b[0] || a[1] === b[1] || !said.route || said.route === "straight";
    const base = { ...box, ...clicks(look) };
    if (straight && !across) return look.layer.items.push({ kind: "line", ...base, line, from: a, to: b });
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const path: [Point, ...Point[]] = [a];
    let curve: Point | undefined;
    if (straight) {
      const middle: Point = [a[0] + along * dx - across * dy, a[1] + along * dy + across * dx];
      curve = [2 * middle[0] - (a[0] + b[0]) / 2, 2 * middle[1] - (a[1] + b[1]) / 2];
    } else if (said.route === "hv") path.push([b[0], a[1]]);
    else if (said.route === "vh") path.push([a[0], b[1]]);
    else if (Math.abs(dx) >= Math.abs(dy)) path.push([a[0] + dx / 2, a[1]], [a[0] + dx / 2, b[1]]);
    else path.push([a[0], a[1] + dy / 2], [b[0], a[1] + dy / 2]);
    const third = (p: Point, q: Point): Point => [p[0] + ((q[0] - p[0]) * 2) / 3, p[1] + ((q[1] - p[1]) * 2) / 3];
    look.layer.items.push({
      kind: "shape",
      ...base,
      ...bounds(curve ? [a, third(a, curve), third(b, curve), b] : [...path, b]),
      name: "Connector",
      geometry: {
        path: curve
          ? [
              ["M", ...a],
              ["C", ...third(a, curve), ...third(b, curve), ...b],
            ]
          : [...path, b].map((p, i) => [i ? "L" : "M", ...p]),
      },
      line,
    });
  }

  /** Takes an element's turn off, so that what's in it can be measured level, and says what it was. */
  function level(el: HTMLElement, style: CSSStyleDeclaration, scale: number) {
    const { a, b, c, d, e, f } = new DOMMatrix(style.transform === "none" ? "" : style.transform);
    // Half a turn is a mirror both ways.
    const own = b || c || (a < 0 && d < 0) ? (Math.atan2(b, a) * 180) / Math.PI : 0;
    const angle = own + (style.rotate === "none" ? 0 : parseFloat(style.rotate));
    const [sx, sy = sx] = style.scale === "none" ? [1] : style.scale.split(" ").map(Number);
    const [across, down] = [sx * zoomOf(style), sy * zoomOf(style)];
    const size = Math.sqrt(Math.abs((a * d - b * c) * across * down));
    if (Math.abs(angle) < 0.05 || !el.style) return { angle: 0, size, x: 0, y: 0 };
    const wide = own ? Math.hypot(a, b) : a;
    const high = (a * d - b * c) / wide;
    const [x, y] = style.transformOrigin.split(" ").map(px);
    el.style.setProperty("transform", `matrix(${[wide, 0, 0, high, e, f]})`, "important");
    el.style.setProperty("rotate", "none", "important");
    // What it turns around, on the slide.
    const { left, top } = el.getBoundingClientRect();
    return { angle, size, x: left + x * wide * across * scale, y: top + y * high * down * scale };
  }

  function visit(el: Element, from: Place) {
    const style = getComputedStyle(el);
    const alpha = from.alpha * Number(style.opacity);
    if (style.display === "none" || alpha < 0.005) return;
    const listed = style.position === "static" && !/flex|grid/.test(getComputedStyle(el.parentElement!).display);
    const z = style.zIndex === "auto" || listed ? undefined : Number(style.zIndex);
    const { angle, size, x, y } = level(el as HTMLElement, style, from.scale);
    const has = style.opacity !== "1" || style.filter !== "none" || style.isolation === "isolate";
    const alone = z !== undefined || has || isMoved(style) || angle !== 0;
    const look: Place = { ...from, ...steps(el, from), alpha, scale: from.scale * size };
    const own: Layer | undefined =
      alone || style.position !== "static" ? { z: z ?? 0, ground: [], items: [] } : undefined;
    if (own) {
      from.above.push(own);
      look.layer = own;
      if (alone) look.above = [];
    }
    // What cuts it off, as that looks from the element once it's level.
    if (angle) look.clip = look.clip?.map((point) => turned(point, x, y, -angle));
    draw(el, style, look, own?.ground ?? look.layer.items);
    if (own && alone) {
      own.items = stacked(own, look.above);
      own.ground = [];
      if (angle) for (const item of own.items) turn(item, x, y, angle);
    }
  }

  function draw(el: Element, style: CSSStyleDeclaration, look: Place, ground: Item[]) {
    const at = boxOf(el);
    // Off the slide, or cut away whole.
    if (at.x > slide.x + slide.w || at.y > slide.y + slide.h || at.x + at.w < slide.x || at.y + at.h < slide.y) return;
    if (el.matches("[data-or-line]")) return connector(el, style, at, look);
    const pieces = piecesOf(el, style);
    const { all, main }: ReturnType<typeof boxed> =
      pieces.length > 1
        ? { all: pieces.flatMap((piece) => boxed(el, style, asBox(piece), look).all) }
        : boxed(el, style, at, look);
    if (el.localName === "svg") {
      ground.push(...all);
      const painted = ready.painted.get(el);
      const whole = {
        kind: "shape" as const,
        ...at,
        name: "Picture",
        geometry: { preset: "rect" },
        ...clicks(look),
        alt: alt(el),
      };
      if (painted) look.layer.items.push(...trim({ ...whole, fill: { picture: painted, at } }, look.clip));
      else look.layer.items.push(...drawing(el as SVGSVGElement, look, alt(el)));
      return;
    }
    if (el.localName === "img") {
      ground.push(...all);
      image(el as HTMLImageElement, style, at, look);
      return;
    }
    const embed = el.getAttribute("data-or-embed");
    if (embed) {
      ground.push(...all);
      const drawn = ready.embeds[Number(embed)];
      const shape = { kind: "shape" as const, ...at, geometry: { preset: "rect" }, ...clicks(look) };
      const words = { ...texts.run(typeof drawn === "string" ? drawn : "", el, style, el, look), size: 28 };
      look.layer.items.push(
        typeof drawn === "string"
          ? {
              ...shape,
              name: "Live part",
              fill: all.length ? undefined : { hex: "EEF1F0", alpha: 1 },
              body: {
                paragraphs: [{ runs: [words], align: "ctr", rtl: false, before: 0, left: 0, indent: 0, spacing: 1 }],
                insets: [16, 16, 16, 16],
                anchor: "ctr",
                wrap: true,
              },
            }
          : { ...shape, name: "Picture", fill: { picture: drawn, at } },
      );
      return;
    }
    look.layer.items.push(...rules(el, style, at, look));
    const inner: Place = { ...look };
    if (style.overflow !== "visible") {
      const within = flatten(pathOf(outlineOf(el, style, at, look.scale), at));
      inner.clip = look.clip ? cut(within, look.clip) : within;
      if (!inner.clip.length) return;
    }
    if (el.localName === "table" && style.display === "table") {
      ground.push(...all);
      const { table, parts } = readTable(el as HTMLTableElement, at, inner, { flow, texts, edgesOf, fills });
      if (table) look.layer.items.push({ ...table, ...clicks(look) });
      for (const part of parts) visit(part, inner);
      return;
    }
    if (/^(?:vertical|sideways)/.test(style.writingMode)) return void ground.push(...all, ...upright(el, style, look));
    const parts = texts.gather(flow(el, inner), title);
    const [only] = parts;
    if (main && parts.length === 1 && Array.isArray(only)) write(main, only);
    ground.push(...all);
    if (main?.body) return;
    for (const part of parts) {
      if (!Array.isArray(part)) {
        visit(part, inner);
        continue;
      }
      const { body, at } = texts.box(part);
      const shape: Shape = { kind: "shape", ...at, geometry: { preset: "rect" }, body };
      look.layer.items.push(finish(shape, part));
    }
  }
  function write(shape: Shape, text: Laid[]) {
    shape.body = texts.within(text, shape);
    // The whole of it is the link.
    if (shape.href) for (const p of shape.body.paragraphs) for (const run of p.runs) run.href = undefined;
    finish(shape, text);
  }
  function finish(shape: Shape, text: Laid[]) {
    shape.id ??= text[0].block.id || undefined;
    if (title?.contains(text[0].block) && !titled) shape.title = titled = true;
    // Paragraphs that all come in at once are a shape that does.
    for (const click of ["enter", "leave"] as const) {
      const [first] = shape.body!.paragraphs;
      if (shape.body!.paragraphs.every((p) => p[click] === first[click])) {
        shape[click] ??= first[click];
        for (const p of shape.body!.paragraphs) p[click] = undefined;
      }
    }
    return shape;
  }
  let titled = false;

  /** The lines between an element's columns. */
  function rules(el: Element, style: CSSStyleDeclaration, at: Box, look: Place): Item[] {
    const line = ruleOf(style, look);
    const rooms = line ? columnsOf(el, style, look.scale) : [];
    const y = at.y + inset(style, "Top") * look.scale;
    const h = at.y + at.h - inset(style, "Bottom") * look.scale - y;
    return rooms.slice(1).map((room, i) => {
      const x = (room[0] + room[1] + rooms[i][0] + rooms[i][1]) / 4;
      return { kind: "line", x, y, w: 0, h, ...clicks(look), line: line!, from: [x, y], to: [x, y + h] };
    });
  }

  /** Text that runs down the slide. */
  function upright(el: Element, style: CSSStyleDeclaration, look: Place): Item[] {
    const runs = Array.from(el.childNodes).flatMap((node) => {
      const from = isText(node) ? el : isElement(node) ? node : undefined;
      const words = node.textContent?.replace(/\s+/g, " ").trim();
      const own = from && words ? getComputedStyle(from) : undefined;
      return own && own.visibility !== "hidden" && px(own.fontSize) ? [texts.run(words!, from!, own, el, look)] : [];
    });
    if (!runs.length) return [];
    const words = document.createRange();
    words.selectNodeContents(el);
    const at = asBox(words.getBoundingClientRect());
    // The signs of East Asia stand upright one under the other, and any others lie on their side.
    const stands = /^vertical/.test(style.writingMode) && /[\u2e80-\ud7ff\uf900-\ufaff\uff00-\uffef]/;
    const size = Math.max(...runs.map((run) => run.size)) * LINE;
    const wrap = Math.round(at.w / size) > 1;
    const up = style.writingMode === "sideways-lr";
    if (wrap) {
      // Longer than its longest line and shorter than the room it has, so that it breaks where it does in the page.
      const room = el.getBoundingClientRect().height - (inset(style, "Top") + inset(style, "Bottom")) * look.scale;
      const spare = Math.max(0, room - at.h) / 2;
      Object.assign(at, { y: up ? at.y - spare : at.y, h: at.h + spare });
    }
    const spacing = wrap ? (px(style.lineHeight) * look.scale || size) / size : 1;
    return [
      {
        kind: "shape",
        ...at,
        geometry: { preset: "rect" },
        ...clicks(look),
        body: {
          paragraphs: [{ runs, align: "l", rtl: false, before: 0, left: 0, indent: 0, spacing }],
          insets: [0, 0, 0, 0],
          anchor: "ctr",
          wrap,
          upright: up ? "vert270" : stands && runs.some((run) => stands.test(run.text)) ? "eaVert" : "vert",
        },
      },
    ];
  }

  const style = getComputedStyle(section);
  const root: Layer = { z: 0, ground: [], items: [] };
  const look: Place = { alpha: 1, scale: 1, layer: root, above: [] };
  const [ground, ...rest] = fills(section, style, slide, look);
  const base = { kind: "shape" as const, ...slide, geometry: { preset: "rect" } };
  for (const fill of rest) root.ground.push({ ...base, fill });
  edgesOf(style, look).forEach((line, i) => {
    if (line) root.ground.push({ ...base, ...strip(slide, i, line.width), fill: line.color });
  });
  for (const part of texts.gather(flow(section, look), title)) {
    if (!Array.isArray(part)) {
      visit(part, look);
      continue;
    }
    const { body, at } = texts.box(part);
    root.items.push(finish({ kind: "shape", ...at, geometry: { preset: "rect" }, body }, part));
  }
  return { ground, items: stacked(root, look.above), size: [slide.w, slide.h] };
}

import type { Fonts } from "./fonts.js";
import { esc, head, webAddress, DRAWING, RELATIONS, type Parts } from "./parts.js";
import {
  isColor,
  isPlaced,
  type Body,
  type Box,
  type Cell,
  type Color,
  type Command,
  type Geometry,
  type Item,
  type Line,
  type Paint,
  type Paragraph,
  type Placed,
  type Run,
  type Shadow,
  type Shape,
} from "./scene.js";

export const names = `xmlns:a="${DRAWING}" xmlns:r="${RELATIONS}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
// PowerPoint calls a file damaged for one place that's no number, or further off than it can count.
const FAR = 2 ** 31 - 1;
/** A slide's pixels in PowerPoint's unit: 1,920 of them are 13⅓ inches. */
export const emu = (px: number) => Math.round(Math.max(-FAR, Math.min(FAR, px * 6350 || 0)));
/** Hundredths of a point. */
export const points = (px: number) => Math.round(px * 50 || 0);
const share = (n: number) => Math.round(n * 100000 || 0);

type Theme = { fonts: Fonts; heading: string; body: string; scheme: Map<string, string>; lang?: string };
/** Something that comes in or leaves at a click. */
type Step = { id: number; out: boolean; click: number; paragraph?: number; text: boolean; filled: boolean };

export function createShapes(parts: Parts, theme: Theme, slideOf: (href: string) => string | undefined) {
  const color = ({ hex, alpha }: Color) => {
    const [tag, value] = theme.scheme.has(hex) ? ["schemeClr", theme.scheme.get(hex)] : ["srgbClr", hex];
    return alpha < 0.999
      ? `<a:${tag} val="${value}"><a:alpha val="${share(alpha)}"/></a:${tag}>`
      : `<a:${tag} val="${value}"/>`;
  };
  function paint(fill: Paint): string {
    if (isColor(fill)) return `<a:solidFill>${color(fill)}</a:solidFill>`;
    // CSS writes a plain color as a gradient too, to lay it over a picture or keep it inside a border.
    const colors = fill.stops.map(([, c]) => color(c));
    if (new Set(colors).size === 1) return paint(fill.stops[0][1]);
    const stops = fill.stops.map(([at], i) => `<a:gs pos="${share(at)}">${colors[i]}</a:gs>`).join("");
    const [x, y] = (fill.center ?? [0.5, 0.5]).map(share);
    const way = fill.center
      ? `<a:path path="circle"><a:fillToRect l="${x}" t="${y}" r="${100000 - x}" b="${100000 - y}"/></a:path>`
      : `<a:lin ang="${Math.round((fill.angle ?? 0) * 60000) % 21600000}" scaled="0"/>`;
    return `<a:gradFill rotWithShape="1"><a:gsLst>${stops}</a:gsLst>${way}</a:gradFill>`;
  }
  const blip = (from: string, { picture, alpha = 1, gray }: Placed) =>
    parts.blip(
      from,
      picture,
      (alpha < 0.999 ? `<a:alphaModFix amt="${share(alpha)}"/>` : "") + (gray ? "<a:grayscl/>" : ""),
    );
  /** A picture that fills a shape, less what the shape doesn't show of it. */
  function picture(from: string, fill: Placed, shape: Box) {
    const { at } = fill;
    const part = (n: number, whole: number) => Math.max(0, share(n / whole));
    const crop = [
      ["l", part(shape.x - at.x, at.w)],
      ["t", part(shape.y - at.y, at.h)],
      ["r", part(at.x + at.w - shape.x - shape.w, at.w)],
      ["b", part(at.y + at.h - shape.y - shape.h, at.h)],
    ].filter(([, n]) => (n as number) > 20);
    return `${blip(from, fill)}<a:srcRect${crop.map(([side, n]) => ` ${side}="${n}"`).join("")}/><a:stretch><a:fillRect/></a:stretch>`;
  }
  const line = ({ width, color: c, dash, round, start, end }: Line, tag = "ln") =>
    `<a:${tag} w="${emu(width)}"${round ? ' cap="rnd"' : ""}><a:solidFill>${color(c)}</a:solidFill>${dash ? `<a:prstDash val="${dash}"/>` : ""}${round ? "<a:round/>" : '<a:miter lim="800000"/>'}${start ? '<a:headEnd type="triangle"/>' : ""}${end ? '<a:tailEnd type="triangle"/>' : ""}</a:${tag}>`;

  const drop = ({ x, y, blur, color: c }: Shadow) => {
    const way = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
    return `<a:outerShdw blurRad="${emu(blur)}" dist="${emu(Math.hypot(x, y))}" dir="${Math.round(way * 60000)}" algn="ctr" rotWithShape="0">${color(c)}</a:outerShdw>`;
  };

  function link(from: string, href?: string) {
    if (!href) return "";
    const slide = href[0] === "#" ? slideOf(href.slice(1)) : undefined;
    if (slide) return `<a:hlinkClick r:id="${parts.relate(from, "slide", slide)}" action="ppaction://hlinksldjump"/>`;
    const url = webAddress(href);
    return url ? `<a:hlinkClick r:id="${parts.relate(from, "hyperlink", url, true)}"/>` : "";
  }
  // PowerPoint colors a link as the theme says, unless this asks it to leave the text's own color.
  const kept = (xml: string) =>
    xml &&
    `${xml.slice(0, -2)}><a:extLst><a:ext uri="{A12FA001-AC4F-418D-AE19-62706E023703}"><ahyp:hlinkClr xmlns:ahyp="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor" val="tx"/></a:ext></a:extLst></a:hlinkClick>`;

  function font(name: string, title: boolean) {
    // One font for both is the theme's heading font in a title, and its body font anywhere else.
    if (name === theme.heading && (title || name !== theme.body)) return '<a:latin typeface="+mj-lt"/>';
    if (name === theme.body) return '<a:latin typeface="+mn-lt"/>';
    const family = { sans: 34, serif: 18, mono: 49 }[theme.fonts.kind(name)];
    const typeface = esc(name);
    return `<a:latin typeface="${typeface}" pitchFamily="${family}" charset="0"/><a:ea typeface="${typeface}"/><a:cs typeface="${typeface}"/>`;
  }
  function look(from: string, run: Run, title: boolean, tag = "rPr") {
    const attributes = [
      theme.lang && ["lang", theme.lang],
      ["sz", Math.min(400000, Math.max(100, points(run.size)))],
      run.bold ? ["b", 1] : ["b", 0],
      run.italic && ["i", 1],
      run.underline && ["u", "sng"],
      run.strike && ["strike", "sngStrike"],
      run.caps && ["cap", "all"],
      Math.abs(run.spacing) > 0.05 && ["spc", points(run.spacing)],
      run.raise && ["baseline", run.raise * 1000],
    ].filter((each): each is [string, string | number] => !!each);
    return `<a:${tag}${attributes.map(([name, value]) => ` ${name}="${value}"`).join("")}>${paint(run.color)}${run.shadow ? `<a:effectLst>${drop(run.shadow)}</a:effectLst>` : ""}${run.mark ? `<a:highlight>${color(run.mark)}</a:highlight>` : ""}${font(run.font, title)}${kept(link(from, run.href))}</a:${tag}>`;
  }
  function paragraph(from: string, p: Paragraph, title = false) {
    const { bullet: b } = p;
    const mark = b
      ? `<a:buClr>${color({ ...b.color, alpha: 1 })}</a:buClr>${b.font ? `<a:buFont typeface="${esc(b.font)}"/>` : b.text ? '<a:buFont typeface="Arial"/>' : ""}${b.number ? `<a:buAutoNum type="${b.number}"${b.start && b.start > 1 ? ` startAt="${b.start}"` : ""}/>` : `<a:buChar char="${esc(b.text || "•")}"/>`}`
      : "<a:buNone/>";
    const attributes = `marL="${emu(p.left)}" indent="${emu(p.indent)}" algn="${p.align}"${p.level ? ` lvl="${p.level}"` : ""}${p.tab ? ` defTabSz="${emu(p.tab)}"` : ""}${p.rtl ? ' rtl="1"' : ""}`;
    const spacing = Math.abs(p.spacing - 1) > 0.01 ? `<a:lnSpc><a:spcPct val="${share(p.spacing)}"/></a:lnSpc>` : "";
    const before = `<a:spcBef><a:spcPts val="${Math.min(158400, points(p.before))}"/></a:spcBef>`;
    const runs = p.runs.map((run) =>
      run.text
        .split("\n")
        .map((text) => {
          const words = text && `${look(from, run, title)}<a:t>${esc(text)}</a:t>`;
          if (!words) return "";
          return run.number
            ? `<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum">${words}</a:fld>`
            : `<a:r>${words}</a:r>`;
        })
        .join(`<a:br>${look(from, run, title)}</a:br>`),
    );
    const last = p.runs.at(-1);
    return `<a:p><a:pPr ${attributes}>${spacing}${before}${mark}</a:pPr>${runs.join("")}${last ? look(from, { ...last, href: undefined }, title, "endParaRPr") : ""}</a:p>`;
  }
  const inner = ({ insets, anchor, wrap, upright }: Body) => {
    const [l, t, r, b] = insets.map(emu);
    return `<a:bodyPr${upright ? ` vert="${upright}"` : ""} wrap="${wrap ? "square" : "none"}" lIns="${l}" tIns="${t}" rIns="${r}" bIns="${b}" rtlCol="0" anchor="${anchor}">`;
  };
  const text = (from: string, body: Body, grows: boolean, title = false) =>
    `<p:txBody>${inner(body)}${grows ? "<a:spAutoFit/>" : "<a:noAutofit/>"}</a:bodyPr><a:lstStyle/>${body.paragraphs.map((p) => paragraph(from, p, title)).join("")}</p:txBody>`;

  function geometry(shape: Geometry, { x, y, w, h }: Box) {
    if (!("path" in shape)) {
      const { preset, adjust = [] } = shape;
      const names = adjust.length > 1 || preset === "frame" ? ["adj1", "adj2"] : ["adj"];
      const limits = preset === "roundRect" ? 0.5 : 10;
      return `<a:prstGeom prst="${preset}"><a:avLst>${adjust.map((n, i) => `<a:gd name="${names[i]}" fmla="val ${share(Math.min(limits, n))}"/>`).join("")}</a:avLst></a:prstGeom>`;
    }
    const spot = (px: number, py: number) =>
      `<a:pt x="${Math.round((px - x) * 100)}" y="${Math.round((py - y) * 100)}"/>`;
    const step = (c: Command) => {
      if (c[0] === "Z") return "<a:close/>";
      if (c[0] === "C") return `<a:cubicBezTo>${spot(c[1], c[2])}${spot(c[3], c[4])}${spot(c[5], c[6])}</a:cubicBezTo>`;
      return c[0] === "M" ? `<a:moveTo>${spot(c[1], c[2])}</a:moveTo>` : `<a:lnTo>${spot(c[1], c[2])}</a:lnTo>`;
    };
    return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${Math.round(w * 100)}" h="${Math.round(h * 100)}">${shape.path.map(step).join("")}</a:path></a:pathLst></a:custGeom>`;
  }
  const spot = ({ x, y, w, h }: Box) =>
    `<a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${Math.max(0, emu(w))}" cy="${Math.max(0, emu(h))}"/>`;
  const turned = (item: Item) => (item.turn ? ` rot="${Math.round((((item.turn % 360) + 360) % 360) * 60000)}"` : "");

  /** Everything on a slide, and what of it comes and goes at a click. */
  function write(from: string, items: Item[], follows: boolean) {
    const steps: Step[] = [];
    let serial = 1;
    const start = (item: Item, kind: string) => {
      const id = ++serial;
      const name = follows && item.id ? "!!" + item.id : `${item.name ?? kind} ${id - 1}`;
      const plain =
        item.alt === "" &&
        '<a:extLst><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst>';
      const inside = link(from, item.href) + (plain || "");
      const open = `<p:cNvPr id="${id}" name="${esc(name)}"${item.alt ? ` descr="${esc(item.alt)}"` : ""}`;
      return { id, nv: inside ? `${open}>${inside}</p:cNvPr>` : `${open}/>` };
    };
    const time = (id: number, item: Item, shape?: Shape) => {
      const about = { id, text: !!shape?.body, filled: !!(shape && (shape.fill || shape.line)) };
      if (item.enter) steps.push({ ...about, out: false, click: item.enter });
      if (item.leave) steps.push({ ...about, out: true, click: item.leave });
      shape?.body?.paragraphs.forEach((p, paragraph) => {
        if (p.enter) steps.push({ ...about, out: false, click: p.enter, paragraph });
        if (p.leave) steps.push({ ...about, out: true, click: p.leave, paragraph });
      });
    };
    function draw(item: Item): string {
      if (item.kind === "group") {
        const { id, nv } = start(item, "Group");
        time(id, item);
        const { x, y, w, h } = item;
        const child = `<a:chOff x="${emu(x)}" y="${emu(y)}"/><a:chExt cx="${emu(w)}" cy="${emu(h)}"/>`;
        return `<p:grpSp><p:nvGrpSpPr>${nv}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm${turned(item)}>${spot(item)}${child}</a:xfrm></p:grpSpPr>${item.items.map(draw).join("")}</p:grpSp>`;
      }
      if (item.kind === "line") {
        const { id, nv } = start(item, "Line");
        time(id, item);
        const [a, b] = [item.from, item.to];
        const flips = (b[0] < a[0] ? ' flipH="1"' : "") + (b[1] < a[1] ? ' flipV="1"' : "");
        return `<p:cxnSp><p:nvCxnSpPr>${nv}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm${turned(item)}${flips}>${spot(item)}</a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom>${line(item.line)}</p:spPr></p:cxnSp>`;
      }
      if (item.kind === "table") {
        const { id, nv } = start(item, "Table");
        time(id, item);
        const row = (h: number, y: number) =>
          `<a:tr h="${emu(h)}">${item.cells[y].map((c, x) => cell(from, c, item.cells, x, y)).join("")}</a:tr>`;
        return [
          `<p:graphicFrame><p:nvGraphicFramePr>${nv}<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr>`,
          `<p:nvPr/></p:nvGraphicFramePr><p:xfrm>${spot(item)}</p:xfrm>`,
          '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/>',
          `<a:tblGrid>${item.columns.map((w) => `<a:gridCol w="${emu(w)}"/>`).join("")}</a:tblGrid>`,
          ...item.rows.map(row),
          "</a:tbl></a:graphicData></a:graphic></p:graphicFrame>",
        ].join("");
      }
      const { fill, body, soft, shadow } = item;
      const effects = (shadow ? drop(shadow) : "") + (soft ? `<a:softEdge rad="${emu(soft)}"/>` : "");
      const frame = `<a:xfrm${turned(item)}>${spot(item)}</a:xfrm>${geometry(item.geometry, item)}`;
      const rest = (item.line ? line(item.line) : "") + (effects ? `<a:effectLst>${effects}</a:effectLst>` : "");
      if (fill && isPlaced(fill) && !body) {
        const { id, nv } = start(item, "Picture");
        time(id, item);
        return `<p:pic><p:nvPicPr>${nv}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill>${picture(from, fill, item)}</p:blipFill><p:spPr>${frame}${rest}</p:spPr></p:pic>`;
      }
      const box = body && !fill && !item.line;
      const { id, nv } = start(item, item.title ? "Title" : box ? "Text" : "Shape");
      time(id, item, item);
      const inside = fill
        ? isPlaced(fill)
          ? `<a:blipFill>${picture(from, fill, item)}</a:blipFill>`
          : paint(fill)
        : "<a:noFill/>";
      return `<p:sp><p:nvSpPr>${nv}<p:cNvSpPr${box && !item.title ? ' txBox="1"' : ""}/><p:nvPr>${item.title ? '<p:ph type="title"/>' : ""}</p:nvPr></p:nvSpPr><p:spPr>${frame}${inside}${rest}</p:spPr>${body ? text(from, body, !!box && !body.upright && body.wrap, !!item.title) : ""}</p:sp>`;
    }
    return { xml: items.map(draw).join(""), steps };
  }
  function cell(from: string, c: Cell | "across" | "down" | "both", all: (Cell | string)[][], x: number, y: number) {
    // What no one sees takes no room: some programs make a row as high as the words of a covered cell.
    const empty = '<a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr sz="100"/></a:p></a:txBody>';
    if (typeof c === "string") {
      // One covered from the left still says how many rows it's part of, and one from above how many columns.
      const merged = (c !== "down" ? ' hMerge="1"' : "") + (c !== "across" ? ' vMerge="1"' : "");
      const { across, down, edges, fill } = lead(all, x, y);
      const span = c === "down" ? spans(across, 1) : c === "across" ? spans(1, down) : "";
      const own = [c === "down" ? edges[0] : undefined, edges[1], c === "across" ? edges[2] : undefined, edges[3]];
      return `<a:tc${span}${merged}>${empty}<a:tcPr marT="0" marB="0">${sides(own)}${fill ? paint(fill) : "<a:noFill/>"}</a:tcPr></a:tc>`;
    }
    const { insets, anchor, paragraphs } = c.body;
    const [l, t, r, b] = insets.map(emu);
    const words = paragraphs.map((p) => paragraph(from, p)).join("");
    return `<a:tc${spans(c.across, c.down)}>${words ? `<a:txBody><a:bodyPr/><a:lstStyle/>${words}</a:txBody>` : empty}<a:tcPr marL="${l}" marR="${r}" marT="${t}" marB="${b}" anchor="${anchor}">${sides(c.edges)}${c.fill ? paint(c.fill) : "<a:noFill/>"}</a:tcPr></a:tc>`;
  }
  const spans = (across: number, down: number) =>
    (across > 1 ? ` gridSpan="${across}"` : "") + (down > 1 ? ` rowSpan="${down}"` : "");
  /** A side without a line says so: some programs draw one there otherwise. */
  const sides = (edges: (Line | undefined)[]) =>
    ["lnL", "lnR", "lnT", "lnB"]
      .map((tag, i) => (edges[i] ? line(edges[i], tag) : `<a:${tag} w="0"><a:noFill/></a:${tag}>`))
      .join("");
  /** The cell that a covered one is part of. */
  function lead(all: (Cell | string)[][], x: number, y: number): Cell {
    const at = all[y][x];
    if (typeof at !== "string") return at;
    return lead(all, at === "down" ? x : x - 1, at === "across" ? y : y - 1);
  }

  /** What's behind a slide. A picture there isn't cropped: it reaches past the edges, or stops short of them. */
  function ground(from: string, fill: Paint | Placed, { w, h }: Box) {
    if (!isPlaced(fill)) return `<p:bg><p:bgPr>${paint(fill)}<a:effectLst/></p:bgPr></p:bg>`;
    const { x, y, w: wide, h: high } = fill.at;
    const offsets = [
      ["l", x / w],
      ["t", y / h],
      ["r", 1 - (x + wide) / w],
      ["b", 1 - (y + high) / h],
    ] as const;
    const said = offsets.map(([side, n]) => (Math.abs(n) > 0.0002 ? ` ${side}="${share(n)}"` : "")).join("");
    const inside = `${blip(from, fill)}<a:srcRect/><a:stretch><a:fillRect${said}/></a:stretch>`;
    return `<p:bg><p:bgPr><a:blipFill>${inside}</a:blipFill><a:effectLst/></p:bgPr></p:bg>`;
  }
  return { write, ground, look, color };
}
export type Shapes = ReturnType<typeof createShapes>;

/** Clicks as PowerPoint keeps them: what was hidden fades in, what's to go fades out. */
export function timing(steps: Step[]) {
  if (!steps.length) return "";
  let serial = 2;
  const wait = (delay: string | number) => `<p:stCondLst><p:cond delay="${delay}"/></p:stCondLst>`;
  // A shape that comes and goes has two lists of effects, told apart by a number.
  const group = ({ out, id }: Step) => (out && steps.some((other) => other.id === id && !other.out) ? 1 : 0);
  const effect = (step: Step, first: boolean) => {
    const { id, out, paragraph, text, filled } = step;
    const target = `<p:tgtEl><p:spTgt spid="${id}"${paragraph === undefined ? "/>" : `><p:txEl><p:pRg st="${paragraph}" end="${paragraph}"/></p:txEl></p:spTgt>`}</p:tgtEl>`;
    const own = text || filled ? ` grpId="${group(step)}"` : "";
    const set = (delay: number, to: string) =>
      `<p:set><p:cBhvr><p:cTn id="${++serial}" dur="1" fill="hold">${wait(delay)}</p:cTn>${target}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${to}"/></p:to></p:set>`;
    const fade = () =>
      `<p:animEffect transition="${out ? "out" : "in"}" filter="fade"><p:cBhvr><p:cTn id="${++serial}" dur="${out ? 400 : 500}"/>${target}</p:cBhvr></p:animEffect>`;
    const id2 = ++serial;
    const inside = out ? fade() + set(399, "hidden") : set(0, "visible") + fade();
    return `<p:par><p:cTn id="${id2}" presetID="10" presetClass="${out ? "exit" : "entr"}" presetSubtype="0" fill="hold"${own} nodeType="${first ? "clickEffect" : "withEffect"}">${wait(0)}<p:childTnLst>${inside}</p:childTnLst></p:cTn></p:par>`;
  };
  const clicks = [...new Set(steps.map((step) => step.click))].sort((a, b) => a - b);
  const sequence = clicks.map((click) => {
    const [outer, middle] = [++serial, ++serial];
    const inside = steps.filter((step) => step.click === click).map((step, i) => effect(step, !i));
    return `<p:par><p:cTn id="${outer}" fill="hold">${wait("indefinite")}<p:childTnLst><p:par><p:cTn id="${middle}" fill="hold">${wait(0)}<p:childTnLst>${inside.join("")}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`;
  });
  const builds = new Map<string, string>();
  for (const step of steps) {
    if (!step.text && !step.filled) continue;
    const kind = step.paragraph === undefined ? (step.filled ? ' animBg="1"' : "") : ' build="p"';
    builds.set(`${step.id} ${group(step)}`, `<p:bldP spid="${step.id}" grpId="${group(step)}"${kind}/>`);
  }
  const page = (event: string) => `<p:cond evt="${event}" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond>`;
  return [
    '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>',
    '<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>',
    ...sequence,
    `</p:childTnLst></p:cTn><p:prevCondLst>${page("onPrev")}</p:prevCondLst><p:nextCondLst>${page("onNext")}</p:nextCondLst>`,
    "</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>",
    builds.size ? `<p:bldLst>${[...builds.values()].join("")}</p:bldLst>` : "",
    "</p:timing>",
  ].join("");
}
export const part = (name: string, inside: string, attributes = "") =>
  `${head}<p:${name} ${names}${attributes}>${inside}</p:${name}>`;

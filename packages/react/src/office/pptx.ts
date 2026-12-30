import { designStyles } from "../design.js";
import { jsonObject, text } from "../files.js";
import type { Files, Host } from "../registry.js";
import { deckFaces, openSlide, readDeck, slideOrder } from "../slides.js";
import { px } from "./css.js";
import { createFonts } from "./fonts.js";
import { isPatterned, measure, picturesOf, type Ready } from "./measure.js";
import { fileName, lostList, type ExportOptions, type OfficeFile } from "./output.js";
import { createPage, type Embed } from "./page.js";
import { createParts, describe, esc, theme, type ThemeColors } from "./parts.js";
import { dataUrl, readPicture, type Picture } from "./pictures.js";
import { isColor, isPlaced, type Color, type Item, type Run, type Scene } from "./scene.js";
import { createShapes, emu, part, points, timing } from "./shapes.js";
import { partsOf } from "./vector.js";

export type { DrawnBlock, ExportOptions, Lost, OfficeFile } from "./output.js";

type Drawn = { id: string; scene: Scene; notes: string; transition?: string; hidden: boolean };

/**
 * A deck as a PowerPoint file. Its text, shapes, tables and drawings are PowerPoint's own, to be edited there. Slides are
 * laid out by a browser, so this runs in a page.
 */
export async function deckToPptx(files: Files, options: ExportOptions = {}): Promise<OfficeFile> {
  if (files["deck.json"] === undefined) throw Error("A deck has a deck.json.");
  if (typeof document === "undefined") throw Error("A deck is measured in a page: call this in a browser.");
  const deck = readDeck(files["deck.json"]);
  const lost = lostList();
  const host: Host = { assetUrl: options.assetUrl };
  const design = designStyles(files, host);
  const faces = [...deckFaces(deck, files, host), ...design.faces];
  const fonts = createFonts(faces.map((face) => face.family));
  const read = new Map<string, Promise<Picture | undefined>>();
  const load = (url: string) => {
    if (!read.has(url)) read.set(url, readPicture(url));
    return read.get(url)!;
  };
  const named = (url: string) => {
    const path = Object.keys(files).find((path) => files[path] === url || options.assetUrl?.(path) === url);
    return path ?? (url.startsWith("data:") ? "a picture" : url.split(/[?#]/)[0]);
  };

  const page = createPage(deck, files, host, faces, design.css, fonts, lost.add);
  const drawn: Drawn[] = [];
  try {
    for (const id of slideOrder(deck, files)) {
      const slide = openSlide(id, files);
      if (!slide) continue;
      const { section, embeds } = await page.draw(slide, drawn.length + 1);
      const ready = await prepare(section, embeds);
      const scene = measure(section as HTMLElement, ready, (url) => lost.add("picture", named(url)));
      const { attribs } = slide.section;
      drawn.push({
        id,
        scene,
        notes: slide.notes,
        transition: attribs["data-transition"],
        hidden: "hidden" in attribs,
      });
    }
  } finally {
    page.close();
  }

  /** Reads what a slide shows that isn't shapes or text. */
  async function prepare(section: Element, embeds: Embed[]): Promise<Ready> {
    const ready: Ready = { pictures: new Map(), painted: new Map(), embeds: [] };
    for (const el of [section, ...section.querySelectorAll<HTMLElement>("*")]) {
      const style = getComputedStyle(el);
      for (const url of picturesOf(el, style)) {
        const picture = await load(url);
        if (picture) ready.pictures.set(url, picture);
      }
      const { width, height } = el.getBoundingClientRect();
      const svg = el.localName === "svg" && partsOf(el) > 400;
      if (!width || !height || !(svg || isPatterned(style))) continue;
      const inside = svg
        ? copy(el)
        : `<div xmlns="http://www.w3.org/1999/xhtml" style="${esc(await patternOf(style))}"></div>`;
      const picture = await readPicture(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${inside}</foreignObject></svg>`,
      );
      // Office can't draw this drawing itself, only the picture of it.
      if (picture) ready.painted.set(el, { ...picture, svg: undefined });
    }
    for (const [i, { html, title }] of embeds.entries()) {
      const picture = await options.drawBlock?.("embed", html);
      ready.embeds.push((picture ? await readPicture(picture) : undefined) ?? (title || "Live part"));
      lost.add("live", title || `Live part ${i + 1}`);
    }
    return ready;
  }
  /** A box's background as the CSS of a drawing, which can't ask for any file. */
  async function patternOf(style: CSSStyleDeclaration) {
    const names = ["image", "size", "position", "repeat", "origin", "clip"];
    const all = ["background-color", ...["background-", "mask-"].flatMap((of) => names.map((name) => of + name))];
    let said = "width:100%;height:100%;" + all.map((name) => `${name}:${style.getPropertyValue(name)}`).join(";");
    for (const [whole, url] of said.matchAll(/url\("(?!data:)(.*?)"\)/g)) {
      const picture = await load(url);
      said = said.replace(whole, picture ? `url("${dataUrl(picture)}")` : "none");
    }
    return said;
  }

  const look = looks(drawn, deck.width);
  const brought = new Set(faces.filter((face) => face.url).map((face) => face.family));
  for (const name of look.fonts) if (brought.has(name) || isWebFont(name)) lost.add("font", name);
  let lang = "";
  try {
    lang = Intl.getCanonicalLocales(text(jsonObject(files["relic.json"] ?? "{}").lang).replace(/_/g, "-"))[0] ?? "";
  } catch {}

  const parts = createParts();
  const path = (i: number) => `ppt/slides/slide${i + 1}.xml`;
  const slideOf = (name: string) => {
    const at = drawn.findIndex(({ id }) => id === name);
    const number = Number(/^(?:slide-?)?(\d+)$/.exec(name)?.[1]) - 1;
    return at >= 0 ? path(at) : drawn[number] ? path(number) : undefined;
  };
  const shapes = createShapes(
    parts,
    { fonts, heading: look.heading, body: look.body, scheme: look.scheme, lang },
    slideOf,
  );
  const MAIN = "ppt/presentation.xml";
  const MASTER = "ppt/slideMasters/slideMaster1.xml";
  const whole = { x: 0, y: 0, w: deck.width, h: 1080 };
  const size = `cx="${emu(deck.width)}" cy="${emu(1080)}"`;
  const add = (path: string, type: string, xml: string) => parts.add(path, "presentationml." + type, xml);
  const tree = (inside: string) =>
    `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${inside}</p:spTree>`;
  const own = "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>";

  parts.relate("", "officeDocument", MAIN);
  const master = parts.relate(MAIN, "slideMaster", MASTER);
  const layouts = [
    ["Title and Content", "obj", look.titleBox + look.bodyBox],
    ["Title Only", "titleOnly", look.titleBox],
    ["Blank", "blank", ""],
  ].map(([name, type, inside], i) => {
    const layout = `ppt/slideLayouts/slideLayout${i + 1}.xml`;
    add(
      layout,
      "slideLayout",
      part("sldLayout", `<p:cSld name="${name}">${tree(inside)}</p:cSld>${own}`, ` type="${type}" preserve="1"`),
    );
    parts.relate(layout, "slideMaster", MASTER);
    parts.relate(MASTER, "slideLayout", layout);
    return layout;
  });

  drawn.forEach(({ scene, notes, transition, hidden }, i) => {
    const at = path(i);
    const titled = scene.items.some((item) => item.kind === "shape" && item.title);
    parts.relate(at, "slideLayout", layouts[titled ? 1 : 2]);
    const follows = [transition, drawn[i + 1]?.transition].some((name) => /^(?:magic|morph)$/.test(name ?? ""));
    const { xml, steps } = shapes.write(at, scene.items, follows);
    const ground =
      scene.ground && same(scene.ground, look.ground) ? "" : scene.ground && shapes.ground(at, scene.ground, whole);
    add(
      at,
      "slide",
      part(
        "sld",
        `<p:cSld>${ground ?? ""}${tree(xml)}</p:cSld>${own}${enter(transition)}${timing(steps)}`,
        hidden ? ' show="0"' : "",
      ),
    );
    if (notes.trim()) {
      const note = `ppt/notesSlides/notesSlide${i + 1}.xml`;
      const lines = notes
        .trim()
        .split(/\n+/)
        .map((line) => line.trim());
      const words = lines
        .map((line) => `<a:p><a:r><a:rPr${lang ? ` lang="${lang}"` : ""}/><a:t>${esc(line)}</a:t></a:r></a:p>`)
        .join("");
      const inside = noteShape(2, "Slide Image", 'type="sldImg"') + noteShape(3, "Notes", 'type="body" idx="1"', words);
      add(note, "notesSlide", part("notes", `<p:cSld>${tree(inside)}</p:cSld>${own}`));
      parts.relate(note, "notesMaster", NOTES);
      parts.relate(note, "slide", at);
      parts.relate(at, "notesSlide", note);
    }
  });

  const styles = look.styles(shapes.color);
  add(
    MASTER,
    "slideMaster",
    part(
      "sldMaster",
      `<p:cSld>${shapes.ground(MASTER, look.ground, whole)}${tree(look.titleBox + look.bodyBox)}</p:cSld>${look.map}<p:sldLayoutIdLst>${layouts.map((layout, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="${parts.relate(MASTER, "slideLayout", layout)}"/>`).join("")}</p:sldLayoutIdLst>${styles.master}`,
    ),
  );
  const hues = theme({ heading: look.heading, body: look.body }, look.colors);
  parts.add("ppt/theme/theme1.xml", "theme", hues);
  parts.relate(MASTER, "theme", "ppt/theme/theme1.xml");
  const noted = drawn.some(({ notes }) => notes.trim());
  const notesId = noted ? parts.relate(MAIN, "notesMaster", NOTES) : "";
  if (noted) {
    const inside =
      noteShape(2, "Slide Image", 'type="sldImg" idx="2"', undefined, [
        685800,
        1143000,
        5486400,
        Math.round((5486400 * 1080) / deck.width),
      ]) +
      noteShape(
        3,
        "Notes",
        'type="body" sz="quarter" idx="3"',
        "<a:p><a:r><a:rPr/><a:t>Notes</a:t></a:r></a:p>",
        [685800, 4400550, 5486400, 3600450],
      );
    add(
      NOTES,
      "notesMaster",
      part("notesMaster", `<p:cSld>${WHITE}${tree(inside)}</p:cSld>${clrMap(false)}<p:notesStyle/>`),
    );
    parts.add("ppt/theme/theme2.xml", "theme", theme({ heading: "Arial", body: "Arial" }, plainColors));
    parts.relate(NOTES, "theme", "ppt/theme/theme2.xml");
  }
  const list = drawn
    .map((_, i) => `<p:sldId id="${256 + i}" r:id="${parts.relate(MAIN, "slide", path(i))}"/>`)
    .join("");
  add(
    MAIN,
    "presentation.main",
    part(
      "presentation",
      `<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${master}"/></p:sldMasterIdLst>${noted ? `<p:notesMasterIdLst><p:notesMasterId r:id="${notesId}"/></p:notesMasterIdLst>` : ""}${list && `<p:sldIdLst>${list}</p:sldIdLst>`}<p:sldSz ${size}/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle>${styles.others}</p:defaultTextStyle>`,
    ),
  );
  parts.relate(MAIN, "theme", "ppt/theme/theme1.xml");
  describe(parts, deck.title, lang);
  return {
    name: fileName(deck.title, ".pptx"),
    type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    bytes: await parts.save(),
    lost: lost.all(),
  };
}

const NOTES = "ppt/notesMasters/notesMaster1.xml";
const WHITE = '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>';
const same = (a: object, b: object) => a === b || JSON.stringify(a) === JSON.stringify(b);
const isWebFont = (name: string) => [...document.fonts].some((face) => face.family.replace(/["']/g, "") === name);

function noteShape(id: number, name: string, place: string, words?: string, at?: number[]) {
  const frame = at
    ? `<a:xfrm><a:off x="${at[0]}" y="${at[1]}"/><a:ext cx="${at[2]}" cy="${at[3]}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
    : "";
  const locks =
    words === undefined
      ? '<p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr>'
      : '<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>';
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/>${locks}<p:nvPr><p:ph ${place}/></p:nvPr></p:nvSpPr><p:spPr>${frame}</p:spPr>${words === undefined ? "" : `<p:txBody><a:bodyPr/><a:lstStyle/>${words}</p:txBody>`}</p:sp>`;
}

/** How a slide comes in. PowerPoint's Morph moves what has the same name on both slides. */
function enter(name?: string) {
  if (!name || name === "none") return "";
  if (/^(?:magic|morph)$/.test(name))
    return '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" Requires="p159"><p:transition spd="slow"><p159:morph option="byObject"/></p:transition></mc:Choice><mc:Fallback><p:transition spd="slow"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>';
  const kinds: Record<string, string> = {
    push: '<p:push dir="l"/>',
    slide: '<p:push dir="l"/>',
    wipe: '<p:wipe dir="l"/>',
    cover: '<p:cover dir="l"/>',
    zoom: "<p:zoom/>",
    dissolve: "<p:dissolve/>",
  };
  return `<p:transition spd="med">${kinds[name] ?? "<p:fade/>"}</p:transition>`;
}

/** A drawing that looks the same without the page's rules. */
function copy(svg: Element) {
  const clone = svg.cloneNode(true) as SVGElement;
  const all = [svg, ...svg.querySelectorAll("*")];
  [clone, ...clone.querySelectorAll<SVGElement>("*")].forEach((el, i) => {
    const style = getComputedStyle(all[i]);
    for (const name of [
      "fill",
      "stroke",
      "stroke-width",
      "stroke-dasharray",
      "opacity",
      "fill-opacity",
      "font-family",
      "font-size",
      "font-weight",
      "text-anchor",
    ])
      el.style.setProperty(name, style.getPropertyValue(name));
  });
  const { width, height } = svg.getBoundingClientRect();
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  return new XMLSerializer().serializeToString(clone);
}

const plainColors: ThemeColors = {
  dk1: "172329",
  lt1: "FFFFFF",
  dk2: "44546A",
  lt2: "EFF5F3",
  accent1: "146657",
  accent2: "2358A7",
  accent3: "A74932",
  accent4: "7444AB",
  accent5: "B07A12",
  accent6: "A43836",
  hlink: "146657",
  folHlink: "5B6B66",
};
const clrMap = (dark: boolean) => {
  const [bg, tx] = dark ? ["dk", "lt"] : ["lt", "dk"];
  return `<p:clrMap bg1="${bg}1" tx1="${tx}1" bg2="${bg}2" tx2="${tx}2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`;
};

/** What the slides have in common, for the theme and the layouts that a new slide starts from. */
function looks(drawn: Drawn[], width: number) {
  const add = (to: Map<string, number>, key: string, by: number) => to.set(key, (to.get(key) ?? 0) + by);
  const words = new Map<string, number>();
  const areas = new Map<string, number>();
  const grounds = new Map<string, number>();
  const families = [new Map<string, number>(), new Map<string, number>()];
  const titles = new Map<string, number>();
  const bodies = new Map<string, number>();
  const fonts = new Set<string>();
  const titled: { item: Item; run: Run }[] = [];
  const count = (run: Run, title: boolean) => {
    fonts.add(run.font);
    add(families[title ? 0 : 1], run.font, run.text.length);
    if (isColor(run.color)) add(words, run.color.hex, run.text.length);
    if (!title) add(bodies, String(run.size), run.text.length);
  };
  const visit = (item: Item) => {
    if (item.kind === "group") item.items.forEach(visit);
    if (item.kind === "line") add(areas, item.line.color.hex, item.line.width * Math.hypot(item.w, item.h));
    if (item.kind === "table")
      for (const cell of item.cells.flat())
        if (typeof cell !== "string") for (const p of cell.body.paragraphs) for (const run of p.runs) count(run, false);
    if (item.kind !== "shape") return;
    if (item.fill && isColor(item.fill)) add(areas, item.fill.hex, item.w * item.h);
    for (const p of item.body?.paragraphs ?? []) for (const run of p.runs) count(run, !!item.title);
    const run = item.title && item.body?.paragraphs[0]?.runs[0];
    if (run) {
      titled.push({ item, run });
      add(titles, String(run.size), 1);
    }
  };
  for (const { scene } of drawn) {
    scene.items.forEach(visit);
    if (scene.ground) add(grounds, JSON.stringify(isPlaced(scene.ground) ? null : scene.ground), 1);
  }
  const ranked = (map: Map<string, number>) => [...map].sort((a, b) => b[1] - a[1]).map(([key]) => key);
  const channel = (hex: string) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const light = (hex: string) => channel(hex).reduce((sum, n, i) => sum + n * [0.3, 0.59, 0.11][i], 0);
  const vivid = (hex: string) => Math.max(...channel(hex)) - Math.min(...channel(hex)) > 0.18;

  const ground: Exclude<Scene["ground"], undefined> = JSON.parse(
    ranked(grounds).find((key) => key !== "null") ?? '{"hex":"FFFFFF","alpha":1}',
  );
  const back = isPlaced(ground) ? "FFFFFF" : isColor(ground) ? ground.hex : ground.stops[0][1].hex;
  const inks = ranked(words);
  const ink = inks.find((hex) => Math.abs(light(hex) - light(back)) > 0.4) ?? (light(back) > 0.5 ? "172329" : "FFFFFF");
  const dark = light(ink) > light(back);
  const others = [...new Set([...ranked(areas), ...inks])].filter((hex) => hex !== back && hex !== ink);
  const quiet = others.filter((hex) => !vivid(hex));
  const bright = others.filter(vivid);
  const colors: ThemeColors = { ...plainColors, dk1: dark ? back : ink, lt1: dark ? ink : back };
  colors.dk2 = quiet.find((hex) => light(hex) < 0.5) ?? bright.find((hex) => light(hex) < 0.25) ?? colors.dk1;
  colors.lt2 = quiet.find((hex) => light(hex) >= 0.5) ?? colors.lt1;
  bright.slice(0, 6).forEach((hex, i) => (colors[`accent${i + 1}` as keyof ThemeColors] = hex));
  colors.hlink = colors.accent1;
  const [bg, tx] = dark ? ["dk", "lt"] : ["lt", "dk"];
  const scheme = new Map(
    [
      ["accent6", colors.accent6],
      ["accent5", colors.accent5],
      ["accent4", colors.accent4],
      ["accent3", colors.accent3],
      ["accent2", colors.accent2],
      ["accent1", colors.accent1],
      ["tx2", colors[`${tx}2` as "dk2"]],
      ["bg2", colors[`${bg}2` as "dk2"]],
      ["tx1", ink],
      ["bg1", back],
    ].map(([name, hex]) => [hex, name]),
  );

  const body = ranked(families[1])[0] ?? ranked(families[0])[0] ?? "Arial";
  const heading = ranked(families[0])[0] ?? body;
  const often = ranked(titles)[0];
  const typical = titled.find(({ run }) => String(run.size) === often);
  const titleAt = typical?.item ?? { x: 120, y: 90, w: width - 240, h: 120 };
  const titleSize = px(often ?? "72");
  const bodySize = Math.min(48, Math.max(24, px(ranked(bodies)[0] ?? "36")));
  const top = titleAt.y + Math.max(titleAt.h, titleSize * 1.2) + 48;
  const frame = (x: number, y: number, w: number, h: number) =>
    `<p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>`;
  const holder = (id: number, name: string, type: string, at: string, words: string, anchor: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${type}/></p:nvPr></p:nvSpPr>${at}<p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr/><a:t>${words}</a:t></a:r></a:p></p:txBody></p:sp>`;
  const styles = (color: (c: Color) => string) => {
    const run = typical?.run;
    const paint = (c: Color) => `<a:solidFill>${color(c)}</a:solidFill>`;
    const plain = { hex: ink, alpha: 1 };
    const titleColor = run && isColor(run.color) ? run.color : plain;
    const inset = 0.9 * bodySize;
    const words = (size: number) =>
      `<a:defRPr sz="${points(size)}">${paint(plain)}<a:latin typeface="+mn-lt"/></a:defRPr>`;
    const level = (n: number) =>
      `<a:lvl${n}pPr marL="${emu(inset * n)}" indent="${emu(-inset)}" algn="l"><a:spcBef><a:spcPts val="${points(bodySize * 0.45)}"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/>${words(bodySize * (n > 1 ? 0.85 : 1))}</a:lvl${n}pPr>`;
    // Any other text, each level of a list further in than the one it's in.
    const others = Array.from(
      { length: 9 },
      (_, n) => `<a:lvl${n + 1}pPr marL="${emu(inset * n)}" algn="l">${words(bodySize)}</a:lvl${n + 1}pPr>`,
    ).join("");
    const align = (typical?.item.kind === "shape" && typical.item.body?.paragraphs[0].align) || "l";
    const master = [
      `<p:txStyles><p:titleStyle><a:lvl1pPr algn="${align}"><a:buNone/>`,
      `<a:defRPr sz="${points(titleSize)}" b="${run?.bold === false ? 0 : 1}">${paint(titleColor)}<a:latin typeface="+mj-lt"/></a:defRPr>`,
      `</a:lvl1pPr></p:titleStyle><p:bodyStyle>${[1, 2, 3, 4, 5].map(level).join("")}</p:bodyStyle><p:otherStyle>${others}</p:otherStyle></p:txStyles>`,
    ].join("");
    return { master, others };
  };
  return {
    colors,
    scheme,
    heading,
    body,
    fonts,
    ground,
    map: clrMap(dark),
    styles,
    titleBox: holder(
      2,
      "Title",
      'type="title"',
      frame(titleAt.x, titleAt.y, titleAt.w, Math.max(titleAt.h, titleSize * 1.2)),
      "Title",
      "t",
    ),
    bodyBox: holder(
      3,
      "Content",
      'type="body" idx="1"',
      frame(titleAt.x, top, Math.max(400, width - 2 * titleAt.x), Math.max(200, 990 - top)),
      "Text",
      "t",
    ),
  };
}

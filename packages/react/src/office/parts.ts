import type { Picture } from "./pictures.js";
import { zip } from "./zip.js";

// What a Word and a PowerPoint file share: parts, how they point at each other, and a theme.
export const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006/main";
export const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const OFFICE = "application/vnd.openxmlformats-officedocument.";
const PACKAGE = "application/vnd.openxmlformats-package.";
export const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Pixels, 96 to the inch, in the unit that drawings are measured in. */
export const EMU = 9525;

// XML can't hold most control characters or half a surrogate pair, and Office won't open a file that has one.
export const esc = (value: string) =>
  value
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** An address Office takes in a link. A malformed one makes it call the whole file damaged. */
export function webAddress(href: string) {
  if (!/^(?:https?:\/\/|mailto:)/i.test(href)) return;
  try {
    const url = new URL(href).href;
    return url.length <= 2000 ? url : undefined;
  } catch {
    return;
  }
}

export function createParts() {
  const parts = new Map<string, string | Uint8Array>();
  const types = new Map<string, string>();
  const relations = new Map<string, string[]>();
  const known = new Map<string, string>();
  const media = new Map<Uint8Array, string>();

  function add(path: string, type: string, content: string) {
    parts.set(path, content);
    types.set(path, type.includes("/") ? type : (type.startsWith("core-") ? PACKAGE : OFFICE) + type + "+xml");
  }
  /** The id by which `from` names a part or, when `external`, an address. The package itself is "". */
  function relate(from: string, kind: string, target: string, external = false) {
    const type = kind.includes("/") ? kind : RELATIONS + "/" + kind;
    const key = [from, type, target].join("\n");
    const id = known.get(key);
    if (id) return id;
    const list = relations.get(from) ?? [];
    relations.set(from, list);
    const next = "rId" + (list.length + 1);
    known.set(key, next);
    let to = target;
    if (!external) {
      const here = from.split("/").slice(0, -1);
      const there = target.split("/");
      while (here.length && here[0] === there[0]) {
        here.shift();
        there.shift();
      }
      to = "../".repeat(here.length) + there.join("/");
    }
    list.push(
      `<Relationship Id="${next}" Type="${type}" Target="${esc(to)}"${external ? ' TargetMode="External"' : ""}/>`,
    );
    return next;
  }
  /** A picture for `from`, as the blip that draws it. The same bytes are kept once. */
  function blip(from: string, picture: Picture, children = "") {
    const folder = from.split("/")[0] + "/media/";
    const link = (bytes: Uint8Array, type: string) => {
      let path = media.get(bytes);
      if (!path) {
        path = folder + "image" + (media.size + 1) + "." + type;
        media.set(bytes, path);
        parts.set(path, bytes);
      }
      return relate(from, "image", path);
    };
    const id = link(picture.bytes, picture.type);
    const vector =
      picture.svg &&
      `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${link(picture.svg, "svg")}"/></a:ext></a:extLst>`;
    return `<a:blip r:embed="${id}">${children}${vector ?? ""}</a:blip>`;
  }
  function save() {
    const files: [string, string | Uint8Array][] = [];
    const extensions = new Map([
      ["rels", PACKAGE + "relationships+xml"],
      ["xml", "application/xml"],
    ]);
    for (const [path, content] of parts) {
      files.push([path, content]);
      if (!types.has(path)) {
        const type = path.slice(path.lastIndexOf(".") + 1);
        extensions.set(type, "image/" + (type === "svg" ? "svg+xml" : type));
      }
    }
    for (const [from, list] of relations) {
      const cut = from.lastIndexOf("/") + 1;
      files.push([
        from.slice(0, cut) + "_rels/" + from.slice(cut) + ".rels",
        `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.join("")}</Relationships>`,
      ]);
    }
    const said =
      [...extensions].map(([name, type]) => `<Default Extension="${name}" ContentType="${type}"/>`).join("") +
      [...types].map(([path, type]) => `<Override PartName="/${path}" ContentType="${type}"/>`).join("");
    const contents = `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${said}</Types>`;
    return zip([["[Content_Types].xml", contents], ...files]);
  }
  return { add, relate, blip, save };
}
export type Parts = ReturnType<typeof createParts>;

/** What the file says about itself: its title, and that Open Relics made it. */
export function describe(parts: Parts, title: string, lang?: string) {
  parts.add(
    "docProps/core.xml",
    "core-properties",
    `${head}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title>${lang ? `<dc:language>${esc(lang)}</dc:language>` : ""}</cp:coreProperties>`,
  );
  parts.add(
    "docProps/app.xml",
    "extended-properties",
    `${head}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Open Relics</Application></Properties>`,
  );
  parts.relate(
    "",
    "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
    "docProps/core.xml",
  );
  parts.relate("", "extended-properties", "docProps/app.xml");
}

export type ThemeColors = Record<
  | "dk1"
  | "lt1"
  | "dk2"
  | "lt2"
  | "accent1"
  | "accent2"
  | "accent3"
  | "accent4"
  | "accent5"
  | "accent6"
  | "hlink"
  | "folHlink",
  string
>;
export function theme(fonts: { heading: string; body: string }, colors: ThemeColors) {
  const three = (xml: string) => xml.repeat(3);
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const font = (name: string) => `<a:latin typeface="${esc(name)}"/><a:ea typeface=""/><a:cs typeface=""/>`;
  return `${head}<a:theme xmlns:a="${DRAWING}" name="Open Relics"><a:themeElements><a:clrScheme name="Open Relics">${Object.entries(
    colors,
  )
    .map(([name, hex]) => `<a:${name}><a:srgbClr val="${hex}"/></a:${name}>`)
    .join(
      "",
    )}</a:clrScheme><a:fontScheme name="Open Relics"><a:majorFont>${font(fonts.heading)}</a:majorFont><a:minorFont>${font(fonts.body)}</a:minorFont></a:fontScheme><a:fmtScheme name="Open Relics"><a:fillStyleLst>${three(fill)}</a:fillStyleLst><a:lnStyleLst>${three(`<a:ln w="9525">${fill}</a:ln>`)}</a:lnStyleLst><a:effectStyleLst>${three("<a:effectStyle><a:effectLst/></a:effectStyle>")}</a:effectStyleLst><a:bgFillStyleLst>${three(fill)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

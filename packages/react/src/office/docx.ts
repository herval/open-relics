import type { CSSProperties } from "react";
import { settings } from "../doc.js";
import { asset, color, jsonObject, resolvePath, text } from "../files.js";
import { contents, isTag, tags, type Node, type Tag } from "../html.js";
import { attributes } from "../markdown-attrs.js";
import { choices, fenced, parse } from "../markdown.js";
import { SOUND, VIDEO } from "../paths.js";
import type { Files } from "../registry.js";
import { equation } from "./math.js";
import { fileName, lostList, type ExportOptions, type OfficeFile } from "./output.js";
import { createParts, describe, DRAWING, EMU, esc, head, RELATIONS, theme, webAddress } from "./parts.js";
import { readPicture, type Picture } from "./pictures.js";

export type { DrawnBlock, ExportOptions, Lost, OfficeFile } from "./output.js";
export type DocxOptions = ExportOptions & {
  /** Left out, Letter where people print on it and A4 everywhere else. */
  page?: "a4" | "letter";
};

// Word measures in twips, 20 to the point, so a pixel is 15.
const PIXEL = 15;
const INDENT = 540;
const HANGING = 360;
const BODY = "word/document.xml";
const NOTES = "word/footnotes.xml";
const MAIN = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const names = `xmlns:w="${MAIN}" xmlns:r="${RELATIONS}" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="${DRAWING}" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" mc:Ignorable="w14"`;

const blockTags = new Set("p h1 h2 h3 h4 h5 h6 ul ol li table blockquote pre hr section div".split(" "));
const rightToLeft = (words: string) => /^[^\p{L}]*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u.test(words);
const hex = (value: string) => {
  const [, short, long] = /^#(?:([\da-f]{3})[\da-f]?|([\da-f]{6})(?:[\da-f]{2})?)$/i.exec(value) ?? [];
  return (long ?? short?.replace(/./g, "$&$&"))?.toUpperCase();
};
const footed = ({ parent }: Tag): boolean =>
  !!parent && isTag(parent) && (parent.attribs.class === "footnotes" || footed(parent));
const slug = (words: string) =>
  words
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");

type Format = {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  underline?: boolean;
  color?: string;
  shade?: string;
  place?: "superscript" | "subscript";
  style?: string;
  rtl?: boolean;
};
type Look = {
  style?: string;
  list?: [id: number, level: number];
  left?: number;
  hanging?: number;
  align?: string;
  loose?: boolean;
  quote?: boolean;
  rtl?: boolean;
};
// Where blocks go: the part they're in, how far in from the left, how much room there is and how deep in lists.
type Flow = { part: string; left: number; width: number; depth: number; quote?: boolean };

// A tab, a new line, and where a word may be broken.
const signs: Record<string, string> = { "\t": "<w:tab/>", "\n": "<w:br/>", "\u00ad": "<w:softHyphen/>" };
function run(words: string, f: Format) {
  const look = [
    f.style && `<w:rStyle w:val="${f.style}"/>`,
    f.bold && "<w:b/><w:bCs/>",
    f.italic && "<w:i/><w:iCs/>",
    f.strike && "<w:strike/>",
    f.color && `<w:color w:val="${f.color}"/>`,
    f.underline && '<w:u w:val="single"/>',
    f.shade && `<w:shd w:val="clear" w:color="auto" w:fill="${f.shade}"/>`,
    f.place && `<w:vertAlign w:val="${f.place}"/>`,
    f.rtl && "<w:rtl/>",
  ].filter(Boolean);
  const body = words
    .split(/([\t\n\u00ad])/)
    .map((piece) => signs[piece] ?? (piece && `<w:t xml:space="preserve">${esc(piece)}</w:t>`));
  return `<w:r>${look.length ? `<w:rPr>${look.join("")}</w:rPr>` : ""}${body.join("")}</w:r>`;
}

function paragraph(runs: string, p: Look = {}) {
  const indent = p.left || p.hanging;
  const look = [
    p.style && `<w:pStyle w:val="${p.style}"/>`,
    p.list && `<w:numPr><w:ilvl w:val="${p.list[1]}"/><w:numId w:val="${p.list[0]}"/></w:numPr>`,
    p.quote && '<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="C9D2CE"/></w:pBdr>',
    p.rtl && "<w:bidi/>",
    indent && `<w:ind w:left="${p.left ?? 0}"${p.hanging ? ` w:hanging="${p.hanging}"` : ""}/>`,
    p.loose === false && "<w:contextualSpacing/>",
    p.align && `<w:jc w:val="${p.align}"/>`,
  ].filter(Boolean);
  return `<w:p>${look.length ? `<w:pPr>${look.join("")}</w:pPr>` : ""}${runs}</w:p>`;
}

/** Room for a table's columns: what each was given, or shares by how long its words are. */
function columns(widths: (number | undefined)[], lengths: number[], room: number) {
  const given = widths.reduce<number>((sum, w) => sum + (w ?? 0), 0);
  const open = widths.filter((w) => !w).length;
  const total = lengths.reduce((sum, n, i) => sum + (widths[i] ? 0 : n), 0) || 1;
  const left = Math.max(room - given, open * 900);
  const all = widths.map((w, i) => w || (left * lengths[i]) / total);
  const scale = Math.min(1, room / all.reduce((sum, w) => sum + w, 0));
  return all.map((w) => Math.round(w * scale));
}

/** A doc as a Word file, which people change there as if it had been written in Word. */
export async function docToDocx(files: Files, options: DocxOptions = {}): Promise<OfficeFile> {
  const source = files["doc.md"];
  if (source === undefined) throw Error("A doc has a doc.md.");
  const { title, items, look } = settings(files["doc.json"], source);
  let lang = "";
  try {
    lang = Intl.getCanonicalLocales(text(jsonObject(files["relic.json"] ?? "{}").lang).replace(/_/g, "-"))[0] ?? "";
  } catch {}
  const lost = lostList();
  const parts = createParts();
  const locale = lang || "en-US";
  const letter =
    (options.page ??
      (/-(?:US|CA|MX|PH|CO|VE|CL)$/.test(Intl.DateTimeFormat().resolvedOptions().locale) ? "letter" : "a4")) ===
    "letter";
  const margin = { wide: 1080, full: 720 }[text(look.width)] ?? 1440;
  const [pageWidth, pageHeight] = letter ? [12240, 15840] : [11906, 16838];
  const room = pageWidth - 2 * margin;

  const tabs = items
    .filter(({ id }) => files[id] !== undefined)
    .map(({ id, name }, i) => {
      const nodes = parse(files[id], false);
      const mark = "Tab" + (i + 1);
      return { id, name, nodes, mark, ...attributes(nodes), colors: choices(tags(nodes, (t) => t.name === "pre")) };
    });

  // Pictures come first: the writing below doesn't wait.
  const pictures = new Map<Tag, Picture | undefined>();
  const read = new Map<string, Promise<Picture | undefined>>();
  for (const { nodes } of tabs)
    for (const tag of tags(nodes, (t) => t.name === "img" || t.name === "pre")) {
      const path = tag.name === "img" ? (resolvePath(tag.attribs.src ?? "") ?? "") : "";
      const block = tag.name === "pre" ? fenced(tag) : undefined;
      const live = /^files\/.*\.html?$/i.test(path) && files[path] !== undefined;
      if (block && block.kind !== "mermaid") continue;
      const drawn =
        block || live ? await options.drawBlock?.(block ? "mermaid" : "live", block?.body ?? files[path]) : undefined;
      const from = block || live ? drawn : asset(tag.attribs.src ?? "", files, options);
      if (!from) continue;
      if (typeof from === "string" && !read.has(from)) read.set(from, readPicture(from));
      pictures.set(tag, await (typeof from === "string" ? read.get(from) : readPicture(from)));
    }

  let serial = 0;
  const numbers: string[] = [];
  const footnotes: string[] = [];
  const footnoteIds = new Map<Tag, number>();
  const marked = (name: string, xml: string) => {
    const id = ++serial;
    return `<w:bookmarkStart w:id="${id}" w:name="${name}"/>${xml}<w:bookmarkEnd w:id="${id}"/>`;
  };

  function drawTab(tab: (typeof tabs)[number]) {
    const { nodes, skip, overrides, colors } = tab;
    const headings = new Map(tags(nodes, (t) => /^h[1-6]$/.test(t.name)).map((h) => [h, "_Toc" + ++serial]));
    // Word lists none that are in a footnote, and one that nothing points at isn't in the file.
    const listed = [...headings].filter(([h]) => !footed(h));
    const styleOf = (tag: Tag) => (overrides.get(tag)?.style ?? {}) as CSSProperties;
    const alignOf = (tag: Tag) => {
      const align = styleOf(tag).textAlign ?? /text-align:(center|right)/.exec(tag.attribs.style ?? "")?.[1];
      return align === "center" || align === "right" ? align : undefined;
    };

    function drawing(tag: Tag, picture: Picture, flow: Flow, alt: string) {
      const wide = Number(tag.attribs["data-width"]) || picture.width;
      const scale = Math.min(1, ((flow.width - flow.left) * 635) / (wide * EMU));
      const width = Math.max(1, Math.round(wide * scale * EMU));
      const height = Math.max(1, Math.round((width * picture.height) / picture.width));
      const id = ++serial;
      return [
        `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${width}" cy="${height}"/>`,
        `<wp:docPr id="${id}" name="Picture ${id}" descr="${esc(alt)}"/>`,
        '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>',
        '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>',
        `<pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr>`,
        `<pic:blipFill>${parts.blip(flow.part, picture)}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>`,
        `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm>`,
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>',
        "</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>",
      ].join("");
    }

    function inline(list: Node[], format: Format, flow: Flow, line = { start: true }): string {
      return list.map((node) => piece(node, format, flow, line)).join("");
    }
    function piece(node: Node, format: Format, flow: Flow, line: { start: boolean }): string {
      if (node.type === "text") {
        const words = node.data.replace(/[ \t\r\n]+/g, " ").replace(line.start ? /^ / : /^$/, "");
        if (!words) return "";
        line.start = words.endsWith(" ");
        return run(words, format);
      }
      if (!isTag(node) || skip.has(node)) return "";
      const { name, attribs: a } = node;
      const inside = (more: Format) => inline(node.children, { ...format, ...more }, flow, line);
      const word = (words: string, more: Format = {}) => {
        line.start = false;
        return run(words, { ...format, ...more });
      };
      const mark = !footed(node) && headings.get(node);
      if (mark) return marked(mark, inside({}));
      switch (name) {
        case "strong":
        case "b":
          return inside({ bold: true });
        case "em":
        case "i":
          return inside({ italic: true });
        case "s":
        case "del":
          return inside({ strike: true });
        case "u":
          return inside({ underline: true });
        case "mark":
          return inside({ shade: "FFF0A3" });
        case "sub":
          return inside({ place: "subscript" });
        case "code":
          return inside({ style: "CodeCharacters" });
        case "span":
          return inside({ color: hex(color(a["data-c"], "", true)) ?? format.color });
        case "br":
          line.start = true;
          return "<w:r><w:br/></w:r>";
        case "sup":
          return a.class === "footnote-ref" ? footnote(node, format, flow, line) : inside({ place: "superscript" });
        case "a":
          return link(node, format, flow, line);
        case "img":
          return picture(node, format, flow, line);
        case "or-check":
          return word(a.done === "true" ? "☑" : "☐");
        case "or-person":
          return word(contents(node), { shade: "E7EFF1" });
        case "or-chip":
          return chip(contents(node), format, line);
        case "or-math": {
          const tex = contents(node);
          // Money isn't a formula: "$5 a seat, or $50".
          if (/^\s|\s$/.test(tex)) return word("$" + tex + "$");
          const xml = equation(tex);
          if (!xml) lost.add("formula", tex);
          line.start = false;
          return xml ?? word(tex, { style: "CodeCharacters" });
        }
        default:
          return inside({});
      }
    }

    function chip(value: string, format: Format, line: { start: boolean }) {
      line.start = false;
      const control = (kind: string, words: string, shade = "E7EFF1") =>
        `<w:sdt><w:sdtPr>${kind}</w:sdtPr><w:sdtContent>${run(words, { ...format, shade })}</w:sdtContent></w:sdt>`;
      const day = /^\d{4}-\d\d-\d\d$/.test(value) ? new Date(value + "T00:00:00Z") : undefined;
      if (day && !Number.isNaN(+day) && day.toISOString().startsWith(value)) {
        const written = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC", calendar: "gregory" });
        const pattern = written.formatToParts(day).map(({ type, value }) => {
          if (type === "day") return value.length > 1 && value[0] === "0" ? "dd" : "d";
          if (type === "month") return /^\d+$/.test(value) ? "M".repeat(value.length) : "MMM";
          if (type === "year") return "yyyy";
          return value.replace(/\p{L}+/gu, "'$&'");
        });
        return control(
          `<w:date w:fullDate="${value}T00:00:00Z"><w:dateFormat w:val="${esc(pattern.join(""))}"/><w:lid w:val="${locale}"/><w:storeMappedDataAs w:val="dateTime"/><w:calendar w:val="gregorian"/></w:date>`,
          written.format(day),
        );
      }
      const group = value.slice(0, value.indexOf(":") + 1);
      const choice = group ? [...colors.keys()].filter((key) => key.startsWith(group)) : [];
      if (!choice.includes(value)) return run(value, { ...format, shade: "E7EFF1" });
      return control(
        `<w:alias w:val="${esc(group.slice(0, -1))}"/><w:dropDownList>${choice.map((key) => `<w:listItem w:displayText="${esc(key)}" w:value="${esc(key)}"/>`).join("")}</w:dropDownList>`,
        value,
        hex(color(colors.get(value), "#e7eff1")),
      );
    }

    function link(tag: Tag, format: Format, flow: Flow, line: { start: boolean }) {
      const href = tag.attribs.href ?? "";
      if (tag.attribs.class === "footnote-backref") return "";
      const inside = (more: Format) => inline(tag.children, { ...format, ...more }, flow, line);
      const url = webAddress(href);
      const path = href[0] === "#" ? undefined : resolvePath(href);
      let to = path && tabs.find((t) => t.id === path)?.mark;
      if (href[0] === "#") {
        let name = href.slice(1);
        try {
          name = decodeURIComponent(name);
        } catch {}
        to = listed.find(([h]) => slug(contents(h)) === name.toLowerCase())?.[1];
      }
      if (url || to) {
        const at = url ? `r:id="${parts.relate(flow.part, "hyperlink", url, true)}"` : `w:anchor="${to}"`;
        return `<w:hyperlink ${at} w:history="1">${inside({ style: "Hyperlink" })}</w:hyperlink>`;
      }
      if (path && !/^https?:/i.test(href)) lost.add("attachment", path);
      return inside({});
    }

    function picture(tag: Tag, format: Format, flow: Flow, line: { start: boolean }) {
      const { src = "", alt = "" } = tag.attribs;
      const path = resolvePath(src) ?? src;
      const found = pictures.get(tag);
      line.start = false;
      const live = /^files\/.*\.html?$/i.test(path);
      if (found) {
        // A picture stands still, whatever drew it.
        if (live) lost.add("live", path);
        return drawing(tag, found, flow, alt);
      }
      lost.add(live ? "live" : VIDEO.test(path) || SOUND.test(path) ? "media" : "picture", path);
      return run(alt || path.split("/").at(-1)!, { ...format, italic: true });
    }

    const opened = new Set<Tag>();
    function footnote(tag: Tag, format: Format, { part }: Flow, line: { start: boolean }) {
      const to = tag.children.find(isTag)?.attribs.href?.slice(1);
      const [note] = to ? tags(nodes, (t) => t.name === "li" && t.attribs.id === to) : [];
      if (!note) return "";
      const spaced = line.start;
      line.start = false;
      const seen = footnoteIds.get(note);
      // Word has one place for each note, so a second mention points at the first.
      if (seen)
        return `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> NOTEREF _Note${seen} \\f \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(String(seen), { ...format, style: "FootnoteReference" })}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
      const flow = { part: NOTES, left: 0, width: room, depth: 0 };
      if (part === NOTES) {
        // Word has no notes in a note, so this one is said there, in brackets.
        if (opened.has(note)) return "";
        opened.add(note);
        const said = note.children.filter(isTag).map((block) => inline(block.children, format, flow));
        opened.delete(note);
        const words = said.join(run(" ", format)).replace(/ <\/w:t><\/w:r>$/, "</w:t></w:r>");
        return run(spaced ? "(" : " (", format) + words + run(")", format);
      }
      const id = footnoteIds.size + 1;
      footnoteIds.set(note, id);
      const own = '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>' + run(" ", {});
      const lines = note.children.filter(isTag);
      const body = lines
        .map((block, i) =>
          block.name === "p"
            ? paragraph((i ? "" : own) + inline(block.children, {}, flow), { style: "FootnoteText" })
            : (i ? "" : paragraph(own, { style: "FootnoteText" })) + blocks([block], flow),
        )
        .join("");
      footnotes[id - 1] = `<w:footnote w:id="${id}">${body || paragraph(own, { style: "FootnoteText" })}</w:footnote>`;
      return marked(
        "_Note" + id,
        `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`,
      );
    }

    /** One paragraph, with what the place it's in gives it. */
    function write(list: Node[], flow: Flow, more: Look = {}, format: Format = {}) {
      const rtl = rightToLeft(list.map((n) => (n.type === "text" ? n.data : isTag(n) ? contents(n) : "")).join(""));
      const left = more.left ?? flow.left;
      return paragraph(inline(list, { ...format, rtl }, flow), { quote: flow.quote, ...more, left, rtl });
    }

    function blocks(list: Node[], flow: Flow): string {
      const done: string[] = [];
      let line: Node[] = [];
      const flush = () => {
        if (line.some((n) => isTag(n) || (n.type === "text" && n.data.trim()))) done.push(write(line, flow));
        line = [];
      };
      for (const node of list) {
        if (isTag(node) && blockTags.has(node.name)) {
          flush();
          const next = skip.has(node) ? "" : block(node, flow);
          // Word makes one block of two that touch.
          if (isCode(next) && isCode(done.at(-1))) done.push(paragraph("", { style: "AfterTable" }));
          if (next) done.push(next);
        } else line.push(node);
      }
      flush();
      return done.join("");
    }

    const indented = ({ left }: Flow) => (left ? `<w:tblInd w:w="${left}" w:type="dxa"/>` : "");
    /** A tinted box: a table of one cell, which grows with what's in it. */
    function box(draw: (flow: Flow) => string, flow: Flow) {
      const width = flow.width - flow.left;
      const inner = draw({ part: flow.part, left: 0, width: width - 400, depth: 0 });
      return [
        `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/>${indented(flow)}<w:tblLayout w:type="fixed"/>`,
        '<w:tblCellMar><w:top w:w="160" w:type="dxa"/><w:left w:w="200" w:type="dxa"/><w:bottom w:w="20" w:type="dxa"/><w:right w:w="200" w:type="dxa"/></w:tblCellMar></w:tblPr>',
        `<w:tblGrid><w:gridCol w:w="${width}"/></w:tblGrid><w:tr><w:tc>`,
        `<w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="EFF5F3"/></w:tcPr>`,
        // Word wants a paragraph at the end of every cell.
        inner + (/<\/w:p>$/.test(inner) ? "" : paragraph("")),
        "</w:tc></w:tr></w:tbl>" + paragraph("", { style: "AfterTable" }),
      ].join("");
    }

    const isCode = (xml = "") => xml.startsWith('<w:p><w:pPr><w:pStyle w:val="Code"/>');
    function code(words: string, flow: Flow) {
      return paragraph(run(words, {}), { style: "Code", left: flow.left + 120 });
    }

    function block(tag: Tag, flow: Flow): string {
      const { name } = tag;
      if (/^h[1-6]$/.test(name)) {
        const mark = headings.get(tag)!;
        const rtl = rightToLeft(contents(tag));
        return paragraph(marked(mark, inline(tag.children, { rtl }, flow)), {
          style: "Heading" + name[1],
          align: alignOf(tag),
          left: flow.left,
          rtl,
        });
      }
      if (name === "p") {
        const [only, another] = tag.children.filter((n) => isTag(n) || (n.type === "text" && n.data.trim()));
        const image = only && !another && isTag(only) && only.name === "img" ? only : undefined;
        const side = image?.attribs["data-align"];
        return write(tag.children, flow, { align: alignOf(tag) ?? (side === "left" ? undefined : side) });
      }
      if (name === "ul" || name === "ol") return listOf(tag, flow);
      if (name === "table") return tableOf(tag, flow);
      if (name === "hr") return tag.attribs.class ? "" : paragraph("", { style: "Rule" });
      if (name === "section") return tag.attribs.class === "footnotes" ? "" : blocks(tag.children, flow);
      if (name === "blockquote") {
        if (/^\s*\p{Extended_Pictographic}/u.test(contents(tag)))
          return box((inner) => blocks(tag.children, inner), flow);
        return blocks(tag.children, { ...flow, left: flow.left + 300, quote: true });
      }
      if (name !== "pre") return blocks(tag.children, flow);
      const { kind, body } = fenced(tag);
      if (kind === "choices" && colors.size) return "";
      if (kind === "ask") return box((inner) => write([{ type: "text", data: body } as Node], inner), flow);
      if (kind === "toc") return contentsOf(flow);
      if (kind === "math") {
        const xml = equation(body);
        if (xml) return `<w:p><m:oMathPara>${xml}</m:oMathPara></w:p>`;
        lost.add("formula", body);
      }
      if (kind === "mermaid") {
        const drawn = pictures.get(tag);
        if (drawn) return paragraph(drawing(tag, drawn, flow, "Diagram"), { left: flow.left });
        lost.add("diagram", body.split("\n")[0]);
      }
      return code(body, flow);
    }

    function contentsOf(flow: Flow) {
      const field = (kind: string) => `<w:r><w:fldChar w:fldCharType="${kind}"/></w:r>`;
      // One of a doc with tabs lists its own tab, also after Word brings it up to date.
      const only = tabs.length > 1 ? `\\b ${tab.mark} ` : "";
      return listed
        .map(([h, mark], i) => {
          const start = `${field("begin")}<w:r><w:instrText xml:space="preserve"> TOC \\o "1-6" \\n \\h \\z ${only}</w:instrText></w:r>${field("separate")}`;
          const entry = `<w:hyperlink w:anchor="${mark}" w:history="1">${run(contents(h).trim(), {})}</w:hyperlink>`;
          return paragraph((i ? "" : start) + entry + (i === listed.length - 1 ? field("end") : ""), {
            style: "TOC" + h.name[1],
            left: flow.left + INDENT * (Number(h.name[1]) - 1),
          });
        })
        .join("");
    }

    function listOf(tag: Tag, flow: Flow): string {
      const level = Math.min(flow.depth, 8);
      const left = flow.left + INDENT;
      const entries = tag.children.filter(isTag).filter((n) => n.name === "li");
      const loose = entries.some((li) => li.children.some((n) => isTag(n) && n.name === "p"));
      let id = 1;
      if (tag.name === "ol") {
        id = numbers.length + 2;
        numbers.push(
          `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${Math.max(0, Number(tag.attribs.start ?? 1))}"/></w:lvlOverride></w:num>`,
        );
      }
      const below = { ...flow, left, depth: flow.depth + 1 };
      return entries
        .map((li) => {
          const inner = li.children.filter((n) => isTag(n) || (n.type === "text" && n.data.trim()));
          const first = inner[0] && isTag(inner[0]) ? inner[0] : undefined;
          // A toggle, open: what's folded away in a file is easily missed. The quote it starts with is its title.
          const toggle = first?.name === "blockquote";
          const all = toggle ? [...first.children.filter(isTag), ...inner.slice(1)] : inner;
          const own = all
            .slice(0, 1)
            .filter(isTag)
            .find((n) => n.name === "p" || (toggle && headings.has(n)));
          const cut = own ? 1 : all.findIndex((n) => isTag(n) && blockTags.has(n.name));
          const rest = cut < 0 ? [] : all.slice(cut);
          const words = own && (headings.has(own) ? [own] : skip.has(own) ? [] : own.children);
          const line = words ?? (cut < 0 ? all : all.slice(0, cut));
          const [check, ...after] = line.filter((n) => isTag(n) || (n.type === "text" && n.data.trim()));
          const look: Look = { style: "ListParagraph", left, hanging: HANGING, loose };
          if (check && isTag(check) && check.name === "or-check") {
            const done = check.attribs.done === "true";
            const rtl = rightToLeft(contents(li));
            return (
              paragraph(checkbox(done) + "<w:r><w:tab/></w:r>" + inline(after, { rtl }, below), {
                ...look,
                quote: flow.quote,
                rtl,
              }) + blocks(rest, below)
            );
          }
          return write(line, below, { ...look, list: [id, level] }, { bold: toggle }) + blocks(rest, below);
        })
        .join("");
    }

    const checkbox = (done: boolean) => {
      const font =
        '<w:rFonts w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol" w:eastAsia="Segoe UI Symbol" w:cs="Segoe UI Symbol"/>';
      return `<w:sdt><w:sdtPr><w14:checkbox><w14:checked w14:val="${done ? 1 : 0}"/><w14:checkedState w14:val="2611" w14:font="Segoe UI Symbol"/><w14:uncheckedState w14:val="2610" w14:font="Segoe UI Symbol"/></w14:checkbox></w:sdtPr><w:sdtContent><w:r><w:rPr>${font}</w:rPr><w:t>${done ? "☑" : "☐"}</w:t></w:r></w:sdtContent></w:sdt>`;
    };

    function tableOf(tag: Tag, flow: Flow) {
      const rows = tags([tag], (t) => t.name === "tr").map((r) =>
        r.children.filter(isTag).filter((n) => n.name === "th" || n.name === "td"),
      );
      const count = Math.max(...rows.map((r) => r.length));
      // Which cell covers a place, and how far it reaches: no further than one that was there before it.
      const owner: ({ x: number; y: number; wide: number; tall: number } | undefined)[][] = rows.map(() => []);
      rows.forEach((row, y) =>
        row.forEach((cell, x) => {
          if (owner[y][x]) return;
          const { colSpan = 1, rowSpan = 1 } = (overrides.get(cell) ?? {}) as { colSpan?: number; rowSpan?: number };
          const free = (v: number, u: number) => !!rows[v]?.[u] && !owner[v][u];
          let wide = 1;
          while (wide < colSpan && free(y, x + wide)) wide++;
          let tall = 1;
          while (tall < rowSpan && row.slice(x, x + wide).every((_, i) => free(y + tall, x + i))) tall++;
          const one = { x, y, wide, tall };
          for (let v = y; v < y + tall; v++) for (let u = x; u < x + wide; u++) owner[v][u] = one;
        }),
      );
      const given = Array.from({ length: count }, (_, i) => {
        const width = rows[0][i] && styleOf(rows[0][i]).width;
        return typeof width === "number" ? width * PIXEL : undefined;
      });
      const lengths = Array.from({ length: count }, (_, i) =>
        Math.max(4, ...rows.map((r) => Math.min(48, r[i] && !skip.has(r[i]) ? contents(r[i]).trim().length : 0))),
      );
      const room = flow.width - flow.left;
      const widths = columns(given, lengths, room);
      const spanned = (x: number, n: number) => widths.slice(x, x + n).reduce((sum, w) => sum + w, 0);
      const body = rows.map((row, y) => {
        const cells = row.map((cell, x) => {
          const { x: u, y: v, wide, tall } = owner[y][x]!;
          if (u !== x) return "";
          const root = rows[v][u];
          const head = root.name === "th";
          const fill = styleOf(root).backgroundColor;
          const shade = (fill && hex(fill)) ?? (head ? "F1F5F3" : undefined);
          const look = [
            `<w:tcW w:w="${spanned(x, wide)}" w:type="dxa"/>`,
            wide > 1 && `<w:gridSpan w:val="${wide}"/>`,
            tall > 1 && `<w:vMerge${v === y ? ' w:val="restart"' : ""}/>`,
            shade && `<w:shd w:val="clear" w:color="auto" w:fill="${shade}"/>`,
          ];
          const inner = { part: flow.part, left: 0, width: spanned(x, wide) - 220, depth: 0 };
          const words =
            v === y ? write(cell.children, inner, { style: "TableText", align: alignOf(cell) }, { bold: head }) : "";
          return `<w:tc><w:tcPr>${look.filter(Boolean).join("")}</w:tcPr>${words || paragraph("", { style: "TableText" })}</w:tc>`;
        });
        const empty = Array.from({ length: count - row.length }, (_, i) => {
          const width = widths[row.length + i];
          return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${paragraph("", { style: "TableText" })}</w:tc>`;
        });
        const top = row.length > 0 && row.every((c) => c.name === "th");
        return `<w:tr><w:trPr><w:cantSplit/>${top ? "<w:tblHeader/>" : ""}</w:trPr>${cells.join("")}${empty.join("")}</w:tr>`;
      });
      const total = spanned(0, count);
      return [
        `<w:tbl><w:tblPr><w:tblStyle w:val="RelicTable"/><w:tblW w:w="${total}" w:type="dxa"/>${indented(flow)}`,
        '<w:tblLook w:val="0020" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>',
        `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>`,
        ...body,
        "</w:tbl>",
        paragraph("", { style: "AfterTable" }),
      ].join("");
    }

    return blocks(nodes, { part: BODY, left: 0, width: room, depth: 0 });
  }

  const body = tabs.map((tab, i) => {
    const drawn = drawTab(tab);
    const first = tab.nodes.find(isTag);
    // A tab names itself, unless it starts with a heading of its own.
    const named = first && /^h[1-6]$/.test(first.name);
    const xml = named ? drawn : paragraph(run(tab.name, {}), { style: i ? "Heading1" : "Title" }) + drawn;
    const own = i
      ? xml.replace(/^<w:p>(?:<w:pPr>(<w:pStyle [^>]*>)?)?/, (all, style = "") =>
          all.includes("<w:pPr>")
            ? `<w:p><w:pPr>${style}<w:pageBreakBefore/>`
            : "<w:p><w:pPr><w:pageBreakBefore/></w:pPr>",
        )
      : xml;
    if (tabs.length < 2) return own;
    const id = ++serial;
    return `<w:bookmarkStart w:id="${id}" w:name="${tab.mark}"/>${own}<w:bookmarkEnd w:id="${id}"/>`;
  });

  const font = text(look.font);
  const family = font === "serif" ? "Georgia" : font === "mono" ? "Consolas" : "Calibri";
  parts.relate("", "officeDocument", BODY);
  parts.add(
    BODY,
    "wordprocessingml.document.main",
    `${head}<w:document ${names}><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="${pageWidth}" w:h="${pageHeight}"/><w:pgMar w:top="1440" w:right="${margin}" w:bottom="1440" w:left="${margin}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  );
  const part = (name: string, type: string, xml: string) => {
    parts.add("word/" + name + ".xml", "wordprocessingml." + type, head + xml);
    parts.relate(BODY, type, "word/" + name + ".xml");
  };
  part("styles", "styles", styles(lang));
  part("settings", "settings", settingsPart(footnotes.length > 0));
  part("numbering", "numbering", numbering(numbers));
  if (footnotes.length) part("footnotes", "footnotes", footnotesPart(footnotes));
  parts.add(
    "word/theme/theme1.xml",
    "theme",
    theme(
      { heading: family, body: family },
      {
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
      },
    ),
  );
  parts.relate(BODY, "theme", "word/theme/theme1.xml");
  describe(parts, title, lang);
  return {
    name: fileName(title, ".docx"),
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    bytes: await parts.save(),
    lost: lost.all(),
  };
}

function styles(lang: string) {
  type Style = { base?: string; next?: string; p?: string; r?: string; kind?: string };
  const style = (id: string, name: string, { base = "Normal", next, p = "", r = "", kind = "paragraph" }: Style) =>
    `<w:style w:type="${kind}" w:styleId="${id}"><w:name w:val="${name}"/>${base && `<w:basedOn w:val="${base}"/>`}${next ? `<w:next w:val="${next}"/>` : ""}<w:uiPriority w:val="9"/><w:qFormat/>${p && `<w:pPr>${p}</w:pPr>`}${r && `<w:rPr>${r}</w:rPr>`}</w:style>`;
  const size = (points: number) => `<w:sz w:val="${points * 2}"/><w:szCs w:val="${points * 2}"/>`;
  const space = (before: number, after: number, line = 288) =>
    `<w:spacing w:before="${before}" w:after="${after}" w:line="${line}" w:lineRule="auto"/>`;
  const mono = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>';
  const tint = '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F3"/>';
  const edge = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="6" w:color="F1F5F3"/>`;
  const headings = [26, 17, 13.5, 11.5, 11, 11].map((points, i) =>
    style("Heading" + (i + 1), "heading " + (i + 1), {
      next: "Normal",
      p: `<w:keepNext/><w:keepLines/>${space(i ? 320 - i * 30 : 360, i ? 100 : 160, 252)}<w:outlineLvl w:val="${i}"/>`,
      r: `<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi" w:eastAsiaTheme="majorEastAsia" w:cstheme="majorBidi"/><w:b/><w:bCs/>${size(points)}`,
    }),
  );
  const line = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="D3DAD7"/>`;
  const room = (side: string, width: number) => `<w:${side} w:w="${width}" w:type="dxa"/>`;
  const characters = { base: "", kind: "character" };
  const all = [
    `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:eastAsiaTheme="minorEastAsia" w:cstheme="minorBidi"/>${size(11)}${lang ? `<w:lang w:val="${esc(lang)}"/>` : ""}</w:rPr></w:rPrDefault>`,
    `<w:pPrDefault><w:pPr>${space(0, 160)}</w:pPr></w:pPrDefault></w:docDefaults>`,
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>',
    '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>',
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/>',
    `<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar>${room("top", 0)}${room("left", 108)}${room("bottom", 0)}${room("right", 108)}</w:tblCellMar></w:tblPr></w:style>`,
    style("Title", "Title", { next: "Normal", p: space(0, 240, 252), r: `<w:b/><w:bCs/>${size(30)}` }),
    ...headings,
    style("ListParagraph", "List Paragraph", {}),
    style("TableText", "Table Text", { p: space(60, 60, 264) }),
    style("AfterTable", "After Table", {
      p: '<w:spacing w:before="0" w:after="0" w:line="200" w:lineRule="exact"/>',
      r: size(4),
    }),
    style("Rule", "Rule", {
      p: `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D3DAD7"/></w:pBdr>${space(80, 240, 240)}`,
    }),
    style("Code", "Code", {
      p: `<w:pBdr>${["top", "left", "bottom", "right"].map(edge).join("")}</w:pBdr>${tint}${space(120, 240, 264)}<w:ind w:left="120" w:right="120"/>`,
      r: `${mono}<w:noProof/>${size(9.5)}`,
    }),
    style("CodeCharacters", "Code Characters", { ...characters, r: `${mono}<w:noProof/>${size(10)}${tint}` }),
    style("Hyperlink", "Hyperlink", {
      ...characters,
      r: '<w:color w:val="146657" w:themeColor="hyperlink"/><w:u w:val="single"/>',
    }),
    style("FootnoteText", "footnote text", { p: space(0, 60, 252), r: size(9.5) }),
    style("FootnoteReference", "footnote reference", { ...characters, r: '<w:vertAlign w:val="superscript"/>' }),
    ...[1, 2, 3, 4, 5, 6].map((n) => style("TOC" + n, "toc " + n, { p: space(0, 60) })),
    '<w:style w:type="table" w:styleId="RelicTable"><w:name w:val="Relic Table"/><w:basedOn w:val="TableNormal"/><w:qFormat/>',
    `<w:tblPr><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(line).join("")}</w:tblBorders>`,
    `<w:tblCellMar>${room("left", 110)}${room("right", 110)}</w:tblCellMar></w:tblPr></w:style>`,
  ];
  return `<w:styles xmlns:w="${MAIN}">${all.join("")}</w:styles>`;
}

const settingsPart = (notes: boolean) =>
  `<w:settings xmlns:w="${MAIN}">${notes ? '<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>' : ""}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

function numbering(lists: string[]) {
  const levels = (format: (level: number) => [kind: string, label: string]) =>
    Array.from({ length: 9 }, (_, i) => {
      const [kind, label] = format(i);
      return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${kind}"/><w:lvlText w:val="${label}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${INDENT * (i + 1)}" w:hanging="${HANGING}"/></w:pPr></w:lvl>`;
    }).join("");
  const bullets = levels((i) => ["bullet", "•◦▪"[i % 3]]);
  const counts = levels((i) => [["decimal", "lowerLetter", "lowerRoman"][i % 3], `%${i + 1}.`]);
  return `<w:numbering xmlns:w="${MAIN}">${[bullets, counts].map((xml, i) => `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="hybridMultilevel"/>${xml}</w:abstractNum>`).join("")}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${lists.join("")}</w:numbering>`;
}

const footnotesPart = (notes: string[]) => {
  const line = (id: number, kind: string) =>
    `<w:footnote w:type="${kind}" w:id="${id}"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:${kind}/></w:r></w:p></w:footnote>`;
  return `<w:footnotes ${names}>${line(-1, "separator")}${line(0, "continuationSeparator")}${notes.join("")}</w:footnotes>`;
};

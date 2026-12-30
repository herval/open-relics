// A component's preview.html, parsed for its frame and for its still.

import { DomUtils } from "htmlparser2";
import { resolvePath } from "./files.js";
import { contents, isTag, parseHtml, tags, type Node, type Tag } from "./html.js";

const inHead = /^(?:title|style|link|meta|script|base|noscript|template)$/;

/**
 * As a browser has it, in three places where the parser differs: the words of a textarea, a <head> that nobody closed, and a
 * table's rows, which are in a <tbody> whether there's one or not.
 */
export function parsePreview(html: string) {
  const nodes = parseHtml(html);
  for (const tag of tags(nodes, ({ name }) => /^(?:textarea|head|table)$/.test(name))) {
    if (tag.name === "table") {
      let body: Node | undefined;
      for (const row of tag.children.filter(isTag)) {
        if (row.name !== "tr") body = undefined;
        else {
          if (!body) DomUtils.prepend(row, (body = parseHtml("<tbody></tbody>")[0]));
          DomUtils.removeElement(row);
          DomUtils.appendChild(body as Tag, row);
        }
      }
      continue;
    }
    if (tag.name === "textarea") {
      for (const child of tag.children)
        if (child.type === "text") child.data = contents(parseHtml(child.data.replace(/</g, "&lt;")));
      continue;
    }
    const ends = tag.children.findIndex((node) => (isTag(node) ? !inHead.test(node.name) : node.type === "text" && node.data.trim()));
    if (ends < 0) continue;
    for (const node of tag.children.slice(ends).reverse()) {
      DomUtils.removeElement(node);
      DomUtils.append(tag, node);
    }
  }
  return nodes;
}

// An icon in a file of icons: <use href="icons.svg#star">.
function iconOf({ attribs: a }: Tag, from: string) {
  const [, ref, id] = /^([^#]+)#([\w-]+)$/.exec(a.href ?? a["xlink:href"] ?? "") ?? [];
  const path = resolvePath(ref ?? "", from);
  return path && /\.svg$/i.test(path) ? { path, id } : undefined;
}
const uses = (nodes: Node[]) => tags(nodes, ({ name }) => name === "use");
/** The files that its icons are in. */
export const iconFiles = (nodes: Node[], from: string) => [...new Set(uses(nodes).flatMap((tag) => iconOf(tag, from)?.path ?? []))];

/** A drawing as it's written, from its address with the file in it. */
export function drawingIn(url = "") {
  const [, base64, data = ""] = /^data:image\/svg\+xml[^,]*?(;base64)?,([^]*)$/i.exec(url) ?? [];
  try {
    return base64 ? new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0))) : decodeURIComponent(data);
  } catch {
    return "";
  }
}

/**
 * Puts the drawings that its icons are in at the end of the page, out of sight. A page with no origin can't take one in from
 * another file. Its names get a sign of their own, since the page may have the same.
 */
export function takeIcons(nodes: Node[], from: string, drawings: ReadonlyMap<string, string>) {
  const taken = [...drawings.keys()];
  for (const tag of uses(nodes)) {
    const icon = iconOf(tag, from);
    if (!icon || !drawings.get(icon.path)) continue;
    delete tag.attribs["xlink:href"];
    tag.attribs.href = `#or-${taken.indexOf(icon.path)}-${icon.id}`;
  }
  taken.forEach((path, i) => {
    const drawing = parseHtml(drawings.get(path)!).filter((node): node is Tag => isTag(node) && node.name === "svg");
    for (const { attribs: a } of tags(drawing, () => true)) {
      if (a.id) a.id = `or-${i}-${a.id}`;
      for (const key of Object.keys(a)) {
        if (/^(?:xlink:)?href$/.test(key)) a[key] = a[key].replace(/^#/, `#or-${i}-`);
        else a[key] = a[key].replace(/url\((["']?)#/g, `url($1#or-${i}-`);
      }
    }
    for (const svg of drawing) Object.assign(svg.attribs, { "aria-hidden": "true", style: "position:absolute;width:0;height:0" });
    nodes.push(...drawing);
  });
}

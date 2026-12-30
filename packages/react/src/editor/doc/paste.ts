// What's copied from a doc, and what's put in one from somewhere else: another app's HTML is made blocks here, and the
// Markdown is what those are written as.

import { htmlOf } from "../../markdown-parser.js";
import { read, sourceOf, type Block, type Doc, type Item, type Quote } from "./blocks.js";
import * as edits from "./edits.js";
import { find, newCode, newRule, newText, withWords, type Place } from "./edits.js";
import { cellsWithin, filled, gridOf, newTable, withLooks } from "./table.js";
import {
  alike,
  CODE,
  EM,
  fresh,
  inlineOf,
  joined,
  markOf,
  NONE,
  oneThing,
  part,
  pictureOf,
  plain,
  STRONG,
  STRUCK,
  THING,
  type Mark,
  type Words,
} from "./words.js";

const NAMES = {};
const EMPTY: Doc = read("");
const markdownOf = (blocks: readonly Block[]): string =>
  edits.settled(EMPTY, blocks, blocks.filter(({ item }) => item).map(({ id }) => id)).text;

/* ---------- copied ---------- */

const says = (words: Words): string => {
  let out = "";
  for (let i = 0; i < words.text.length; i++) out += words.text[i] === THING ? words.things.get(i)!.says : words.text[i];
  return out;
};
export interface Copied {
  markdown: string;
  html: string;
  text: string;
  /** Whether it starts in the middle of a line, and ends in one. */
  open: [boolean, boolean];
}
/** What's between two places, for another app and for a doc. `unseen`: as in `edits.cut`. */
export function copied(doc: Doc, from: Place, to: Place, unseen: edits.Unseen = new Set()): Copied {
  const { blocks, names } = doc;
  const [i, j] = [find(blocks, from.id), find(blocks, to.id)];
  const [first, last] = [blocks[i], blocks[j]];
  const one = i === j && (from.cell ? from.cell.join() === to.cell?.join() : true);
  if (first.kind === "table" && i === j && !one) {
    const all = cellsWithin(first, from.cell, to.cell);
    const rows = [...new Set(all.map(([r]) => r))];
    const grid = rows.map((r) => all.filter(([at]) => at === r).map((cell) => edits.wordsAt(doc, { id: first.id, cell }) ?? NONE));
    const markdown = markdownOf([filled(newTable(rows.length, 1), [0, 0], grid, names)]);
    const text = grid.map((row) => row.map((words) => says(words).replace(/\s+/g, " ")).join("\t")).join("\n");
    return { markdown, html: tidy(htmlOf(markdown, false)), text, open: [false, false] };
  }
  const words = one ? edits.wordsAt(doc, from) : undefined;
  if (words && !(first.kind === "text" && edits.isPicture(first, names))) {
    const some = part(words, from.at, to.at);
    const markdown = fresh(some, (source) => inlineOf(source, names))?.source ?? some.text;
    return { markdown, html: tidy(htmlOf(markdown, true)), text: says(some), open: [true, true] };
  }
  if (one && first.kind === "code") {
    const text = edits.sourceIn(first).slice(from.at, to.at);
    if (text !== edits.sourceIn(first) && edits.typesIn(first)) return { markdown: text, html: `<pre>${escaped(text)}</pre>`, text, open: [true, true] };
  }
  const under = new Set(from.at ? blocks.slice(i + 1, edits.endOf(blocks, i)) : []);
  const some = blocks.slice(i, j + 1).flatMap((block): Block[] => {
    if (edits.isHidden(block) || (under.has(block) && unseen.has(block.id))) return [];
    if (block.kind !== "text" || edits.isPicture(block, names)) return [block];
    const own = edits.wordsAt(doc, { id: block.id });
    if (!own) return [block];
    const cut = part(own, block === first ? from.at : 0, block === last ? to.at : undefined);
    // Up to the start of a line isn't in it.
    if (block === last && !cut.text && i !== j) return [];
    return [cut.text.length === own.text.length ? block : withWords(block, cut, names, own)];
  });
  // With the footnotes that it names, and the addresses of its links in them.
  const named = new Set<string>();
  for (const block of some) for (const [, name] of sourceOf(block).matchAll(/\[\^([^\]\s]+)\]/g)) named.add(name);
  const notes = blocks.filter((b) => b.kind === "text" && b.note !== undefined && named.has(b.note) && !some.includes(b));
  const own = { footnotes: names.footnotes };
  const { text } = edits.settled({ ...doc, names: own, tail: [] }, edits.renamed([...some, ...notes], names, own));
  const within = (block: Block, at: number) => at > 0 && at < edits.lengthOf(block, names);
  return { markdown: text, html: tidy(htmlOf(text, false)), text, open: [within(first, from.at), within(last, to.at)] };
}
const escaped = (text: string): string => text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
// The format's own tags as those that every app knows.
function tidy(html: string): string {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  for (const el of body.querySelectorAll("or-check")) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.toggleAttribute("checked", el.getAttribute("done") === "true");
    el.replaceWith(box);
  }
  for (const el of body.querySelectorAll("or-chip,or-person,or-math"))
    el.replaceWith(el.localName === "or-math" ? `$${el.textContent}$` : (el.textContent ?? ""));
  for (const el of body.querySelectorAll("p")) if (/^\{:[^}]*\}$/.test(el.textContent!.trim())) el.remove();
  return body.innerHTML;
}

/* ---------- put in ---------- */

/** What a copy of the doc's own says about its ends, for a paste that's in a doc too. */
export const OWN = "application/x-open-relics";

export const filesIn = (data: DataTransfer | null): File[] => [...(data?.files ?? [])];

// Signs that somebody means Markdown by.
const MARKDOWN = /^(?:#{1,6} |[-*+] |\d+[.)] |> |```|\|.*\|[ \t]*$|\[\^|---$|!\[)|\*\*\S[^\n]*\*\*|\]\([^\s)]+\)|`[^`\n]+`|^- \[[ x]\]/m;
/** What's on a clipboard, as Markdown, or as words when it's one line of them. */
export function pasted(data: Pick<DataTransfer, "getData">): string | { text: string } {
  const own = data.getData("text/markdown");
  if (own) return own;
  const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
  let mode = "";
  try {
    mode = String(JSON.parse(data.getData("vscode-editor-data")).mode);
  } catch {}
  if (mode === "markdown") return text;
  if (mode) return text.trim().includes("\n") ? markdownOf([newCode(mode === "plaintext" ? "" : mode, text.replace(/\n+$/, ""))]) : { text };
  const html = data.getData("text/html");
  const blocks = html ? blocksIn(html) : [];
  if (blocks.length) return markdownOf(blocks);
  const said = text.replace(/^\n+|\s+$/g, "");
  if (MARKDOWN.test(said)) return text;
  if (!said.includes("\n")) return { text: said };
  return markdownOf(said.split(/\n\s*\n/).map((some) => withWords(newText(), plain(some), NAMES)));
}

/** What's on a clipboard as cells, for a table that the caret is in: those of a table, or lines with or without tabs in them. */
export function cellsOf(data: Pick<DataTransfer, "getData">): Words[][] | undefined {
  const own = data.getData("text/markdown");
  const { blocks, names } = own ? read(own) : { blocks: blocksIn(data.getData("text/html"), 1), names: NAMES };
  const some = blocks.filter((block) => !edits.isHidden(block));
  if (some.length === 1 && some[0].kind === "table") return gridOf(some[0], names);
  const text = own ? "" : data.getData("text/plain").replace(/\r\n?/g, "\n").replace(/\n$/, "");
  return /[\t\n]/.test(text) ? text.split("\n").map((row) => row.split("\t").map((cell) => plain(cell.trim()))) : undefined;
}

const BLOCKS = new Set(
  "p div h1 h2 h3 h4 h5 h6 ul ol li dl dt dd blockquote pre table hr section article main header footer aside nav figure figcaption address details summary form fieldset center body tr td th tbody thead tfoot caption".split(
    " ",
  ),
);
const GONE = new Set("style script head title meta link template noscript svg math object iframe audio video select textarea button".split(" "));
interface In {
  readonly how: readonly Mark[];
  readonly depth: number;
  readonly quote?: Quote;
  readonly level: number;
}
/** The blocks that an app's HTML says. Nothing of it is loaded or run. `least`: how many rows a table has at least. */
export function blocksIn(html: string, least = 2): Block[] {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const out: Block[] = [];
  let line: Words = NONE;
  // The sign of the item that's next to say something.
  let item: Item | undefined;
  let at: In = { how: [], depth: 0, level: 0 };

  const put = (block: Block) => {
    const { depth, quote } = at;
    out.push({ ...block, depth: item ? depth : Math.max(0, depth), ...(quote && { quote }), ...(item && { item }) } as Block);
    // What else is in the item is under it.
    if (item) at = { ...at, depth: depth + 1 };
    item = undefined;
  };
  const end = () => {
    let [a, b] = [0, line.text.length];
    while (a < b && /\s/.test(line.text[a])) a++;
    while (b > a && /\s/.test(line.text[b - 1])) b--;
    const words = part(line, a, b);
    line = NONE;
    if (!words.text) return;
    const level = item ? 0 : at.level;
    put(withWords(newText({ level, ...(item && { item }) }), words, NAMES));
  };
  const say = (text: string, how: readonly Mark[], kept: boolean) => {
    let said = text.replace(/\u00a0/g, " ").replace(/\r\n?/g, "\n");
    if (!kept) said = said.replace(/[ \t\n\f]+/g, " ");
    if (!kept && /(?:^|\s)$/.test(line.text)) said = said.replace(/^ /, "");
    line = joined(line, plain(said, how));
  };
  const within = (now: Partial<In>, run: () => void) => {
    const was = at;
    at = { ...at, ...now };
    run();
    at = was;
  };

  function walk(node: Node, kept: boolean): void {
    if (node instanceof Text) return say(node.data, at.how, kept);
    if (!(node instanceof Element) || GONE.has(node.localName)) return;
    const el = node as HTMLElement;
    const name = el.localName;
    const style = el.style ?? ({} as CSSStyleDeclaration);
    if (style.display === "none" || /mso-list:\s*ignore/i.test(el.getAttribute("style") ?? "")) return;
    const pre = kept || /^pre/.test(style.whiteSpace);
    const inside = (run = pre) => el.childNodes.forEach((child) => walk(child, run));
    if (name === "br") return void (line = joined(line, plain("\n", at.how)));
    if (name === "hr") {
      end();
      return put(newRule());
    }
    if (name === "img") return picture(el as HTMLImageElement);
    if (name === "input") return;
    if (name === "pre") return code(el);
    if (name === "table") return table(el as HTMLTableElement);
    if (name === "ul" || name === "ol") {
      end();
      return list(el);
    }
    if (name === "blockquote") {
      end();
      const quote: Quote = { id: edits.newId(), depth: at.depth, ...(at.quote && { quote: at.quote }) };
      return within({ quote, depth: 0 }, () => {
        inside();
        end();
      });
    }
    if (name === "details") {
      end();
      const fold = el.querySelector(":scope > summary");
      item = { mark: "- ", folds: true };
      return within({}, () => {
        if (fold) fold.childNodes.forEach((child) => walk(child, false));
        end();
        for (const child of el.childNodes) if (child !== fold) walk(child, false);
        end();
      });
    }
    const word = /mso-list:[^;]*\blevel(\d)/i.exec(el.getAttribute("style") ?? "");
    if (word) {
      end();
      const sign = el.textContent!.trim().match(/^\s*(\d+)[.)]/);
      item = { mark: sign ? `${sign[1]}. ` : "- " };
      return within({ depth: Number(word[1]) - 1 }, () => {
        inside();
        end();
        item = undefined;
      });
    }
    if (BLOCKS.has(name)) {
      end();
      const level = /^h[1-6]$/.test(name) ? Number(name[1]) : 0;
      const run = () => {
        inside();
        end();
      };
      // What's under an item's first line stays there.
      if (item) return run();
      return level ? within({ level }, run) : run();
    }
    const how = looks(el, at.how);
    if (how === at.how) return inside();
    within({ how }, inside);
  }
  function looks(el: HTMLElement, had: readonly Mark[]): readonly Mark[] {
    const { localName: name, style } = el;
    const some: Mark[] = [];
    const weight = style.fontWeight;
    const bold = weight ? /^bold/.test(weight) || Number(weight) >= 600 : /^(?:b|strong)$/.test(name);
    if (bold) some.push(STRONG);
    if (style.fontStyle ? style.fontStyle === "italic" : /^(?:i|em|cite|dfn)$/.test(name)) some.push(EM);
    const lined = style.textDecorationLine || style.textDecoration || "";
    if (/line-through/.test(lined) || /^(?:s|strike|del)$/.test(name)) some.push(STRUCK);
    if (/^(?:code|kbd|samp|tt)$/.test(name)) some.push(CODE);
    if (name === "sup" || style.verticalAlign === "super") some.push(markOf({ t: "sup" }));
    if (name === "sub" || style.verticalAlign === "sub") some.push(markOf({ t: "sub" }));
    if (name === "mark") some.push(markOf({ t: "mark" }));
    const href = name === "a" ? (el.getAttribute("href") ?? "") : "";
    if (/^(?:https?:\/\/|mailto:)/i.test(href)) some.push(markOf({ t: "link", href }));
    else if ((/underline/.test(lined) || name === "u") && !had.some(({ t }) => t === "link")) some.push(markOf({ t: "u" }));
    const more = some.filter((mark) => !had.some((m) => alike(m, mark) || (m.t === mark.t && m.t === "link")));
    return more.length ? [...had, ...more] : had;
  }
  function picture(el: HTMLImageElement): void {
    const src = el.getAttribute("src") ?? "";
    // One from the web isn't in the package: it's a link to it.
    if (/^https?:\/\//i.test(src)) say(el.alt || "Picture", [...at.how.filter(({ t }) => t !== "link"), markOf({ t: "link", href: src })], false);
    else if (/^files\//.test(src)) {
      line = joined(line, oneThing(pictureOf({ kind: "image", says: el.alt, src })));
    } else if (el.alt) say(el.alt, at.how, false);
  }
  function code(el: HTMLElement): void {
    end();
    const inner = el.querySelector("code") ?? el;
    const lang = /\b(?:language|lang|highlight-source)-([\w+#-]+)/.exec(`${inner.className} ${el.className} ${el.parentElement?.className ?? ""}`)?.[1];
    for (const br of inner.querySelectorAll("br")) br.replaceWith("\n");
    put(newCode(lang ?? "", inner.textContent!.replace(/\r\n?/g, "\n").replace(/\n+$/, "")));
  }
  function list(el: HTMLElement): void {
    let n = Number(el.getAttribute("start") ?? 1) || 1;
    // A list right in a list is in its last item.
    const nested = /^(?:ul|ol)$/.test(el.parentElement?.localName ?? "");
    within({ depth: at.depth + (nested ? 1 : 0), level: 0 }, () => {
      for (const child of el.children) {
        if (child.localName !== "li") {
          walk(child, false);
          end();
          continue;
        }
        const box = child.querySelector<HTMLInputElement>(':scope > input[type="checkbox"], :scope > label > input[type="checkbox"], :scope > p > input[type="checkbox"]');
        const checks = child.getAttribute("role") === "checkbox";
        const done = box ? box.hasAttribute("checked") : checks ? child.getAttribute("aria-checked") === "true" : undefined;
        item = { mark: el.localName === "ol" ? `${n++}. ` : "- ", ...(done !== undefined && { done }) };
        within({}, () => {
          child.childNodes.forEach((one) => walk(one, false));
          end();
          item = undefined;
        });
      }
    });
  }
  function table(el: HTMLTableElement): void {
    end();
    const rows = [...el.rows].filter((row) => row.cells.length);
    const wide = Math.max(0, ...rows.map((row) => [...row.cells].reduce((sum, cell) => sum + cell.colSpan, 0)));
    if (!rows.length || !wide) return;
    // One cell is only a box around something.
    if (rows.length === 1 && wide === 1) return el.rows[0].cells[0].childNodes.forEach((child) => walk(child, false));
    const grid = rows.map(() => Array.from({ length: wide }, () => NONE));
    const spans = new Map<string, [number, number]>();
    const taken = new Set<string>();
    rows.forEach((row, y) => {
      let x = 0;
      for (const cell of row.cells) {
        while (taken.has(`${y},${x}`)) x++;
        if (x >= wide) break;
        const [w, h] = [Math.min(cell.colSpan, wide - x), Math.min(cell.rowSpan || 1, rows.length - y)];
        for (let b = y; b < y + h; b++) for (let a = x; a < x + w; a++) taken.add(`${b},${a}`);
        if (w > 1 || h > 1) spans.set(`${y},${x}`, [w, h]);
        grid[y][x] = inside(cell);
        x += w;
      }
    });
    const made = filled(newTable(Math.max(least, rows.length), wide), [0, 0], grid, NAMES);
    put(spans.size ? withLooks(made, { spans }) : made);
  }
  // All that's in a cell is one line of words.
  function inside(cell: HTMLElement): Words {
    const was = { out: out.length, line, item };
    [line, item] = [NONE, undefined];
    within({ how: [], depth: 0, quote: undefined, level: 0 }, () => {
      cell.childNodes.forEach((child) => walk(child, false));
      end();
    });
    const some = out.splice(was.out);
    ({ line, item } = was);
    return some.reduce<Words>((all, block) => {
      const own = block.kind === "text" ? (edits.wordsAt({ ...EMPTY, blocks: [block] }, { id: block.id }) ?? NONE) : plain(edits.sourceIn(block));
      return all.text ? joined(all, plain("\n"), own) : own;
    }, NONE);
  }
  walk(body, false);
  end();
  return out;
}

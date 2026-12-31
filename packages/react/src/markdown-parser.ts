// What a doc's Markdown is read with: CommonMark, GitHub's tables, footnotes, and the marks that the format adds. Its reader
// draws what this makes of a doc, and its editor finds in it where each word is written.

import MarkdownIt from "markdown-it";
import type StateInline from "markdown-it/lib/rules_inline/state_inline.mjs";
import type Token from "markdown-it/lib/token.mjs";
import footnote from "markdown-it-footnote";

/** Tags for how words look, a color for them, and a line break. Any other HTML is shown as it's written. */
export const LOOK = /^<\/?(?:mark|u|sup|sub|span)>$|^<(?:span|mark) data-c="[#\w]+">$|^<br ?\/?>$/;
// What an app says of a picture in a way of its own is no words of the doc either: {data=rows.json}, say.
const PAIRS = /^\s*[\w-]+=\S+(?:\s+[\w-]+=\S+)*\s*$/;
/** What a picture may have right after it: its width, its side, and `more` that isn't the format's. */
export function options(text: string): { all: string; width?: string; align?: string; more?: string } | undefined {
  const [all, own] = /^\{([^}\n]+)\}/.exec(text) ?? [];
  if (!all) return undefined;
  const width = /\bwidth=(\d+)\b/.exec(own)?.[1];
  const align = /\balign=(center|left|right)\b/.exec(own)?.[1];
  if (!width && !align && !PAIRS.test(own)) return undefined;
  const more = own.replace(/(?:^|\s)(?:width|align)=\S*/g, "").trim();
  return { all, width, align, ...(more && { more }) };
}

const CHIP = /\[\[([^[\]\n]+)\]\]/y;
const PERSON = /@[\w-]+(?:\.[\w-]+)*/y;
// A price isn't one: there's no space just inside the signs, and no digit against them.
const MATH = /\$(?![\s$])((?:\\.|[^\\$\n])*(?:\\\S|[^\\\s$]))\$(?![\d$])/y;
const CHECK = /\[([ xX])\](?=\s|$)/y;

function at(mark: RegExp, { src, pos, posMax }: StateInline): RegExpExecArray | null {
  mark.lastIndex = pos;
  const found = mark.exec(src);
  return found && mark.lastIndex <= posMax ? found : null;
}
const TAG = /<\/?(?:mark|u|sup|sub|span|br)\b[^<>]*>/;
// The signs of what's still open here: bold or italics.
function opened({ delimiters }: StateInline): Set<string> {
  const open: number[] = [];
  for (const { marker, open: opens, close } of delimiters) {
    const last = close ? open.lastIndexOf(marker) : -1;
    if (last >= 0) open.splice(last, 1);
    else if (opens) open.push(marker);
  }
  return new Set(open.map((marker) => String.fromCharCode(marker)));
}
// Whether what's until here is one thing: not with code or a tag in it, or the end of a link or of what's bold.
function isOne(state: StateInline, to: number): boolean {
  const { src, pos } = state;
  if (TAG.test(src.slice(pos, to))) return false;
  const open = opened(state);
  let deep = 0;
  for (let i = pos + 1; i < to; i++) {
    if (src[i] === "\\") i++;
    else if (src[i] === "\x60") return false;
    else if (src[i] === "[") deep++;
    else if (src[i] === "]") {
      if (!deep && /[([]/.test(src[i + 1] ?? "")) return false;
      deep = Math.max(0, deep - 1);
    } else if (open.has(src[i])) {
      const { can_close: closes, length } = state.scanDelims(i, src[i] !== "_");
      if (closes && (src[i] !== "~" || length > 1)) return false;
      i += length - 1;
    }
  }
  return true;
}
// Where a line starts, also one after a break.
function starts({ src, pos }: StateInline): boolean {
  let i = pos;
  while (src[i - 1] === " " || src[i - 1] === "\t") i--;
  return !i || src[i - 1] === "\n" || /<br ?\/?>$/.test(src.slice(Math.max(0, i - 6), i));
}
// What's just before: "" where the words after another mark start.
function before({ pending, tokens, src, pos }: StateInline, silent: boolean): string {
  if (silent) return src.slice(0, pos).slice(-1);
  if (pending) return pending.slice(-1);
  const last = tokens.at(-1);
  return last?.type === "text_special" ? last.content.slice(-1) : "";
}
type Rule = (state: StateInline, silent: boolean) => boolean;
// `whole`: how much of what's found is one, or 0.
function mark(name: string, found: RegExp, may: Rule = () => true, whole = (_: StateInline, all: string) => all.length) {
  return (state: StateInline, silent: boolean): boolean => {
    const match = may(state, silent) && at(found, state);
    const length = match ? whole(state, match[0]) : 0;
    if (!match || !length) return false;
    // A chip says its words as any others do, with &amp; for an &.
    const said = name === "or_chip" ? state.md.utils.unescapeAll(match[1]) : (match[1] ?? match[0].slice(0, length));
    if (!silent) state.push(name, "", 0).content = said;
    state.pos += length;
    return true;
  };
}
// Without the _ that ends the italics it's in.
function nameIn(state: StateInline, all: string): number {
  if (!opened(state).has("_")) return all.length;
  for (let i = all.indexOf("_"); i > 0; i = all.indexOf("_", i + 1))
    if (state.scanDelims(state.pos + i, false).can_close) return i > 1 ? i : 0;
  return all.length;
}
/** What these say with nothing drawn, as a picture's description has it. */
const plainOf = (tokens: readonly Token[]): string =>
  tokens
    .map(({ type, content, children }) => {
      if (type === "image") return plainOf(children ?? []);
      if (/break$/.test(type)) return "\n";
      if (type === "or_chip") return `[[${content}]]`;
      if (type === "or_check") return `[${content}]`;
      if (type === "or_math") return `$${content}$`;
      return /^(?:text|text_special|html_inline|code_inline|or_person)$/.test(type) ? content : "";
    })
    .join("");

export function reading(): MarkdownIt {
  const md = new MarkdownIt({ html: true });
  md.renderer.renderInlineAsText = plainOf;
  // Its types are those of the CommonJS copy of markdown-it.
  md.use(footnote as unknown as (md: MarkdownIt) => void);
  const { ruler } = md.inline;
  // After a link: [[1]](https://…) is one.
  ruler.push("or_check", mark("or_check", CHECK, starts));
  ruler.push("or_chip", mark("or_chip", CHIP));
  ruler.push("or_person", mark("or_person", PERSON, (...where) => !/\S/.test(before(...where)), nameIn));
  const formula = (state: StateInline, all: string) => (isOne(state, state.pos + all.length - 1) ? all.length : 0);
  ruler.push("or_math", mark("or_math", MATH, (...where) => !/[\d$]/.test(before(...where)), formula));
  return md;
}

/**
 * The lines that a line of attributes, `{: align=center}`, is read from: it's a paragraph of its own, whatever it's under.
 * `from`: the line that each is of the source's, or -1.
 */
export function separated(source: string): { body: string; from: number[] } {
  let fence = "";
  const lines: string[] = [];
  const from: number[] = [];
  source.split("\n").forEach((line, i) => {
    const marker = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
    if (marker) fence = fence ? (marker.startsWith(fence) ? "" : fence) : marker;
    const alone = !fence && /^\{:\s+.*\}\s*$/.test(line);
    lines.push(...(alone ? ["", line, ""] : [line]));
    from.push(...(alone ? [-1, i, -1] : [i]));
  });
  return { body: lines.join("\n"), from };
}

/* ---------- drawn, as HTML that project() reads ---------- */

const drawing = reading();
const { escapeHtml: escape } = drawing.utils;
drawing.core.ruler.after("inline", "picture_options", (state) => {
  for (const block of state.tokens) {
    const nodes = block.children ?? [];
    nodes.forEach((node, i) => {
      const after = nodes[i + 1];
      const has = node.type === "image" && after?.type === "text" && options(after.content);
      if (!has) return;
      if (has.width) node.attrSet("data-width", has.width);
      if (has.align) node.attrSet("data-align", has.align);
      after.content = after.content.slice(has.all.length);
    });
  }
});
const tagged = (name: string) => (tokens: Token[], i: number) => `<${name}>${escape(tokens[i].content)}</${name}>`;
Object.assign(drawing.renderer.rules, {
  html_block: (tokens: Token[], i: number) => escape(tokens[i].content),
  html_inline: (tokens: Token[], i: number) => (LOOK.test(tokens[i].content) ? tokens[i].content : escape(tokens[i].content)),
  or_check: (tokens: Token[], i: number) => `<or-check done="${tokens[i].content !== " "}"></or-check>`,
  or_chip: tagged("or-chip"),
  or_person: tagged("or-person"),
  or_math: tagged("or-math"),
  softbreak: (_tokens: Token[], _i: number, _options: unknown, { breaks }: { breaks?: boolean }) => (breaks ? "<br>" : "\n"),
});
/** `breaks`: a line ends where one does in the source, as some apps have it. */
export const htmlOf = (source: string, inline: boolean, breaks = false): string =>
  inline ? drawing.renderInline(source, { breaks }) : drawing.render(separated(source).body, { breaks });

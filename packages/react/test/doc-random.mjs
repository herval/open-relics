// Docs made up at random, and what somebody does to them at random. What a doc says afterwards has to be what was meant, and
// everything else in it has to be as it was written.
import { alignIn, isUnsaid, read, setBy, sourceOf, written } from "../dist/editor/doc/blocks.js";
import * as edits from "../dist/editor/doc/edits.js";
import { newTable } from "../dist/editor/doc/table.js";
import { CODE, EM, has, inlineOf, joined, marked, markOf, md, NONE, part, plain, rewritten, sameWords, STRONG, STRUCK } from "../dist/editor/doc/words.js";

/** The same numbers for the same seed. */
export function random(seed) {
  const next = () => {
    let t = (seed = (seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const upTo = (n) => Math.floor(next() * n);
  return { chance: (part) => next() < part, upTo, pick: (all) => all[upTo(all.length)] };
}

const LEADS = ["", "", "", "", "- ", "- ", "  ", "  ", "    ", "* ", "1. ", "2. ", "10. ", "   ", "> ", "> ", ">", "- [ ] ", "- [x] ", "- > ", "> - ", "\t", "-\t", "      ", "> > ", "1) ", "+ ", "-   ", "-     "];
const BODIES = ["foo", "foo bar", "", "", "", "# Title", "## Two ##", "```", "```js", "~~~", "---", "***", "===", "| a | b |", "|---|:-:|", "| 1 | 2 \\| 3 |", "{: align=center}", '{: widths="100,200"}', "[^1]: a note", "[foo]: https://x.org", "<div>", "</div>", "```mermaid", "$$", "💡 callout", "![a](files/x.png)", "a  ", "b\\", "<!-- c -->", "1.", "-", "> q", "text [^1]", "    code", "\tcode"];
/** Docs of lines that may not go together, each held against what it's written as again. */
export function lined(seed, docs) {
  const { chance, pick, upTo } = random(seed);
  const wrong = [];
  for (let i = 0; i < docs; i++) {
    const lines = Array.from({ length: 1 + upTo(12) }, () => pick(LEADS) + (chance(0.25) ? pick(LEADS) : "") + pick(BODIES));
    const end = chance(0.08) ? "\r\n" : "\n";
    const text = lines.join(end) + (chance(0.5) ? end : "");
    const back = written(read(text)).text;
    if (back !== text) wrong.push({ text, back });
  }
  return wrong;
}

const NAMES = { references: { FOO: { href: "https://foo.org", title: "" } }, footnotes: { refs: { ":1": -1 } } };
/** What a paragraph says, or nothing if it isn't one. */
export function reads(source) {
  if (!source) return inlineOf("", NAMES);
  if (/^\{:/m.test(source)) return undefined;
  const tokens = md.parse(source, { references: NAMES.references, footnotes: { refs: { ":1": -1 } } });
  if (tokens.length !== 3 || tokens[0].type !== "paragraph_open" || tokens[1].content !== source) return undefined;
  return inlineOf(source, NAMES);
}
const BITS = ["foo", "bar", " ", " ", " ", "**", "*", "_", "~~", "`", "[a](https://x.org)", "[[2027-01-02]]", "$x^2$", "@ana", "\\*", "&amp;", "&copy;", "<u>", "</u>", "<mark>", "</mark>", '<span data-c="red">', "</span>", "\n", "  \n", "\\\n", "é", "😀", ",", ".", "(", ")", "“", "”", "1.", "-", "#", "![p](files/a.png){width=30}", "[^1]", "[foo]", "<https://x.org/a>", "5$", "$", "<b>", "|", "x_y", "\u200b", "[", "]", "!", "\\", "<", ">", "=", "+", "&#128512;"];
const TYPED = ["", "", "a", "foo", " ", "*", "_", "**", "`", "[", "]", "(", "$", "~~", "<", "<u>", "#", "- ", "1. ", "> ", "|", "\\", "&amp;", "😀", "@", "\n", "!", "é", ".", "[foo]", "[^1]", "{width=30}", "```", "===", "+", "{: x}"];
const MARKS = [STRONG, EM, STRUCK, CODE, markOf({ t: "u" }), markOf({ t: "span", c: "blue" }), markOf({ t: "link", href: "https://y.org/a(b" }), markOf({ t: "mark" })];
/** Lines with a change in each: typed over some of it, or how some of it looks. */
export function worded(seed, lines) {
  const { chance, pick, upTo } = random(seed);
  const wrong = [];
  let changed = 0;
  // Not in the middle of a letter that takes two.
  const whole = (words, at) => (/[\udc00-\udfff]/.test(words.text[at] ?? "") ? at + 1 : at);
  for (let i = 0; i < lines; i++) {
    const source = Array.from({ length: 1 + upTo(9) }, () => pick(BITS)).join("").trim();
    const was = reads(source);
    if (!was) continue;
    const all = was.text.length;
    const from = whole(was, upTo(all + 1));
    let now;
    let what;
    if (chance(0.55)) {
      const to = whole(was, Math.min(all, from + upTo(4)));
      what = pick(TYPED);
      now = joined(part(was, 0, from), plain(what, from ? was.marks[from - 1] : (was.marks[0] ?? [])), part(was, to));
    } else {
      const to = whole(was, Math.min(all, from + 1 + upTo(6)));
      const mark = pick(MARKS);
      what = mark.t;
      const on = !was.marks.slice(from, to).every((how) => has(how, mark));
      now = marked(was, from, to, (how, at) => {
        if (mark === CODE && (was.things.has(at) || was.text[at] === "\n")) return how;
        if (!on) return how.filter((one) => one !== mark);
        return has(how, mark) ? how : [...how.filter((one) => mark.t !== "link" || one.t !== "link"), mark];
      });
    }
    changed++;
    const got = rewritten(was, now, reads);
    const bare = (words) => marked(words, 0, words.text.length, () => []);
    // Some that Markdown can't say look other than they were meant to: a sign that's bold before a letter that isn't.
    if (!got || !(sameWords(got, now) || sameWords(bare(got), bare(now)))) wrong.push({ source, what, now: now.text, got: got?.source });
  }
  return { changed, wrong };
}

const PARTS = ["Alpha beta", "One *two* three", "See **this** [link](https://x.org)", "At $x^2$ and [[2027-01-02]]", "Line one\nline two", "Hard  \nbreak", "`code` here", "@ana does it", "note[^1] this", "Ends with \\*", "x", "1986\\. A year", "A &amp; B", "[ref] words", "<u>under</u> it", "![p](files/a.png){width=30} in words"];
const KINDS = ["text", "h1", "h2", "bullet", "number", "todo", "toggle", "quote", "callout", "code"];
const SAID = [plain("typed"), plain("a * b_c"), plain(" "), plain("- x"), plain("# y"), plain("1. z"), plain("“q”"), plain("[[x"), plain("$5"), NONE, plain("two\nlines"), plain("bold", [STRONG]), plain("<b>")];
const LOOKS = [STRONG, EM, CODE, markOf({ t: "link", href: "https://a.b" }), markOf({ t: "span", c: "red" })];
const DID = ["say", "say", "split", "split", "back", "back", "forward", "indent", "outdent", "turn", "turn", "move", "nudge", "remove", "duplicate", "cut", "look", "check", "align", "note", "paste", "insert"];
/** Docs with six things done to each, one after the other. */
export function edited(seed, docs) {
  const { chance, pick, upTo } = random(seed);
  const said = () => pick(PARTS);
  const within = (text, n) => text.replace(/\n(?=.)/g, `\n${" ".repeat(n)}`);
  function list(deep) {
    const kind = pick(["- ", "- ", "* ", "1. ", "- [ ] ", "- [x] ", "- > "]);
    const size = kind === "1. " ? 3 : 2;
    const items = Array.from({ length: 1 + upTo(4) }, (_, i) => {
      let item = (size === 3 ? `${i + 1}. ` : kind) + within(kind === "- > " ? said().replace(/\n/g, " ") : said(), size);
      const more = (text) => within(`${" ".repeat(size)}${text}`, size);
      if (deep < 3 && chance(0.35)) item += (chance(0.3) ? "\n\n" : "\n") + more(list(deep + 1));
      if (chance(0.12)) item += `\n\n${more(pick([said(), "```js\nlet a;\n\nb();\n```", "> quoted"]))}`;
      return item;
    });
    return items.join(chance(0.2) ? "\n\n" : "\n");
  }
  const quoted = (text) => text.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n");
  const made = [
    [30, said],
    [12, () => pick(["# ", "## ", "### "]) + said().replace(/ *\n/g, " ")],
    [23, () => list(0)],
    [10, () => quoted(chance(0.5) ? `💡 ${said()}` : [said(), ...(chance(0.4) ? [said()] : []), ...(chance(0.3) ? [list(1)] : [])].join("\n\n"))],
    [6, () => pick(["```js\nlet a = 1;\n\nb();\n```", "~~~\nplain\n~~~", "```math\nx^2\n```", "    indented\n    code", "```choices\nStatus: A | B\n```"])],
    [6, () => `| a | b |\n| --- | :-: |\n| 1 \\| 2 | **x** |\n| | y |${chance(0.5) ? '\n{: widths="100,200" fills="1,1:green"}' : ""}`],
    [3, () => "---"],
    [3, () => "![pic](files/x.png){width=100 align=center}"],
    [2, () => `${said()}\n{: align=center}`],
    [3, () => `${quoted([said(), ...(chance(0.4) ? [said()] : []), ...(chance(0.2) ? ["> deep\n\n{: align=center}"] : [])].join("\n\n"))}\n{: align=right}`],
    [1, () => "- item\n\n  > quoted\n\n  {: align=right}"],
    [2, () => "<div>\nraw\n</div>"],
    [3, () => "[ref]: https://ref.org"],
  ].flatMap(([often, make]) => Array(often).fill(make));
  const some = (n) => Array.from({ length: 1 + upTo(n) }, () => pick(made)()).join("\n\n");
  const looks = (block) => JSON.stringify([block.kind, block.depth, !!block.quote, block.item && [/^\d/.test(block.item.mark), block.item.done, block.item.folds], block.level, block.lang, sourceOf(block), alignIn(setBy(block)?.attrs)]);
  const wrong = [];
  let did = 0;
  for (let i = 0; i < docs; i++) {
    let doc = read(`${some(6)}\n\n[^1]: The note.\n${chance(0.3) ? "[ref]: https://ref.org\n" : ""}`);
    for (let step = 0; step < 6; step++) {
      const shown = doc.blocks.filter((block) => !edits.isHidden(block));
      if (!shown.length) break;
      const [one, other] = [pick(shown), pick(shown)];
      if (one.kind === "raw") continue;
      const placed = (block, at) => ({ id: block.id, ...(block.kind === "table" ? { at: 0, cell: [upTo(3), upTo(2)] } : { at }) });
      const end = edits.lengthOf(one, doc.names);
      const [from, to] = [placed(one, pick([0, end, upTo(end + 1)])), placed(other, upTo(edits.lengthOf(other, doc.names) + 1))];
      const ids = [one.id, ...(chance(0.3) ? [other.id] : [])];
      const what = pick(DID);
      const out = {
        say: () => edits.put(doc, from, from, pick(SAID)),
        split: () => edits.split(doc, from, chance(0.3)),
        back: () => edits.back(doc, one.id),
        forward: () => edits.forward(doc, one.id),
        indent: () => ({ doc: edits.indent(doc, ids, 1), from }),
        outdent: () => ({ doc: edits.indent(doc, ids, -1), from }),
        turn: () => ({ doc: edits.turn(doc, ids, pick(KINDS)) }),
        move: () => ({ doc: edits.move(doc, ids, { before: pick([undefined, other.id]), depth: upTo(3), quote: other.quote }) }),
        nudge: () => ({ doc: edits.nudge(doc, ids, pick([1, -1])) }),
        remove: () => edits.remove(doc, ids),
        duplicate: () => edits.duplicate(doc, ids),
        cut: () => edits.cut(doc, from, to),
        look: () => ({ doc: edits.look(doc, from, to, pick(LOOKS)) }),
        check: () => ({ doc: edits.check(doc, one.id, chance(0.5)) }),
        align: () => ({ doc: edits.aligned(doc, ids, pick(["center", "right", undefined])) }),
        note: () => (one.kind === "text" || one.kind === "table" ? edits.footnote(doc, from) : undefined),
        paste: () => edits.paste(doc, from, chance(0.5) ? from : to, some(3), chance(0.3) ? [chance(0.5), chance(0.5)] : undefined),
        insert: () => edits.insert(doc, from, [pick([newTable(3, 2), edits.newRule(), edits.newCode("math", "x"), read("![q](files/q.png)").blocks[0]])]),
      }[what]();
      if (!out) continue;
      did++;
      const now = out.doc;
      const told = (why) => wrong.push({ why, what, was: doc.text, now: now.text });
      // It's what its Markdown says, when that's read again.
      const says = now.blocks.filter((_, n) => !isUnsaid(now.blocks, n)).map(looks);
      if (says.join("\n") !== read(now.text).blocks.map(looks).join("\n")) told("reads as something else");
      if (out.from && !now.blocks.some(({ id }) => id === edits.nearest(doc, now, out.from).id)) told("the caret is nowhere");
      if (new Set(now.blocks.map(({ id }) => id)).size !== now.blocks.length) told("a block is there twice");
      doc = now;
    }
  }
  return { did, wrong };
}

/** Lists written in many ways, with one thing done to an item of each: what the others say, and what they are, stays. */
export function styled(seed, docs) {
  const { chance, pick, upTo } = random(seed);
  let n = 0;
  const words = () => Array.from({ length: 1 + upTo(3) }, () => `${pick(["alpha", "beta", "gamma", "delta"])}${n++}`).join(" ");
  const kind = () => (chance(0.4) ? { one: chance(0.3), sign: pick([".", ")"]) } : { sign: pick(["-", "*", "+"]) });
  function list(deep, lead, style) {
    const out = [];
    const many = 1 + upTo(3);
    for (let i = 0; i < many; i++) {
      const mark = "one" in style ? `${style.one ? 1 : i + 1}${style.sign} ` : `${style.sign} `;
      const inner = lead + (style.unit === "\t" ? "\t" : " ".repeat(Math.max(mark.length, style.unit)));
      out.push(lead + mark + (style.checks && chance(0.5) ? pick(["[ ] ", "[x] "]) : "") + words());
      if (chance(0.1)) out.push((style.lazy ? "" : inner) + words());
      if (chance(0.15)) out.push("", inner + words());
      if (deep < 3 && chance(0.45)) out.push(...list(deep + 1, inner, chance(0.2) ? { ...style, one: undefined, ...kind() } : style));
      if (style.loose && i < many - 1) out.push(style.blank);
    }
    return out;
  }
  const made = () =>
    Array.from({ length: 1 + upTo(3) }, () => {
      const style = { ...kind(), unit: pick(["\t", 2, 3, 4]), checks: chance(0.2), lazy: chance(0.4), loose: chance(0.25), blank: pick(["", "  "]) };
      return [...(chance(0.3) ? [`${words()}  \n${words()}`, ""] : []), ...list(0, pick(["", "", " "]), style), ""].join("\n");
    }).join("\n");
  const wrong = [];
  let did = 0;
  for (let i = 0; i < docs; i++) {
    const doc = read(made());
    const { id, item } = pick(doc.blocks);
    const at = edits.lengthOf(doc.blocks.find((block) => block.id === id), doc.names);
    const what = pick(["say", "split", "break", "indent", "outdent", "check", "remove"]);
    const now = {
      say: () => edits.put(doc, { id, at }, { id, at }, plain("!")).doc,
      split: () => {
        const { doc: more, from } = edits.split(doc, { id, at });
        return edits.put(more, from, from, plain("new")).doc;
      },
      break: () => edits.split(doc, { id, at: 3 }).doc,
      indent: () => edits.indent(doc, [id], 1),
      outdent: () => edits.indent(doc, [id], -1),
      check: () => edits.check(doc, id, !item?.done),
      remove: () => edits.remove(doc, [id]).doc,
    }[what]();
    did++;
    const mine = new Set(what === "remove" ? edits.withInner(doc.blocks, [id]).map((block) => block.id) : [id]);
    const others = (of) => of.blocks.filter((block) => !mine.has(block.id) && doc.blocks.some((one) => one.id === block.id));
    const as = (of) => others(of).map((block) => [edits.wordsAt(of, { id: block.id })?.text, ...(/say|check/.test(what) ? [block.depth, block.item?.done] : [])]);
    if (JSON.stringify(as(doc)) !== JSON.stringify(as(now))) wrong.push({ what, was: doc.text, now: now.text });
  }
  return { did, wrong };
}

const HOLDS = [
  (s) => s, (s) => `# ${s}`, (s) => `### ${s}`, (s) => `${s}\n===`, (s) => `- ${s}`, (s) => `- [ ] ${s}`, (s) => `1. ${s}`, (s) => `> ${s}`,
  (s) => `- > ${s}\n  - in it`, (s) => `- a\n  - ${s}`, (s) => `- a\n\n  ${s}`, (s) => `> - ${s}`, (s) => `- ${s}\n- after`, (s) => `Before\n\n${s}\n\nAfter`,
  (s) => `[^1]: ${s}`, (s) => `{: align=center}\n${s}`, (s) => `| ${s} | b |\n|---|---|\n| c | d |`, (s) => `| a | b |\n|---|---|\n| c | ${s} |`,
];
const HELD = ["one", "one two", "x", "text[^1] more", "a [link](https://x.org) b", "**bold** it", "2027", "a"];
const TYPES = [..."*_~`[]()<>!|#+-=:$@\\&;{}\"'.^/%?,0129abc \t\n", "\n\n", "```", "$$", "---", "***", "- ", "1. ", "> ", "# ", "- [ ] ", "[^1]", "[^1]:", "[^2]: x", "{: align=center}", "{:", "[x]: y", "[a]: https://x.org", "&amp;", "&#42;", "<br>", "<b>", "</b>", "<!--", "-->", "<div>", "</div>", "https://x.org", "www.a.b", "a@b.co", "@ana", "[[2027-01-02]]", "[[a: b]]", "$x$", "$5 and $6", "😀", "é", "\u200b", "|---|", "| a |", "===", "~~~", "**", "__", "~~", "==", "![", "](", "{width=30}", "💡 ", "\\\n", "  \n", "[ ] ", "[x] "];
/** Whatever is typed in a line, and wherever that is: the doc says it, in the same block, and all else in it is as it was. */
export function typedIn(seed, lines) {
  const { chance, pick, upTo } = random(seed);
  const wrong = [];
  // Nobody sees the spaces at a line's edges, and Markdown doesn't say them.
  const tidy = (text) => text.replaceAll("\u200b", "").replace(/[ \t]*\n[ \t]*/g, "\n").trim();
  const says = (doc, { id, cell }) => edits.wordsAt(doc, { id, cell })?.text;
  for (let i = 0; i < lines; i++) {
    const text = `${pick(HOLDS)(pick(HELD))}\n${chance(0.3) ? "\n[^1]: a note\n" : ""}${chance(0.2) ? "\n[one]: https://one.org\n" : ""}`;
    const doc = edits.typable(read(text));
    const shown = doc.blocks.filter((block) => !edits.isHidden(block) && block.kind !== "raw");
    const block = pick(shown);
    const at = { id: block.id, ...(block.kind === "table" && { cell: [upTo(2), upTo(2)] }) };
    const was = edits.wordsAt(doc, at);
    const typed = Array.from({ length: 1 + upTo(4) }, () => pick(TYPES)).join("");
    const from = chance(0.35) ? 0 : chance(0.4) ? was.text.length : upTo(was.text.length + 1);
    const to = chance(0.5) ? from : from + upTo(was.text.length - from + 1);
    const now = joined(part(was, 0, from), plain(typed), part(was, to));
    const next = edits.say(doc, at, now);
    const others = (of) => JSON.stringify(of.blocks.map((one) => one.id !== at.id && sourceOf(one)));
    const kept = others(next) === others(doc) && read(next.text).blocks.length === next.blocks.filter((_, n) => !isUnsaid(next.blocks, n)).length;
    if (tidy(says(next, at) ?? "\0") !== tidy(now.text) || !kept) wrong.push({ text, cell: at.cell, now: now.text, got: next.text });
  }
  return wrong;
}

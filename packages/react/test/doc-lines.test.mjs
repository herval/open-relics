// What an app is told of a doc's words, and the lists that a cell has when the app says so.

import assert from "node:assert/strict";
import test from "node:test";
import { read, sourceOf } from "../dist/editor/doc/blocks.js";
import * as edits from "../dist/editor/doc/edits.js";
import { linesOf, namesIn, partsOf, sourceIn } from "../dist/editor/doc/lines.js";
import { signsIn } from "../dist/editor/doc/table.js";
import { CODE, inlineOf, plain, STRONG } from "../dist/editor/doc/words.js";

const by = { card: (href) => href.endsWith(".pdf"), lists: true };
const lines = (doc) => linesOf(doc, doc.names);
/** A place in the doc by the words around it: "wo|rds". The last line that has them is meant. */
function place(doc, words) {
  const said = words.replace("|", "");
  const { id, cell, text } = lines(doc).findLast(({ text }) => text.includes(said));
  return { id, ...(cell && { cell }), at: text.indexOf(said) + words.indexOf("|") };
}
const shown = (doc, parts) =>
  parts.map(({ id, cell, from, to }) => lines(doc).find((line) => line.id === id && String(line.cell) === String(cell)).text.slice(from, to));

test("an app is told of each line, by its block and its cell", () => {
  const doc = read(
    '> 💡 Keep\n> going\n>\n> 💡 More\n\n- one $x$ [[2026-01-01]]\n\n```js\nlet a;\n```\n\n| a | b |\n| - | - |\n| 1<br>- 2 | c |\n{: spans="0,0:2x1"}\n\n[A file](files/a.pdf)\n\n---\n\n[ref]: https://example.com\n',
    by,
  );
  assert.deepEqual(
    lines(doc).map(({ id, things, names, ...line }) => ({ ...line, things: [...things].map(([at, { kind }]) => `${at} ${kind}`).join() })),
    [
      { kind: "text", text: "💡 Keep going", sign: 3, things: "" },
      { kind: "text", text: "💡 More", things: "" },
      { kind: "text", text: "one \ufffc \ufffc", things: "4 math,6 chip" },
      { kind: "code", lang: "js", text: "let a;", things: "" },
      { kind: "text", cell: [0, 0], text: "a", things: "" },
      { kind: "text", cell: [1, 0], text: "1\n- 2", signs: [[2, 4]], things: "" },
      { kind: "text", cell: [1, 1], text: "c", things: "" },
      { kind: "text", text: "A file", card: "files/a.pdf", things: "" },
    ],
  );
  assert.deepEqual(new Set(lines(doc).map(({ id }) => id)).size, 6);
});

test("what's between two places is told line by line", () => {
  const doc = read("One two\n\n> three\n\n| a1 | b1 |\n| - | - |\n| a2 | b2 |\n| a3 | b3 |\n\n[ref]: https://example.com\n\nlast one\n");
  const parts = (from, to, unseen = new Set()) => shown(doc, partsOf(doc, doc.names, place(doc, from), place(doc, to), unseen));
  assert.deepEqual(parts("One t|wo", "last |one"), ["wo", "three", "a1", "b1", "a2", "b2", "a3", "b3", "last "]);
  // Up to the start of a line, none of it is. Where the two are one, that's all there is.
  assert.deepEqual(parts("One t|wo", "|three"), ["wo"]);
  assert.deepEqual(parts("One t|wo", "One t|wo"), [""]);
  // Of a table it's what's between the two cells, as it's selected.
  assert.deepEqual(parts("|a2", "a3|"), ["a2", "a3"]);
  assert.deepEqual(parts("|a1", "b2|"), ["a1", "b1", "a2", "b2"]);
  // Not what's in a toggle that's shut.
  assert.deepEqual(parts("|One", "last| one", new Set([place(doc, "|three").id])), ["One two", "a1", "b1", "a2", "b2", "a3", "b3", "last"]);
});

test("a part of the Markdown is the letters that it says", () => {
  const text =
    '# Apple *pear* plum\n\n> 💡 fig **date\n> lime** `kiwi`\n\n1. nut [mango](https://example.com/mango) &amp; melon\n   - [ ] seed\\*s\n\n```js\nlet olive;\nlet grape;\n```\n\n| herb | salt |\n| :-- | --- |\n| mint<br>- basil \\| thyme | **sage** |\n';
  const doc = read(text, by);
  const { letters, text: same } = sourceIn(doc, doc.names);
  assert.equal(same, text);
  const words = ["Apple", "pear", "plum", "fig", "date", "lime", "kiwi", "nut", "mango", "melon", "seed", "olive", "grape", "herb", "salt", "mint", "basil", "thyme", "sage"];
  for (const word of words) {
    const at = text.indexOf(word);
    assert.deepEqual(shown(doc, letters(at, at + word.length)), [word]);
  }
  // All that one says is one part of it, and what's written for more than one line is in each.
  const of = (part) => shown(doc, letters(text.indexOf(part), text.indexOf(part) + part.length));
  assert.deepEqual(of("*pear* plum"), ["pear plum"]);
  assert.deepEqual(of("date\n> lime** `kiwi`\n\n1. nut"), ["date lime kiwi", "nut"]);
  assert.deepEqual(of("&amp;"), ["&"]);
  assert.deepEqual(of("seed\\*s"), ["seed*s"]);
  assert.deepEqual(of("mint<br>- basil \\| thyme"), ["mint\n- basil | thyme"]);
  assert.deepEqual(of("# "), []);
});

test("a name of the app's is one where it's written as it's read", () => {
  const known = new Set(["claude", "note:a1"]);
  const NAMES = { like: /@[a-z][\w:]*/i, has: (name) => known.has(name) };
  const all = (source) => {
    const words = inlineOf(source, {});
    return namesIn(words, NAMES).map((at) => words.text.slice(...at));
  };
  assert.deepEqual(all("@claude and (@note:a1), @claude."), ["@claude", "@note:a1", "@claude"]);
  assert.deepEqual(all("me@claude @nobody `@claude` @cl**aude** \\@claude @cl&#97;ude"), []);
  assert.deepEqual(all("**@claude** _is_ @claudes"), ["@claude"]);
});

test("a line of a cell that starts as an item does is one", () => {
  const signs = (source) => {
    const words = inlineOf(source, {}) ?? plain(source);
    return signsIn(words).map(({ at, depth, shows }) => `${"  ".repeat(depth)}${shows}${words.text.slice(at[1]).split("\n")[0]}`);
  };
  assert.deepEqual(signs("- a<br>* b<br>+ c"), ["•a", "•b", "•c"]);
  assert.deepEqual(signs("Two:<br>- [ ] a<br>- [x] b<br>- [X]"), [" a", "xb", "x"]);
  // Numbers go on from the list's first, past what's further in.
  assert.deepEqual(signs("3. a<br>1. b<br>  - in<br>  1) one<br>  1) two<br>9. c<br>- d<br>7. e"), ["3.a", "4.b", "  •in", "  1.one", "  2.two", "5.c", "•d", "7.e"]);
  assert.deepEqual(signs("1. a<br>so<br>1. b"), ["1.a", "1.b"]);
  assert.deepEqual(signs("          - far"), ["      •far"]);
  // Tables have these for other things.
  assert.deepEqual(signs("-"), []);
  assert.deepEqual(signs("-5<br>1.5 kg<br>+1<br>2026. <br>a - b"), ["2026."]);
  assert.deepEqual(signs("\\- a<br>1\\. b<br>**- c**<br>`- d`<br>&#45; e"), []);
  assert.deepEqual(signs("- **a**<br>- $x$"), ["•a", "•\ufffc"]);
});

test("a cell's list is changed as one", () => {
  const cell = (source) => read(`| a |\n| - |\n| ${source} |\n`, by);
  const own = (doc) => sourceOf(doc.blocks[0]).split("\n")[2].slice(2, -2);
  const doc = cell("- [ ] one<br>  1. two<br>- three");
  const at = (words) => place(doc, words);
  assert.equal(own(edits.ticked(doc, at("|- [ ] one"))), "- [x] one<br>  1. two<br>- three");
  const done = cell("so:<br>- [X] one");
  assert.equal(own(edits.ticked(done, place(done, "|- [X] one"))), "so:<br>- [ ] one");
  // A look is only on its words, and code too.
  const [from, to] = [at("|- [ ] one"), at("three|")];
  const bold = edits.look(doc, from, to, STRONG);
  assert.equal(own(bold), "- [ ] **one**<br>  1. **two**<br>- **three**");
  assert.ok(edits.looksLike(bold, from, to, STRONG));
  assert.equal(own(edits.look(bold, from, to, STRONG)), own(doc));
  assert.equal(own(edits.look(doc, from, to, CODE)), "- [ ] `one`<br>  1. `two`<br>- `three`");
  // What's typed leaves each item as far in as it was, and a list that's pasted is one.
  assert.equal(own(edits.put(doc, at("two|"), at("two|"), plain("!\n  2. more")).doc), "- [ ] one<br>  1. two!<br>  2. more<br>- three");
  const end = at("three|");
  assert.equal(own(edits.paste(doc, end, end, "\n- so\n  - [x] in\n\n3. on\n").doc), "- [ ] one<br>  1. two<br>- three- so<br>  - [x] in<br>3. on");
  // For an app that has none there they're letters.
  const letters = read("| a |\n| - |\n| - one |\n");
  const line = letters.blocks[0].id;
  assert.equal(own(edits.look(letters, { id: line, cell: [1, 0], at: 0 }, { id: line, cell: [1, 0], at: 5 }, STRONG)), "**- one**");
  assert.equal(linesOf(letters, letters.names).at(-1).signs, undefined);
});

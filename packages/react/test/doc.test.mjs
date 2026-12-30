import assert from "node:assert/strict";
import test from "node:test";
import { alignIn, changed, read, setBy } from "../dist/editor/doc/blocks.js";
import { choicesFor, withChoices } from "../dist/editor/doc/choices.js";
import * as edits from "../dist/editor/doc/edits.js";
import { addColumn, cellIn, sizeOf } from "../dist/editor/doc/table.js";
import { between, plain, rewritten, typed } from "../dist/editor/doc/words.js";
import { edited, lined, reads, styled, typedIn, worded } from "./doc-random.mjs";

const find = (doc, text) => doc.blocks.find((block) => edits.wordsAt(doc, { id: block.id })?.text.includes(text));
/** A place in the doc by the words around it: "wo|rds". */
function place(doc, words) {
  const at = words.indexOf("|");
  const block = find(doc, words.replace("|", ""));
  return { id: block.id, at: edits.wordsAt(doc, { id: block.id }).text.indexOf(words.replace("|", "")) + at };
}
/** What's on each side of a place, to see where the caret is. */
const caret = ({ doc, from }) => {
  const { text } = edits.wordsAt(doc, from);
  return `${text.slice(0, from.at)}|${text.slice(from.at)}`;
};

test("a doc is written again as it was, whatever is in it", () => {
  assert.deepEqual(lined(1, 6000), []);
});

test("a line says what it was meant to after any change, and the rest of it as it was written", () => {
  const { changed, wrong } = worded(1, 4000);
  assert.deepEqual(wrong.slice(0, 3), []);
  assert.ok(changed > 3000, `${changed} changes`);
  const say = (source, now) => rewritten(reads(source), now(reads(source)), reads).source;
  const end = (more) => (words) => ({ ...words, text: words.text + more, marks: [...words.marks, ...plain(more).marks] });
  assert.equal(say("__old__  _way_ &amp; `x`", end(" new")), "__old__  _way_ &amp; `x` new");
  // Only what has to be escaped is.
  assert.equal(say("It's", end(" 3*2*1 = $6, <b> and [x]")), "It's 3*2\\*1 = $6, \\<b> and [x]");
});

test("whatever is typed in a line, the doc says it", () => {
  assert.deepEqual(typedIn(1, 6000).slice(0, 3), []);
  const said = (text, now) => {
    const doc = read(text);
    return edits.say(doc, doc.blocks[0], plain(now)).text;
  };
  // Two breaks after one another are a line with nothing in it.
  assert.equal(said("- a\n", "one\n\ntwo"), "- one  \n  \\\n  two\n");
  assert.equal(said("# a\n", "F #"), "# F \\#\n");
  // With its item's sign a line may be a rule, and over its own line a heading may be a table's, or nothing.
  assert.equal(said("- a\n", "--"), "- \\--\n");
  assert.equal(said("Pros\n---\n", "Pros |"), "## Pros |\n");
  assert.equal(said("Title\n=====\n", ""), "# \n");
  assert.equal(said("Title\n=====\n", "Name"), "Name\n=====\n");
});

test("of letters that are there twice, those before the caret were put in", () => {
  assert.deepEqual(between(plain("q1lwa"), plain("q1pwq1lwa"), 4), { from: 0, was: 0, now: 4 });
  assert.deepEqual(between(plain("the end"), plain("the the end"), 8), { from: 4, was: 4, now: 8 });
  assert.deepEqual(between(plain("the end"), plain("the the end"), 4), { from: 0, was: 0, now: 4 });
  // Where the caret is after something else, the letters tell.
  assert.deepEqual(between(plain("the end"), plain("the the end"), 2), { from: 4, was: 4, now: 8 });
  assert.deepEqual(between(plain("one two"), plain("one three"), 9), { from: 5, was: 7, now: 9 });
});

test("whatever is done to a doc, its Markdown says it", () => {
  const { did, wrong } = edited(1, 250);
  assert.deepEqual(wrong.slice(0, 2), []);
  assert.ok(did > 1200, `${did} edits`);
});

/** The doc once there's another line after one, with "new" in it. */
function under(text, words) {
  const doc = read(text);
  const { doc: more, from } = edits.split(doc, place(doc, words));
  return edits.put(more, from, from, plain("new")).doc.text;
}
const type = (text, words, said) => {
  const doc = read(text);
  const at = place(doc, words);
  return edits.put(doc, at, at, plain(said)).doc.text;
};

test("a list goes in as it does, by spaces or tabs, and so does what's new in it", () => {
  assert.equal(under("- one\n    - two\n        - three\n    - more\n- four\n", "two|"), "- one\n    - two\n    - new\n        - three\n    - more\n- four\n");
  assert.equal(under("- one\n\t- two\n\t\t- three\n- four\n", "two|"), "- one\n\t- two\n\t- new\n\t\t- three\n- four\n");
  assert.equal(type("- one\n\t- two\n\t\t- three\n", "two|", "!"), "- one\n\t- two!\n\t\t- three\n");
  // A line that goes on under a tab is words like any other.
  assert.equal(type("* one\n\tand more\n", "mo|re", "o"), "* one\n\tand moore\n");
  const { did, wrong } = styled(1, 2500);
  assert.deepEqual(wrong.slice(0, 2), []);
  assert.equal(did, 2500);
});

test("a line under a quote sets all that's in it, for as long as something is", () => {
  const text = "Top\n\n> One\n>\n> Two\n{: align=center}\nEnd\n";
  const sides = (doc) => doc.blocks.map((block) => alignIn(setBy(block)?.attrs));
  const doc = read(text);
  assert.deepEqual(sides(doc), [undefined, "center", "center", undefined]);
  const [, one, two] = doc.blocks.map(({ id }) => id);
  assert.equal(under(text, "Two|"), text.replace("> Two\n{: align=center}\n", "> Two\n>\n> new\n{: align=center}\n\n"));
  assert.equal(edits.aligned(doc, [one], "right").text, text.replace("center", "right"));
  assert.equal(edits.aligned(doc, [two], undefined).text, "Top\n\n> One\n>\n> Two\n\nEnd\n");
  assert.equal(edits.remove(doc, [two]).doc.text, "Top\n\n> One\n{: align=center}\n\nEnd\n");
  assert.equal(edits.remove(doc, [one, two]).doc.text, "Top\n\nEnd\n");
  // What leaves the quote is still where it was.
  const now = edits.turn(doc, [one], "text");
  assert.equal(now.text, "Top\n\nOne\n{: align=center}\n\n> Two\n{: align=center}\nEnd\n");
  assert.deepEqual(sides(now), sides(doc));
  // In an item, or another quote.
  assert.deepEqual(sides(read("- item\n\n  > quoted\n\n  {: align=right}\n- next\n")), [undefined, "right", undefined]);
  assert.deepEqual(sides(read("> a\n>\n> > b\n>\n> {: align=center}\n>\n> c\n")), [undefined, "center", undefined]);
});

test("code that isn't closed is, before something comes after it", () => {
  const doc = read("Words\n\n```js\nlet a = 1\n");
  const [words, code] = doc.blocks;
  assert.equal(edits.nudge(doc, [code.id], -1).text, "```js\nlet a = 1\n```\n\nWords\n");
  const end = { id: code.id, at: edits.lengthOf(code, {}) };
  assert.equal(edits.insert(doc, end, [edits.newRule()]).doc.text, "Words\n\n```js\nlet a = 1\n```\n\n---\n");
  assert.equal(edits.say(doc, words, plain("More")).text, "More\n\n```js\nlet a = 1\n");
});

test("a file's lines end as they did, and new ones as those do", () => {
  assert.equal(type("One\r\ntwo\r\n", "two|", "!"), "One\r\ntwo!\r\n");
  assert.equal(under("- a\r\n- b", "b|"), "- a\r\n- b\r\n- new");
  assert.equal(under("a\r\n\r\nb\r\n", "b|"), "a\r\n\r\nb\r\n\r\nnew\r\n");
  const doc = read("a\r\n");
  const at = place(doc, "a|");
  assert.equal(edits.paste(doc, at, at, "- b\n- c\n").doc.text, "a\r\n\r\n- b\r\n- c\r\n");
});

test("what's typed is Markdown once its last sign is there", () => {
  const all = [
    ["**so**", "so"],
    ["see `x_y`", "see x_y"],
    ["[this](https://x.org)", "this"],
    ["3*2*", undefined],
    ["a_b_", undefined],
    ["costs $5 and $6", undefined],
  ];
  for (const [said, words] of all) assert.equal(typed(plain(said), said.length, reads)?.words.text, words, said);
});

test("cut and put back, a doc is as it was", () => {
  const text = "# Plan\n\nThe first line.\n\nThe second line.\n\n- an item\n- another\n";
  const doc = read(text);
  const [from, to] = [place(doc, "The |second"), place(doc, "an|other")];
  const cut = edits.cut(doc, from, to);
  assert.equal(cut.doc.text, "# Plan\n\nThe first line.\n\nThe other\n\n- an item\n".replace("other\n\n- an item", "other"));
  const back = edits.paste(cut.doc, cut.from, cut.from, "second line.\n\n- an item\n- an\n", [true, true]);
  assert.equal(back.doc.text, text);
  assert.equal(caret(back), "an|other");
});

test("what's pasted brings its links and footnotes, by names that are free", () => {
  const doc = read("Here[^1]\n\nThere\n\n[^1]: Mine\n\n[ref]: https://mine.org\n");
  const at = place(doc, "There|");
  const { text } = edits.paste(doc, at, at, "A [link][ref] and a note[^1]\n\n[ref]: https://theirs.org\n[^1]: Theirs\n").doc;
  assert.equal(text, "Here[^1]\n\nThereA [link](https://theirs.org) and a note[^2]\n\n[^1]: Mine\n\n[ref]: https://mine.org\n\n[^2]: Theirs\n");
  // The same one isn't there twice.
  const again = edits.paste(doc, at, at, "And again[^1]\n\n[^1]: Mine\n").doc;
  assert.equal(again.text, "Here[^1]\n\nThereAnd again[^1]\n\n[^1]: Mine\n\n[ref]: https://mine.org\n");
});

test("somebody else's change leaves the blocks that they didn't change the ones they were", () => {
  const was = read("# Plan\n\nMine\n\nTheirs\n\nSame\n\nSame\n");
  const now = changed(was, "# Plan\n\nAbove\n\nMine\n\nTheirs, changed\n\nSame\n\nSame\n");
  const ids = (doc) => doc.blocks.map(({ id }) => id);
  const [plan, mine, theirs, ...same] = ids(was);
  assert.deepEqual(ids(now).filter((_, i) => i !== 1), [plan, mine, theirs, ...same]);
  assert.ok(!ids(was).includes(ids(now)[1]));
});

test("a letter in a long list changes its item only, and a line with marks upon marks is changed as Markdown", () => {
  const doc = read(Array.from({ length: 5000 }, (_, i) => `- item ${i}\n`).join(""));
  const now = edits.say(doc, doc.blocks[2500], plain("mine"));
  assert.deepEqual(now.blocks.flatMap((block, i) => (block === doc.blocks[i] ? [] : [i])), [2500]);
  // How each of hundreds goes with each of the others would take minutes to tell.
  const marked = (n) => {
    const { blocks, names } = read(`${"<mark>".repeat(n)}a${"</mark>".repeat(n)} end\n`);
    return edits.typesIn(blocks[0], names);
  };
  assert.deepEqual([marked(30), marked(300)], [true, false]);
});

test("a table that says it's wider than it is stays as wide as it is", () => {
  const doc = read('| a | b |\n|---|---|\n| c | d |\n{: spans="0,0:1x49999999"}\n');
  const [table] = doc.blocks;
  assert.deepEqual(sizeOf(addColumn(table, 1)), { rows: 2, columns: 3 });
});

test("a cell is the one that says the same, wherever somebody else has it now", () => {
  const table = (text) => read(text).blocks[0];
  const was = table("| a | b |\n|---|---|\n| one | two |\n| three | four |\n");
  const now = table("| b | new | a |\n|---|---|---|\n| x | y | z |\n| two | | one |\n| four | | three, now |\n");
  for (const [cell, to] of [[[0, 0], [0, 2]], [[1, 0], [2, 2]], [[1, 1], [2, 0]], [[2, 0], [3, 2]]]) assert.deepEqual(cellIn(was, now, cell), to, String(cell));
  assert.equal(cellIn(was, table("| a | b |\n|---|---|\n| one | two |\n"), [2, 0]), undefined);
});

test("what a toggle that's shut has in it isn't joined to, or taken out, unseen", () => {
  const doc = read("- > Why\n  - Secret\n\nAfter\n");
  const [why, secret, after] = doc.blocks;
  const unseen = new Set([secret.id]);
  assert.equal(edits.back(doc, after.id, unseen).doc.text, "- > WhyAfter\n  - Secret\n");
  assert.equal(edits.back(doc, after.id).doc.text, "- > Why\n  - SecretAfter\n");
  const [from, to] = [{ id: why.id, at: 1 }, { id: after.id, at: 2 }];
  assert.equal(edits.cut(doc, from, to, unseen).doc.text, "- > Wter\n  - Secret\n");
  // With the whole of it selected it's all gone.
  assert.equal(edits.cut(doc, { id: why.id, at: 0 }, { id: after.id, at: 5 }, unseen).doc.text, "");
});

test("a label's choices are in one block, and the others in it are as they were", () => {
  const doc = read("[[Status: Doing]]\n\n```choices\nStatus: To do | Doing:blue\nSize:  S |  M\n```\n");
  const [list] = choicesFor(doc).filter(({ name }) => name === "Status");
  assert.deepEqual(list.options.map(({ label, hue }) => [label, hue]), [["To do", undefined], ["Doing", "blue"]]);
  const now = withChoices(doc, { ...list, options: [...list.options, { label: "Done", hue: "green" }] });
  assert.equal(now.text, "[[Status: Doing]]\n\n```choices\nStatus: To do | Doing:blue | Done:green\nSize:  S |  M\n```\n");
});

test("a doc with nothing to show has a line to type in, which its Markdown doesn't say", () => {
  for (const text of ["", "\n", "```choices\nA: b\n```\n"]) {
    const doc = edits.typable(read(text));
    assert.equal(doc.text, text);
    const line = doc.blocks.at(-1);
    assert.equal(edits.isHidden(line), false);
    const { doc: now } = edits.put(doc, { id: line.id, at: 0 }, { id: line.id, at: 0 }, plain("Hi"));
    assert.equal(now.text, text.trim() ? `${text}\nHi\n` : "Hi\n");
  }
});

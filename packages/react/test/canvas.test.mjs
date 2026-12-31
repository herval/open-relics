import assert from "node:assert/strict";
import test from "node:test";
import { readCanvas } from "../dist/canvas.js";
import { boardAt, idIn, modelOf, noteAt, ORDER, rowIn, STACK } from "../dist/editor/canvas/codec.js";
import * as edits from "../dist/editor/canvas/edits.js";
import { orderIn } from "../dist/editor/rows.js";
import { exported, orders } from "./canvas-files.mjs";
import { open, random, sound } from "./canvas-random.mjs";
import { lines } from "./editor-app.mjs";

const [CART, PAY, DONE, BOARD] = ["cart", "pay", "done", "board"].map((name) => `screens/${name}.html`);
const placeOf = (rows, path) => {
  const { x, y, w, h, page } = edits.thingsOf(modelOf(rows)).find((thing) => thing.path === path);
  return [x, y, w, h, page];
};
const raw = (on) => on.json();

test("only what's changed is written again", () => {
  const files = orders();
  // With what no reader can show.
  const was = files["canvas.json"].replace('"notes": {', '"notes": {\n    "odd":  "not a note",');
  const on = open({ ...files, "canvas.json": was });
  assert.equal(on.now(), was);
  on.edit(edits.placed(on.live.rows, new Map([[noteAt("why"), { x: 40, y: 720 }]])));
  assert.deepEqual(lines(was, on.now()), {
    out: ['    "why":  { "x": 0, "y": 700, "w": 260, "text": "The total stays in view.", "fill": "yellow" },'],
    in: ['    "why":  { "x": 40, "y": 720, "w": 260, "text": "The total stays in view.", "fill": "yellow" },'],
  });
  on.edit(edits.change(on.live.rows, [boardAt(CART)], { title: "Basket" }));
  assert.match(on.now(), /"screens\/cart\.html": \{ "x": 0, "y": 0, "w": 390, "h": 640, {3}"x-mine": true, "title": "Basket" \}/);
  on.live.undo();
  on.live.undo();
  on.hear();
  assert.equal(on.now(), was, "All undone, it's as somebody wrote it");
});

test("what goes by another screen's place stays where it is when that moves, or goes", () => {
  const on = open(orders());
  const { live } = on;
  assert.deepEqual(placeOf(live.rows, boardAt(DONE)), [940, 0, 390, 640, "app"]);
  on.edit(edits.placed(live.rows, new Map([[boardAt(PAY), { x: 900, y: 300 }]])));
  assert.deepEqual(placeOf(live.rows, boardAt(DONE)), [940, 0, 390, 640, "app"]);
  // Which it says, now that it has to.
  assert.deepEqual(raw(on).boards[DONE], { w: 390, h: 640, title: "Done", radius: 24, x: 940 });
  assert.deepEqual(raw(on).boards[BOARD], { page: "shop", w: 900, h: 600, title: "Board", expand: "fill" });
  const other = open(orders());
  other.edit(edits.removed(other.live.rows, [boardAt(PAY)]));
  assert.deepEqual(placeOf(other.live.rows, boardAt(DONE)), [940, 0, 390, 640, "app"]);
  // One that has no page is on the first, whichever that is.
  const pages = open(orders());
  pages.edit(edits.movePage(pages.live.rows, "app", 1));
  assert.deepEqual(raw(pages).pages.map(({ id }) => id), ["shop", "app"]);
  for (const path of [boardAt(CART), noteAt("why")]) assert.equal(placeOf(pages.live.rows, path)[4], "app");
});

test("two people who change a canvas at once both keep what they did", () => {
  const on = open(orders());
  on.edit(edits.placed(on.live.rows, new Map([[boardAt(CART), { x: -200 }]])));
  const theirs = JSON.parse(orders()["canvas.json"]);
  theirs.boards[CART].title = "Theirs";
  theirs.notes.why.text = "Theirs too";
  theirs.boards["screens/new.html"] = { x: 0, y: 2000, w: 390, h: 640 };
  theirs.order.splice(1, 0, "screens/new.html");
  on.theirs(JSON.stringify(theirs), { "screens/new.html": "<h1>New</h1>" });
  const now = raw(on);
  assert.deepEqual([now.boards[CART].x, now.boards[CART].title, now.notes.why.text], [-200, "Theirs", "Theirs too"]);
  assert.deepEqual(now.order, [CART, "screens/new.html", PAY, DONE, BOARD]);
  on.live.undo();
  on.hear();
  assert.deepEqual([raw(on).boards[CART].x, raw(on).boards[CART].title], [0, "Theirs"], "What's undone is one's own");
});

test("a canvas whose screens and notes are lists keeps those", () => {
  const files = exported();
  const on = open(files);
  const was = files["canvas.json"];
  const { rows } = on.live;
  const [title, one, two] = modelOf(rows).annotations.map(({ id }) => noteAt(id));
  on.edit(edits.change(rows, [two], { text: "Two, now" }));
  assert.equal(on.now(), was.replace('"text": "Two"', '"text": "Two, now"'));
  on.edit(edits.removed(on.live.rows, [one, title]));
  on.edit(edits.nudged(on.live.rows, DONE, -1));
  assert.deepEqual(Object.keys(raw(on)), ["title", "artboards", "annotations"]);
  assert.deepEqual(raw(on).artboards.map(({ file }) => file), [CART, DONE, PAY]);
  assert.deepEqual(raw(on).annotations, [{ x: 300, y: 700, text: "Two, now" }]);
  // Somebody else's note before it doesn't make it another one.
  const more = raw(on);
  more.annotations.unshift({ x: 1, y: 2, text: "Theirs" });
  on.theirs(JSON.stringify(more));
  on.edit(edits.change(on.live.rows, [two], { bold: true }));
  assert.deepEqual(raw(on).annotations, [{ x: 1, y: 2, text: "Theirs" }, { x: 300, y: 700, text: "Two, now", bold: true }]);
  while (on.live.undoes) on.live.undo();
  on.hear();
  assert.deepEqual(raw(on).annotations.map(({ text }) => text), ["Theirs", "Three steps", "One", "Two"]);
});

test("a new screen looks as the one beside it, and runs none of its scripts", () => {
  const files = orders();
  const on = open(files);
  const { rows } = on.live;
  const name = edits.freeName("Gift card", []);
  const file = edits.fileFor(name, CART, Object.keys(files));
  // Somebody else may have one by the same name by now, which this one doesn't take the place of.
  assert.match(file, /^screens\/gift-card-[a-z\d]{6}\.html$/);
  assert.notEqual(edits.fileFor(name, CART, Object.keys(files)), file);
  const html = edits.blankScreen("Gift & card", 640, files[CART]);
  assert.match(html, /<title>Gift &amp; card<\/title>\n<link rel="stylesheet" href="\.\.\/css\/app\.css">\n<style>\.row b/);
  assert.match(html, /<body class="app">\n<h1>Gift &amp; card<\/h1>\n<p>Text<\/p>\n<\/body>\n<\/html>\n$/);
  assert.doesNotMatch(html, /script/);
  assert.doesNotMatch(edits.blankScreen("A", 640, '<body onload="go()" class=x><p>B'), /onload|<p>B/);
  assert.match(edits.blankScreen("A", 640), /<!doctype html>[^]*<h1>A<\/h1>/);
  const box = edits.nextPlace(modelOf(rows), "app", { w: 390, h: 640 });
  assert.deepEqual(box, { x: 1410, y: 0, w: 390, h: 640 });
  on.edit(edits.addScreen(rows, { file, html, name, page: "app", box, after: CART }));
  assert.deepEqual(orderIn(on.live.rows, ORDER), [CART, file, PAY, DONE, BOARD]);
  assert.deepEqual(placeOf(on.live.rows, boardAt(DONE)), [940, 0, 390, 640, "app"]);
  sound(on.all());
});

test("a copy has a file and a name of its own, and what goes takes its file along", () => {
  const files = orders();
  const on = open(files);
  const both = [boardAt(PAY), noteAt("why")];
  const { changes, made } = edits.pasted(on.live.rows, edits.taken(on.live.rows, both), "app", Object.keys(files));
  on.edit(changes);
  const [screen] = made.filter((path) => path.startsWith("canvas.json/boards/"));
  const copy = idIn(screen, "boards");
  assert.match(copy, /^screens\/pay-[a-z\d]{6}\.html$/);
  assert.equal(on.live.rows.get(copy), files[PAY]);
  assert.equal(rowIn(on.live.rows, screen).title, "Pay 2");
  assert.deepEqual(orderIn(on.live.rows, ORDER), [CART, PAY, copy, DONE, BOARD]);
  // They're as far from one another as they were, and over nothing else.
  const [a, b] = both.map((path) => placeOf(on.live.rows, path));
  const [c, d] = [screen, made.find((path) => path !== screen)].map((path) => placeOf(on.live.rows, path));
  assert.deepEqual([d[0] - c[0], d[1] - c[1]], [b[0] - a[0], b[1] - a[1]]);
  sound(on.all());
  on.edit(edits.removed(on.live.rows, [boardAt(PAY)]));
  assert.equal(on.all()[PAY], undefined);
  // It opened there.
  assert.deepEqual(raw(on).launch, { view: "canvas" });
  on.edit(edits.removePage(on.live.rows, "shop"));
  assert.deepEqual([on.all()[BOARD], raw(on).notes.ask, raw(on).pages.length], [undefined, undefined, 1]);
  for (let i = 0; i < 3; i++) on.live.undo();
  on.hear();
  const all = on.all();
  assert.deepEqual(Object.fromEntries(Object.keys(files).map((path) => [path, all[path]])), files);
  assert.equal(all[copy], undefined);
  // A copy of a copy goes by the same name.
  const again = edits.pasted(on.live.rows, [{ box: { x: 0, y: 0, w: 1, h: 1 }, row: {}, screen: { file: PAY.replace(".", "-ab12cd."), html: "", name: "Pay 2" } }], "app", [...Object.keys(all), PAY.replace(".", "-ab12cd.")]);
  assert.match(idIn(again.made[0], "boards"), /^screens\/pay-[a-z\d]{6}\.html$/);
});

test("a section goes under what's on it", () => {
  const on = open(orders());
  const { path, changes } = edits.addNote(on.live.rows, "app", { ...edits.NEW.section, x: -40, y: 660, fill: "blue" });
  on.edit(changes);
  assert.equal(noteAt(orderIn(on.live.rows, STACK)[0]), path);
  assert.equal(Object.keys(raw(on).notes)[0], path.split("/").at(-1));
  // To the front of those on its page. Of the others', nothing is said.
  const stack = () => readCanvas(on.now()).annotations.map(({ id, page }) => [id, page]);
  const was = stack();
  on.edit(edits.stacked(on.live.rows, [noteAt("t"), noteAt("box")], true).changes);
  assert.deepEqual(stack().filter(([, page]) => page === "app").slice(-2).map(([id]) => id), ["t", "box"]);
  assert.deepEqual(stack().map(([id, page], i) => (page === "app" ? i : id)), was.map(([id, page], i) => (page === "app" ? i : id)));
  assert.deepEqual(edits.stacked(on.live.rows, [noteAt("box")], true).changes, {});
  // And they stay there, whatever else is undone.
  const now = stack();
  on.edit(edits.change(on.live.rows, [noteAt("why")], { bold: true }));
  on.live.undo();
  on.hear();
  assert.deepEqual(stack(), now);
  on.live.undo();
  on.live.undo();
  on.hear();
  assert.equal(on.now(), orders()["canvas.json"]);
});

test("a screen that's cut and put back has the file that it had, which others have links to", () => {
  const files = { ...orders(), "canvas.json": orders()["canvas.json"].replaceAll("screens/done.html", "index.html") };
  for (const file of [PAY, "index.html"]) {
    const on = open(files);
    const what = edits.taken(on.live.rows, [boardAt(file)]);
    on.edit(edits.removed(on.live.rows, [boardAt(file)]));
    const put = () => edits.pasted(on.live.rows, what, "shop", Object.keys(on.all()));
    on.edit(put().changes);
    assert.equal(on.all()[file], files[file]);
    assert.equal(raw(on).boards[file].page, "shop");
    // The canvas opened at the first of them, and does again.
    assert.deepEqual(raw(on).launch, { view: "focused", file: PAY });
    sound(on.all());
    // Once more it's another one: that's there now.
    assert.notDeepEqual(put().made, [boardAt(file)]);
  }
  // Where another file has its name by now, that stays.
  const on = open(orders());
  const what = edits.taken(on.live.rows, [boardAt(PAY)]);
  on.edit(edits.removed(on.live.rows, [boardAt(PAY)]));
  on.theirs(on.now(), { [PAY]: "<h1>Theirs</h1>" });
  on.edit(edits.pasted(on.live.rows, what, "app", Object.keys(on.all())).changes);
  assert.equal(on.all()[PAY], "<h1>Theirs</h1>");
  assert.equal(Object.values(on.all()).filter((text) => text === orders()[PAY]).length, 1);
});

test("two people who type in one note, or one name, both have their words in it", () => {
  const on = open(orders());
  const { live } = on;
  const theirs = (change) => {
    const all = raw(on);
    change(all);
    on.theirs(JSON.stringify(all));
  };
  on.edit(edits.change(live.rows, [noteAt("why")], { text: "The total stays in view. Mine", fill: "blue" }), "typing");
  on.edit(edits.change(live.rows, [boardAt(PAY)], { title: "Pay now" }));
  on.edit(edits.entitled("Orders, mine"));
  const was = JSON.parse(orders()["canvas.json"]);
  was.notes.why = { ...was.notes.why, text: "THEIRS. The total stays in view.", x: 9, fill: "red" };
  was.boards[PAY].title = "1. Pay";
  was.title = "All orders";
  on.theirs(JSON.stringify(was));
  const now = raw(on);
  assert.deepEqual(now.notes.why, { x: 9, y: 700, w: 260, text: "THEIRS. The total stays in view. Mine", fill: "blue" });
  assert.deepEqual([now.boards[PAY].title, now.title], ["1. Pay now", "All orders, mine"]);
  // What's undone is one's own of it.
  for (let i = 0; i < 3; i++) live.undo();
  on.hear();
  const back = raw(on);
  assert.deepEqual([back.notes.why.text, back.notes.why.x, back.boards[PAY].title, back.title], ["THEIRS. The total stays in view.", 9, "1. Pay", "All orders"]);
  assert.deepEqual(on.said, []);
  theirs((all) => (all.notes.t.text = "Theirs"));
  assert.equal(raw(on).notes.t.text, "Theirs");
});

test("a canvas that's written in an odd way is drawn as its reader draws it, and stays as it is", () => {
  const all = [
    ...[5, true, false, "words", null, [{ text: "In no list that's read" }]].map((notes) => ({ boards: { "a.html": {} }, notes })),
    ...[5, "none", { a: { text: "A" } }].map((annotations) => ({ artboards: [{ file: "a.html" }], annotations })),
    { boards: { "a.html": {} }, notes: { a: null, b: 5, c: [1], d: { text: 5, x: "1", w: -4, size: -20, kind: 5 } }, pages: 5, order: 5, launch: 5 },
    // Screens that are a list have their order, whatever else says one.
    { artboards: ["a", "b"].map((name) => ({ file: `${name}.html` })), order: ["b.html"] },
  ];
  for (const one of all) {
    const text = JSON.stringify(one);
    const on = open({ "canvas.json": text, "a.html": "<h1>A</h1>", "b.html": "<h1>B</h1>" });
    const drawn = (model) => [model.screens, model.annotations.map(({ id: _, ...note }) => note)];
    const both = () => assert.deepEqual(drawn(modelOf(on.live.rows)), drawn(readCanvas(on.now())), text);
    both();
    on.edit(edits.addNote(on.live.rows, "p1", { text: "New", x: 1, y: 2 }).changes);
    both();
    assert.ok(readCanvas(on.now()).annotations.some(({ data }) => data.text === "New"), text);
    on.edit(edits.nudged(on.live.rows, "a.html", 1));
    both();
    while (on.live.undoes) on.live.undo();
    on.hear();
    assert.equal(on.now(), text, "All undone, it's as it was");
  }
});

test("notes whose names are numbers are on top of others where they're put", () => {
  const files = {
    "canvas.json": `{
  "boards": {},
  "notes": {
    "title": { "text": "Steps" },
    "3": { "text": "Three" },
    "1": { "text": "One" },
    "2": { "text": "Two" }
  }
}
`,
  };
  const on = open(files);
  // The way that a file is read, those come first.
  const drawn = () => readCanvas(on.now()).annotations.map(({ data }) => data.text);
  assert.deepEqual(drawn(), ["One", "Two", "Three", "Steps"]);
  on.edit(edits.change(on.live.rows, [noteAt("2")], { x: 4 }));
  assert.equal(on.now(), files["canvas.json"].replace('{ "text": "Two" }', '{ "text": "Two", "x": 4 }'));
  const { changes, made } = edits.stacked(on.live.rows, [noteAt("1")], true);
  on.edit(changes);
  assert.deepEqual(drawn(), ["Two", "Three", "Steps", "One"]);
  assert.deepEqual(modelOf(on.live.rows).annotations.map(({ data }) => data.text), drawn());
  assert.equal(rowIn(on.live.rows, made[0]).text, "One", "It goes by another name now");
  assert.deepEqual(edits.stacked(on.live.rows, made, true).changes, {});
  // A section is under what isn't one: nothing else has to change for it.
  on.edit(edits.addNote(on.live.rows, "p1", { kind: "section", text: "Round them" }).changes);
  assert.deepEqual(Object.keys(raw(on).notes).slice(0, 2), ["2", "3"]);
  while (on.live.undoes) on.live.undo();
  on.hear();
  assert.equal(on.now(), files["canvas.json"]);
});

test("places and sizes that no screen has don't stop anything", () => {
  const FAR = 1e308;
  const on = open({
    "canvas.json": JSON.stringify({
      boards: { "a.html": { x: FAR, w: FAR, h: 10 }, "b.html": { w: 10, h: 10 }, "c.html": {} },
      notes: { a: { text: "A", x: -FAR, w: 0, size: -20 }, b: { text: "B", kind: "title1", size: 0, maxW: 0 }, c: { text: "C", w: -5, h: 0 } },
    }),
    ...Object.fromEntries(["a.html", "b.html", "c.html"].map((path) => [path, "<h1>A</h1>"])),
  });
  for (const { x, y, w, h } of edits.thingsOf(modelOf(on.live.rows)))
    assert.ok([x, y, w, h].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e7) && w > 0 && h > 0, `${x}, ${y}, ${w}, ${h}`);
  on.edit(edits.placed(on.live.rows, new Map([[boardAt("a.html"), { x: 0 }]])));
  on.edit(edits.nudged(on.live.rows, "b.html", -1));
  on.edit(edits.removed(on.live.rows, [boardAt("a.html")]));
  sound(on.all());
});

test("a title is as large as its row lets it be, and a note as tall as its lines", () => {
  const sizes = (notes) => readCanvas(JSON.stringify({ boards: {}, notes })).annotations.map(({ w, h, size }) => ({ w, h, size }));
  const title = (text, more) => sizes({ a: { kind: "title1", text, ...more } })[0];
  const plain = title("Guests can pay without an account");
  assert.equal(plain.size, 72, "One that doesn't say how large");
  assert.ok(plain.w > 1050 && plain.w < 1300, `About as wide as a browser draws it, and not ${plain.w}`);
  assert.deepEqual(title("Guests can pay without an account", { maxW: 2640 }), plain, "There's room for it");
  const tight = title("Guests can pay without an account", { maxW: 600 });
  assert.equal(tight.w, 600);
  assert.ok(tight.size > 34 && tight.size < 40, `As large as fits, and not ${tight.size}`);
  assert.ok(title("お会計は三つの画面で", { size: 50 }).w >= 500, "Letters that are squares");
  const [one, many, wrapped, own] = sizes({ a: { text: "One" }, b: { text: "One\n".repeat(9) }, c: { text: "Some words ".repeat(30) }, d: { text: "One", h: 60 } });
  assert.deepEqual([one.w, one.h, one.size], [220, 120, 18]);
  assert.equal(many.h, 32 + 10 * 22.5);
  assert.ok(wrapped.h > 300, "Lines that are broken");
  assert.equal(own.h, 60);
});

test("a long list of notes that have no names is read at once", () => {
  const note = (i) => ({ text: `Note ${i}`, x: i, y: i });
  const annotations = Array.from({ length: 4000 }, (_, i) => note(i));
  const on = open({ "canvas.json": JSON.stringify({ artboards: [], annotations }) });
  const names = () => modelOf(on.live.rows).annotations.map(({ id }) => id);
  const was = names();
  const from = performance.now();
  on.theirs(JSON.stringify({ artboards: [], annotations: [{ text: "New" }, ...annotations.map((one, i) => (i % 2 ? { ...one, x: -1 } : one))] }));
  assert.ok(performance.now() - from < 2000, "It takes too long");
  assert.deepEqual(names().slice(1), was, "Each goes by the name that it had");
});

test("a canvas says what it can't hold", () => {
  const notes = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`n${i}`, { text: `${i}` }]));
  const on = open({ "canvas.json": JSON.stringify({ boards: {}, notes }) });
  assert.equal(on.edit(edits.addNote(on.live.rows, "p1", { text: "More" }).changes), false);
  assert.deepEqual(on.said, ["A canvas holds up to 1,000 notes."]);
  assert.equal(on.edit(edits.change(on.live.rows, [noteAt("n0")], { text: "Other" })), true);
});

test("whatever two people do to a canvas, its files say it", () => {
  for (let seed = 0; seed < 100; seed++)
    for (const options of [{}, { listed: true }, { alone: true }, { listed: true, alone: true }])
      try {
        random(seed, options);
      } catch (error) {
        error.message = `${seed} ${JSON.stringify(options)}: ${error.message}`;
        throw error;
      }
});

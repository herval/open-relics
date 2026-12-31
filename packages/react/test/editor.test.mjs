import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { decodeFiles, encodeFiles } from "@open-relics/react";
import { mergeRow, mergeRows, RelicEditor } from "@open-relics/react/editor";
import { Store as Board } from "../dist/editor/frame/board/store.js";
import { restacked } from "../dist/editor/frame/board/rules.js";
import { added, moved, removed, Store as Deck } from "../dist/editor/frame/deck/store.js";
import { JsonFile } from "../dist/editor/json.js";
import { applied, changesIn, undoing } from "../dist/editor/rows.js";
import { Session } from "../dist/editor/session.js";
import { apart, carried, words, woven } from "../dist/editor/weave.js";
import { simulate } from "./editor-session.mjs";

const rowsOf = (rows) => new Map(Object.entries(rows));
const plain = (rows) => Object.fromEntries(rows);

test("two changes to one text are both kept", () => {
  const was = "<h1>Plan</h1><p>Three bets, one quarter</p>";
  const both = (one, other) => [woven(was, one, other), woven(was, other, one)];
  const all = "<h1>Plan B</h1><p>Four bets, two quarters</p>";
  // On both sides of the other's.
  const mine = was.replace("Plan", "Plan B").replace("one quarter", "two quarters");
  assert.deepEqual(both(mine, was.replace("Three", "Four")), [all, all]);
  assert.deepEqual(both(was, all), [all, all]);
  // The same words: those of whoever was first to have them saved.
  assert.equal(woven(was, was.replace("Plan", "Q3"), was.replace("Plan", "Q4")), was.replace("Plan", "Q4"));
  // Put in at one place, one after the other. Once, where one of them went on from the other's.
  const [ours, theirs] = ["quarter, ours</p>", "quarter, theirs</p>"].map((end) => was.replace("quarter</p>", end));
  for (const text of both(ours, theirs)) assert.ok(text.includes("ours") && text.includes("theirs"), text);
  const on = was.replace("quarter</p>", "quarter, or two</p>");
  assert.deepEqual(both(was.replace("quarter</p>", "quarter, or</p>"), on), [on, on]);
  // A tag is one thing: neither of them can come out broken.
  const styled = was.replace("<h1>", '<h1 class="a b">');
  assert.deepEqual(both(styled, was.replace("Plan", "Q3")), Array(2).fill(styled.replace("Plan", "Q3")));
});

test("a part that one moves while the other types in it is there once, with the words", () => {
  const slide = (...parts) => `<section id="s">\n${parts.map((part) => `  ${part}\n`).join("")}</section>\n`;
  const [h, a, b] = ["<h2>Boats</h2>", "<p>The last one leaves at ten</p>", "<p>Bring a warm coat</p>"];
  const list = (...items) => `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;
  const l = list("Rope", "Lamp", "Chart");
  const more = (part) => part.replace(/(<\/li><\/ul>|<\/\w+>)$/, ", please$1");
  const was = slide(h, a, b, l);
  const each = (moved, typed, both, from = was) => {
    assert.equal(woven(from, moved, typed), both);
    assert.equal(woven(from, typed, moved), both);
  };
  each(slide(h, b, a, l), slide(h, more(a), b, l), slide(h, b, more(a), l));
  each(slide(h, b, a, l), slide(h, a, more(b), l), slide(h, more(b), a, l));
  each(slide(l, h, a, b), slide(h, a, b, more(l)), slide(more(l), h, a, b));
  each(slide(b, a, l, h), slide(more(h), more(a), more(b), more(l)), slide(more(b), more(a), more(l), more(h)));
  // One of a list, and one that has been typed in by whoever moved it.
  each(
    slide(h, a, b, list("Lamp", "Rope", "Chart")),
    slide(h, a, b, list("Rope, long", "Lamp", "Chart")),
    slide(h, a, b, list("Lamp", "Rope, long", "Chart")),
  );
  each(
    slide(h, b, a.replace("ten", "nine"), l),
    slide(h, more(a), b, l),
    slide(h, b, more(a).replace("ten", "nine"), l),
  );
  // A picture, which has no end tag.
  const [img, wide] = [" ", ' style="width: 900px" '].map((says) => `<img src="media/a.png"${says}alt="">`);
  each(slide(img, h, a), slide(h, a, wide), slide(wide, h, a), slide(h, a, img));
  // From one of a layout's columns to the other.
  const box = (name, ...parts) => `<div data-or-box="${name}">\n${parts.map((part) => `  ${part}\n`).join("")}  </div>`;
  const laid = (left, right) => slide(h, box("row", box("column", ...left), box("column", ...right)));
  each(laid([], [a, b, l]), laid([more(a)], [b, l]), laid([], [more(a), b, l]), laid([a], [b, l]));
  // Both move it, past two: it goes where whoever was first to have that saved has put it.
  const c = "<p>There's tea on board</p>";
  const [mid, end] = [slide(h, b, a, l, c), slide(h, b, l, c, a)];
  assert.equal(woven(mid, slide(a, h, b, l, c), end), end);
  assert.equal(woven(mid, end, slide(a, h, more(b), l, c)), slide(a, h, more(b), l, c));
  // One takes out what the other types in: as whoever was first to have that saved has it.
  const [less, typed] = [slide(h, b, l), slide(h, more(a), b, l)];
  assert.deepEqual([woven(was, less, typed), woven(was, typed, less)], [typed, less]);
  // Two layouts at once: the first that was saved, with the words of both, and nothing left open.
  const [left, right] = [
    laid([more(a)], [b, l]).replace(/"column"/, '"column" style="margin-top: -8px"'),
    laid([], [a, b, more(l)]),
  ];
  assert.equal(woven(was, left, right), laid([], [more(a), b, more(l)]));
  assert.equal(woven(was, right, left), left.replace(l, more(l)));
  // A layout's empty place that one types in, while the other gives it another look or fills in its picture.
  const place = (says, style) => `<p data-or-new="layout" style="${style}">${says}</p>`;
  each(
    slide(h, place("Hi", "a: 1")),
    slide(h, place("", "a: 2")),
    slide(h, place("Hi", "a: 2")),
    slide(h, place("", "a: 1")),
  );
  const like = (layout, ...parts) => slide(...parts).replace(">", ` data-or-layout="${layout}">`);
  const hole = (side) => `<div data-or-box="picture" data-or-new="layout" style="${side}: 0"></div>`;
  const put = like("text-picture", h, more(a), img);
  assert.equal(woven(like("text-picture", h, a, hole("right")), like("picture-text", h, a, hole("left")), put), put);
  // All of a large slide changed, and one part of it.
  const large = (what, more) =>
    slide(...Array.from({ length: 300 }, (_, i) => `<p>${i} ${what} at the pier${i === 7 ? more : ""}</p>`));
  each(large("boats", ""), large("ferries", ", or eight"), large("boats", ", or eight"), large("ferries", ""));
  // So with boxes in boxes, each of which could be any of the others.
  const boxes = (what, more, at = "") =>
    at.length === 3
      ? `<p>${at} ${what} at the pier${at === "425" ? more : ""}</p>`
      : `<div>${Array.from({ length: 8 }, (_, i) => boxes(what, more, at + i)).join("")}</div>`;
  const [boats, ferries] = ["boats", "ferries"].map((what) => (more) => slide(boxes(what, more)));
  each(boats(""), ferries(", or eight"), boats(", or eight"), ferries(""));
  // One of two that are the same is taken out, and the other isn't moved by that.
  const [blank, filled] = ["<p></p>", "<p>New</p>"];
  assert.equal(woven(slide(blank, a, blank), slide(a, blank), slide(filled, a, blank)), slide(filled, a, blank));
});

for (const [way, both] of Object.entries({ "word by word": words, "element by element": woven }))
  test(`so are two to a long one, ${way}, and what can't be is said`, () => {
    const file = (says) => `<h1>Trip</h1>\n${Array.from({ length: 900 }, (_, i) => `<p>Line ${i} ${says} this.</p>\n`).join("")}`;
    const [was, all] = [file("says"), file("tells")];
    // Each line of it changed by one, and a word, a line or some lines by the other.
    for (const [out, put] of [
      ["Line 200", "Row 200"],
      ["<p>Line 1 ", "<p>News</p>\n<p>And more</p>\n<p>Line 1 "],
      ["Trip</h1>\n", "Our trip</h1>\n<p>In spring</p>\n"],
    ]) {
      const [other, want] = [was, all].map((text) => text.replace(out, put));
      assert.ok(both(was, all, other) === want && both(was, other, all) === want, put);
    }
    // One that's gone stays so.
    const line = (says) => `<p>Line 700 ${says} this.</p>\n`;
    assert.ok(both(was, all, was.replace(line("says"), "")) === all.replace(line("tells"), ""));
    // A line that's put in before the one that somebody types in, which looks much the same.
    const list = "<ul>\n  <li>Bread</li>\n  <li>Water</li>\n</ul>\n";
    const typed = list.replace("Water", "Water, still");
    for (const line of ["  <li>Bread</li>\n", "  <li>Wine</li>\n", "  <li>Water, warm</li>\n"])
      assert.equal(both(list, typed, list.replace("  <li>Water", `${line}  <li>Water`)), typed.replace("  <li>Water", `${line}  <li>Water`), line);
    // What two typed instead of the same words can't both be there: the one whose it isn't is told.
    let lost = 0;
    // A line put in before the one that somebody types in, and the one after it taken out: that one is as it was.
    const menu = "<p>Bread at one</p>\n<p>Rye at two</p>\n<p>Soup at three</p>\n<p>Cake at four</p>\n";
    const [dark, tea] = [menu.replace("Rye", "Dark rye"), menu.replace("<p>Rye", "<p>Tea at noon</p>\n<p>Rye").replace("<p>Soup at three</p>\n", "")];
    for (const [one, other] of [[dark, tea], [tea, dark]]) assert.equal(both(menu, one, other, () => lost++), tea.replace("Rye", "Dark rye"));
    assert.equal(lost, 0);
    const one = (text) => both("<h1>Plan</h1>\n<p>Three bets</p>", ...text, () => lost++);
    assert.equal(one(["<h1>Q3</h1>\n<p>Three bets, or two</p>", "<h1>Q4</h1>\n<p>Three bets</p>"]), "<h1>Q4</h1>\n<p>Three bets, or two</p>");
    assert.equal(lost, 1);
    one(["<h1>Plan B</h1>\n<p>Three bets</p>", "<h1>Plan</h1>\n<p>Four bets</p>"]);
    assert.equal(lost, 1);
  });

test("a caret stays at its letters, whatever others change around them", () => {
  const at = (was, now) => {
    const i = was.indexOf("|");
    const [from, to] = [was.replace("|", ""), now.replace("|", "")];
    assert.equal(carried(from, to, i), now.indexOf("|"), now);
  };
  at("We leave at |five.", "We all leave at |five.");
  at("We leave at |five.", "We leave at |five, or six.");
  at("We leave at |five.\n", "News\nWe leave at |five.\nMore\n");
  at("One two| three", "One two| four three");
  // In what's gone, it's where that was.
  at("One two th|ree four", "One two |four");
  at("|One", "|Two One");
  at("One|", "Two One|");
});

test("a patch changes only the fields it says, and what undoes it only those", () => {
  const rows = rowsOf({ "e/a": { x: 1, later: { kept: [1] }, deep: { p: 1, q: 2 } }, "e/b": { x: 5 } });
  const patch = { "e/a": { set: { x: 2, deep: { p: { __delete__: true } } } }, "e/b": null, "e/c": { put: { x: 9 } } };
  const now = applied(rows, patch);
  assert.deepEqual(plain(now), { "e/a": { x: 2, later: { kept: [1] }, deep: { q: 2 } }, "e/c": { x: 9 } });
  assert.deepEqual(applied(now, undoing(rows, patch)), rows);
  assert.deepEqual(plain(applied(rows, changesIn(rows, now))), plain(now));
  // What others changed since stays, and what they took out isn't put back.
  const since = applied(now, { "e/a": { set: { y: 7 } }, "e/c": null });
  assert.deepEqual(plain(applied(since, undoing(rows, patch))), {
    "e/a": { x: 1, y: 7, later: { kept: [1] }, deep: { p: 1, q: 2 } },
    "e/b": { x: 5 },
  });
  // A field of any name.
  const odd = JSON.parse('{ "__proto__": { "x": 1 }, "constructor": 2 }');
  assert.deepEqual(plain(applied(new Map(), changesIn(new Map(), rowsOf({ odd })))), { odd });
  assert.deepEqual(changesIn(rowsOf({ odd }), rowsOf({ odd: {} })), {
    odd: { set: JSON.parse('{ "__proto__": { "__delete__": true }, "constructor": { "__delete__": true } }') },
  });
});

test("an app that keeps rows merges a change in one of them", () => {
  const gone = { __delete__: true };
  const row = { x: 1, later: { a: 1, b: { c: 2 } }, list: [1, 2] };
  const set = { x: 2, later: { b: { c: gone, d: 3 } }, list: [3] };
  assert.deepEqual(mergeRow(row, { set }), { x: 2, later: { a: 1, b: { d: 3 } }, list: [3] });
  assert.deepEqual(mergeRow(undefined, { put: { x: 9 } }), { x: 9 });
  // A new row may come twice, and somebody else have changed it by then.
  assert.deepEqual(mergeRow({ x: 9, theirs: 1 }, { put: { x: 9, y: 2 } }), { x: 9, theirs: 1, y: 2 });
  assert.equal(mergeRow("<p>One</p>", { put: "<p>Two</p>" }), "<p>Two</p>");
  assert.equal(mergeRow(row, null), undefined);
  assert.equal(mergeRow(undefined, { set }), undefined);
  // What only follows from something else goes where it's what it was made of still, and where nobody has typed.
  const cells = { a: { formula: "=B1", value: 1 }, b: { spill: "A1", value: 2 }, c: 3 };
  const follows = { set: { cells: { a: { formula: "=B2" }, b: gone, c: gone } }, when: { a: "=B1", b: "" } };
  assert.deepEqual(mergeRow({ cells }, follows), { cells: { a: { formula: "=B2", value: 1 } } });
  const typed = { ...cells, a: { formula: "=C1", value: 1 }, b: "Typed" };
  assert.deepEqual(mergeRow({ cells: typed }, follows), { cells: { a: typed.a, b: "Typed" } });
  // All of a change's.
  const rows = { "e/a": row, "e/b": { x: 1 }, "e/c": { x: 3 } };
  const changes = { "e/a": { set: { x: 5 } }, "e/b": null, "e/d": { put: { x: 4 } }, "e/gone": { set: { x: 6 } } };
  assert.deepEqual(mergeRows(rows, changes), { "e/a": { ...row, x: 5 }, "e/c": { x: 3 }, "e/d": { x: 4 } });
  assert.deepEqual(rows["e/a"], row);
});

test("a JSON file keeps how it's written, whatever changes in it", () => {
  const text = `{\t"v": 1,"order" : ["a",  "b"],
  "one": {"x":1,   "deep": { "p": [1,  2] }, "x2" : 1.50e1},
  "two": {
    "x": 1
  },
  "é\\u00e9": "\\u2014", "last": null}

`;
  const file = new JsonFile(text);
  assert.equal(String(file), text);
  file.set("one", { x: 2, deep: { p: [1, 2] }, x2: 15 });
  assert.equal(String(file), text.replace('{"x":1,', '{"x":2,'));
  file.set("two", undefined);
  file.set("three", { a: 1 });
  file.set("one", { x: 1, deep: { p: [1, 2] }, x2: 15 });
  const now = JSON.parse(String(file));
  assert.deepEqual(Object.keys(now), ["v", "order", "one", "éé", "last", "three"]);
  assert.deepEqual(now.three, { a: 1 });
  // What's put back is where it was, as it was.
  file.set("three", undefined);
  file.set("two", { x: 1 });
  assert.equal(String(file), text);

  // A new row goes on a line of its own, as the others have it.
  const rows = new JsonFile('{\n  "elements/a": {"x":0},\n  "elements/b": {"x":1}\n}\n');
  rows.set("elements/c", { x: 2, text: "Hi" });
  const said = '{\n  "elements/a": {"x":0},\n  "elements/b": {"x":1},\n  "elements/c": {"x":2,"text":"Hi"}\n}\n';
  assert.equal(String(rows), said);
  const none = new JsonFile("{}");
  none.set("elements/a", { x: 0 });
  assert.equal(String(none), '{\n  "elements/a": { "x": 0 }\n}\n');
  // Its commas may stand anywhere.
  const spaced = '{ "list" : [{"id":"a"} , {"id":"b"}\n  , {"id":"c"}] ,\n  "x": 1 , "y": 2 }';
  const commas = new JsonFile(spaced);
  commas.set("x", 3);
  assert.equal(String(commas), spaced.replace('"x": 1 ,', '"x": 3 ,'));
  commas.set("y", undefined);
  commas.set("list", [{ id: "c" }, { id: "a" }]);
  assert.equal(String(commas), '{ "list" : [{"id":"c"}, {"id":"a"}] ,\n  "x": 3 }');
  commas.set("list", [{ id: "a" }, { id: "b" }, { id: "c" }]);
  commas.set("x", 1);
  commas.set("y", 2);
  assert.equal(String(commas), spaced);
  // A field that has the name of something that every object has.
  const odd = new JsonFile('{"one":{"constructor":1,"x":1}}');
  odd.set("one", { x: 2 });
  assert.deepEqual(JSON.parse(String(odd)), { one: { x: 2 } });
});

const quiet = { send() {}, changed() {}, say() {} };
function boardOf(rows, order, of = quiet) {
  const store = new Board(of);
  store.start(rowsOf({ "board.json": { v: 1, order }, ...rows }));
  return store;
}
const shape = (x, more) => ({ type: "shape", x, y: 0, w: 100, h: 80, ...more });

test("a whiteboard's edits are as the format has them be", () => {
  const says = [];
  const store = boardOf(
    {
      "elements/e2": shape(0),
      "elements/e10": shape(200, { later: { kept: 1 } }),
      "elements/e9": shape(400, { locked: true }),
      "elements/a": { type: "arrow", from: "e2", to: "e10" },
      "elements/odd": { type: "hologram", x: 0, y: 0 },
    },
    ["e10", "a"],
    { ...quiet, say: (message) => says.push(message) },
  );
  const start = store.rows;
  const order = () => store.rows.get("board.json").order;
  const undone = () => {
    while (store.undoes) store.undo();
    assert.deepEqual(plain(store.rows), plain(start));
  };

  // What's new is named, on top. Those that weren't stay under those that are.
  store.edit({ "elements/e11": { put: shape(9) } });
  assert.deepEqual(order(), ["e10", "a", "e11"]);
  undone();
  // What's gone isn't, and an arrow goes with what it joins.
  store.edit({ "elements/e10": null });
  assert.deepEqual([order(), store.rows.has("elements/a")], [[], false]);
  undone();
  // A locked one stays as it is, until it's unlocked.
  store.edit({ "elements/e9": { set: { x: 1 } }, "elements/e2": { set: { x: 1 } } });
  assert.deepEqual([store.rows.get("elements/e9").x, store.rows.get("elements/e2").x], [400, 1]);
  store.edit({ "elements/e9": null });
  assert.ok(store.rows.has("elements/e9"));
  store.edit({ "elements/e9": { set: { locked: false } } });
  store.edit({ "elements/e9": null });
  assert.ok(!store.rows.has("elements/e9"));
  undone();
  // Another order names them all, by their numbers where nothing said.
  store.edit(restacked(store.now, new Set(["e2"]), "front"));
  assert.deepEqual(order(), ["e9", "odd", "e10", "a", "e2"]);
  undone();
  // No more than a whiteboard holds.
  const many = Array.from({ length: 3000 }, (_, i) => [`elements/n${i}`, { put: shape(i) }]);
  assert.equal(store.edit(Object.fromEntries(many)), false);
  assert.match(says[0], /up to 3,000 elements/);
  assert.equal(store.edit({ "elements/e2": { set: { later: "x".repeat(200 * 1024) } } }), false);
  assert.deepEqual(plain(store.rows), plain(start));
});

test("what others do to a whiteboard and what's undone after go together", () => {
  const store = boardOf({ "elements/a": shape(0), "elements/b": shape(200) }, ["a", "b"]);
  store.edit({ "elements/new": { put: shape(9) } });
  store.edit({ "elements/a": null });
  store.has(2);
  // They hadn't heard of the new one, nor that one's gone.
  store.take({ "elements/c": { put: shape(1) }, "board.json": { set: { order: ["a", "b", "c"] } } }, 2);
  assert.deepEqual([...store.rows.get("board.json").order].sort(), ["b", "c", "new"]);
  store.undo();
  store.undo();
  assert.deepEqual(store.rows.get("board.json").order, ["a", "b", "c"]);
  assert.ok(store.rows.has("elements/c") && !store.rows.has("elements/new"));
  // An arrow doesn't come back to something that others took out.
  store.edit({ "elements/arrow": { put: { type: "arrow", from: "a", to: "b" } } });
  store.edit({ "elements/arrow": null });
  store.take({ "elements/b": null, "board.json": { set: { order: ["a", "c"] } } }, 99);
  store.undo();
  assert.ok(!store.rows.has("elements/arrow"));
});

test("a deck's slides are added, moved and taken out by name", () => {
  const says = [];
  const deck = new Deck({ ...quiet, say: (message) => says.push(message) });
  const slide = (id) => `<section id="${id}"></section>`;
  const start = rowsOf({
    "deck.json": { title: "T", order: ["b", "gone"] },
    "slides/b.html": slide("b"),
    "slides/s10.html": slide("s10"),
    "slides/s9.html": slide("s9"),
  });
  deck.start(start);
  const ids = () => deck.now.slides.map((s) => s.id);
  assert.deepEqual(ids(), ["b", "s9", "s10"]);
  deck.edit(added(deck.now, "new", slide("new"), "b"));
  assert.deepEqual(ids(), ["b", "new", "s9", "s10"]);
  deck.edit(moved(deck.now, "s10", 0));
  deck.edit(removed(deck.now, "b"));
  assert.deepEqual(deck.rows.get("deck.json").order, ["s10", "new", "s9"]);
  // Somebody else added one before they heard.
  deck.take({ "slides/their.html": { put: slide("their") }, "deck.json": { set: { order: ["b", "their"] } } }, 3);
  assert.deepEqual(ids().sort(), ["new", "s10", "s9", "their"]);
  while (deck.undoes) deck.undo();
  assert.deepEqual(ids().sort(), ["b", "s10", "s9", "their"]);
  for (const id of ["their", "s9", "s10"]) assert.ok(deck.edit(removed(deck.now, id)));
  assert.equal(deck.edit(removed(deck.now, "b")), false);
  assert.match(says[0], /a slide at least/);
});

test("the editor and the app come to the same with all that both people did, whoever does what when", () => {
  for (const app of ["state", "late", "async", "slow", "server"])
    for (const hosted of [false, true])
      for (const more of [
        ...[{}, { alone: true }, { rewrites: true }],
        ...(app === "server"
          ? [
              ...[{ closes: true }, { whole: true }, { whole: true, closes: true }],
              ...(hosted ? [{ says: true }, { says: true, closes: true }] : []),
            ]
          : []),
      ])
        for (let seed = 1; seed <= 100; seed++) {
          const of = { hosted, ...more };
          const said = `simulate(${seed}, "${app}", ${JSON.stringify(of)})`;
          const { editor, app: shown, left, kept, flickers } = simulate(seed, app, of);
          assert.deepEqual(kept, left, said);
          assert.deepEqual(editor, shown, said);
          assert.equal(flickers, 0, said);
        }
});

// A session whose app answers when it's told to. `of`: more that the app does. `rows`: those that it keeps itself.
function saved(files, of = {}, rows, read = JSON.parse) {
  const [calls, said] = [[], []];
  const kind = {
    marker: "m.json",
    read,
    file: (path) => (path === "m.json" ? "json" : path.startsWith("t/") ? "text" : undefined),
    row: (path) => path.startsWith("e/"),
  };
  const session = new Session(kind, files, rows, {
    change: (files, { paths, rows }) =>
      new Promise((resolve, reject) => {
        calls.push({ files, paths, rows, resolve, reject });
      }),
    open() {},
    full() {},
    url: () => undefined,
    there: () => true,
    ...of,
  });
  const port = { postMessage: (m) => said.push(m), close() {}, onmessage: null };
  session.open(port, { theme: "light", user: "" });
  const hears = (data) => port.onmessage({ data });
  let n = 0;
  const type = (path, put, over) => hears({ n: ++n, patch: { [path]: { put, over } } });
  return { session, calls, said, hears, type };
}
async function settled(call, how, value) {
  call[how](value);
  await new Promise(setImmediate);
}

test("a save that fails is tried again, and one that's refused with what others saved", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const start = { "m.json": "{}", "t/a": "one two", "t/b": "b" };
  const { session, calls, type } = saved(start);

  type("t/a", "one! two", "one two");
  type("t/b", "b!", "b");
  assert.deepEqual(
    calls.map((c) => c.paths),
    [["t/a"]],
    "One at a time",
  );
  await settled(calls[0], "reject", new Error("Offline"));
  type("t/b", "b!!", "b!");
  assert.equal(calls.length, 1);
  t.mock.timers.tick(2000);
  // All that the app doesn't have for sure.
  assert.deepEqual(calls[1].paths.sort(), ["t/a", "t/b"]);
  assert.deepEqual(calls[1].files, { ...start, "t/a": "one! two", "t/b": "b!!" });
  await settled(calls[1], "reject", new Error("Offline"));
  t.mock.timers.tick(3999);
  assert.equal(calls.length, 2, "Later each time");
  t.mock.timers.tick(1);
  assert.equal(calls.length, 3);

  // Somebody else saved first: it's shown theirs, and hands over both.
  const theirs = { ...start, "t/a": "one two three" };
  session.given(theirs, undefined);
  assert.equal(calls.length, 3);
  await settled(calls[2], "resolve");
  t.mock.timers.tick(1000);
  assert.deepEqual(calls[3].files, { ...start, "t/a": "one! two three", "t/b": "b!!" });
  await settled(calls[3], "resolve");
  session.given(calls[3].files, undefined);
  t.mock.timers.tick(60_000);
  assert.equal(calls.length, 4, "Nothing's left");

  // An app that only writes them down, and shows what it had.
  type("t/b", "b!!!", "b!!");
  await settled(calls[4], "resolve");
  t.mock.timers.tick(60_000);
  type("t/a", "one", "one! two three");
  assert.deepEqual([calls.length, calls[5].paths], [6, ["t/a"]]);
});

test("a save gives the newest files when somebody else was first, and the editor hands over both", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const start = { "m.json": "{}", "t/a": "one two", "t/b": "b" };
  let there = true;
  const { session, calls, type } = saved(start, { there: () => there });
  type("t/a", "one! two", "one two");
  const theirs = { ...start, "t/a": "one two three", "t/b": "b of theirs" };
  await settled(calls[0], "resolve", theirs);
  assert.deepEqual([calls[1].files, calls[1].paths], [{ ...theirs, "t/a": "one! two three" }, ["t/a"]], "At once");
  await settled(calls[1], "resolve", calls[1].files);
  // The app may show what it had before that again, until it has caught up. Nobody changed anything back.
  session.given({ ...start }, undefined);
  assert.deepEqual([session.files, calls.length], [calls[1].files, 2]);
  session.given(calls[1].files, undefined);
  type("t/b", "b", "b of theirs");
  assert.deepEqual([calls[2].files, calls[2].paths], [{ ...calls[1].files, "t/b": "b" }, ["t/b"]]);

  // The same when it's off the page, where the app can't show it anything any more.
  session.close();
  there = false;
  await settled(calls[2], "resolve", theirs);
  assert.deepEqual(calls[3].files, { ...theirs, "t/b": "b" });
  await settled(calls[3], "resolve", calls[3].files);
  t.mock.timers.tick(60_000);
  assert.equal(calls.length, 4);
});

test("what somebody else puts in and takes out again stays out, though a change of ours from before that is on its way", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const line = "<p>A long line that they put there, and take out again a moment later.</p>\n";
  const start = { "m.json": "{}", "t/a": "<p>one</p>\n<p>two</p>\n" };
  const { session, type } = saved(start);
  type("t/a", "<p>one!</p>\n<p>two</p>\n", start["t/a"]);
  // They haven't seen that. Without their line it's more like ours than like what the app showed last.
  session.given({ ...start, "t/a": `<p>one</p>\n${line}<p>two more</p>\n` }, undefined);
  assert.equal(session.files["t/a"], `<p>one!</p>\n${line}<p>two more</p>\n`);
  session.given({ ...start, "t/a": "<p>one</p>\n<p>two less</p>\n" }, undefined);
  assert.equal(session.files["t/a"], "<p>one!</p>\n<p>two less</p>\n");
});

test("a line that was moved here is there once, though somebody else writes it anew where it is now", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const path of ["t/a", "t/a.html"]) {
    const lines = (...all) => all.map((says) => `<p>${says}</p>\n`).join("");
    const start = { "m.json": "{}", [path]: lines("One", "Two", "Three") };
    const { session, type } = saved(start);
    type(path, lines("Two", "One", "Three"), start[path]);
    session.given({ ...start, [path]: lines("Two", "On Monday", "Three") }, undefined);
    assert.equal(session.files[path], lines("Two", "On Monday", "Three"));
    // Where they haven't seen it moved, it's moved in what they wrote.
    const other = saved(start);
    other.type(path, lines("Two", "One", "Three"), start[path]);
    other.session.given({ ...start, [path]: lines("One", "Two", "Three and four") }, undefined);
    assert.equal(other.session.files[path], lines("Two", "One", "Three and four"));
    // One that was moved there and back again goes where they take it out.
    const [is, moved] = [lines("Two", "On Monday", "Three"), lines("On Monday", "Two", "Three")];
    const back = saved({ ...start, [path]: is }, { change() {} });
    back.type(path, moved, is);
    back.type(path, is, moved);
    back.session.given({ ...start, [path]: lines("Two", "Three") }, undefined);
    assert.equal(back.session.files[path], lines("Two", "Three"));
  }
  // Of two versions that are as far from theirs the newer one counts, so that has to be the same number.
  const lines = (all) => [...all].map((says) => `<p>${{ t: "Two", b: "Bread at five", x: "x" }[says]}</p>\n`).join("");
  assert.equal(apart(lines("tbbxbbbb"), lines("bbbbbb")), apart(lines("bbbxtbbb"), lines("bbbbbb")));
});

test("an app that keeps rows says what's saved too, and gets what isn't in that at once", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const files = { "m.json": "{}" };
  const start = { "e/a": { x: 1 }, "e/b": { x: 1 } };
  let there = true;
  const { session, calls, said, type } = saved(files, { there: () => there }, start);
  type("e/a", { x: 2 });
  assert.deepEqual([calls[0].paths, calls[0].rows], [[], { "e/a": { set: { x: 2 } } }]);
  // Somebody else was first, and it took nothing of this one.
  const theirs = { "e/a": { x: 1, y: 5 }, "e/b": { x: 5 } };
  await settled(calls[0], "resolve", { files, rows: theirs, version: 2 });
  assert.deepEqual(said.at(-1).patch, { "e/a": { set: { y: 5 } }, "e/b": { set: { x: 5 } } });
  assert.deepEqual([calls.length, calls[1].rows], [2, { "e/a": { set: { x: 2 } } }], "At once");
  // It may show what it had before that again, until it has caught up.
  const heard = said.length;
  session.given(files, structuredClone(start));
  assert.equal(said.length, heard);
  type("e/b", { x: 6 });
  const both = { ...theirs, "e/a": { x: 2, y: 5 } };
  await settled(calls[1], "resolve", { rows: both });
  assert.deepEqual([calls.length, calls[2].rows], [3, { "e/b": { set: { x: 6 } } }], "What came since");
  session.given(files, both);

  // The same when it's off the page.
  session.close();
  there = false;
  const last = { ...both, "e/c": { x: 7 } };
  await settled(calls[2], "resolve", { rows: last });
  assert.deepEqual([calls.length, calls[3].rows], [4, { "e/b": { set: { x: 6 } } }]);
  await settled(calls[3], "resolve", { rows: { ...last, "e/b": { x: 6 } } });
  t.mock.timers.tick(60_000);
  assert.equal(calls.length, 4, "Nothing's left");
});

test("one that's off the page doesn't hand over again what couldn't be saved", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let there = true;
  const { session, calls, type } = saved({ "m.json": "{}", "t/a": "one" }, { there: () => there });
  type("t/a", "two", "one");
  type("t/a", "three", "two");
  session.close();
  there = false;
  await settled(calls[0], "reject", new Error("Offline"));
  // What came since is handed over all the same.
  t.mock.timers.tick(60_000);
  assert.deepEqual([calls.length, calls[1].files["t/a"]], [2, "three"]);
  // By then it may be open again somewhere else, with newer ones.
  await settled(calls[1], "reject", new Error("Offline"));
  t.mock.timers.tick(3_600_000);
  assert.equal(calls.length, 2);
});

test("somebody else who's always first doesn't make it give up", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const start = { "m.json": "{}", "t/a": "one", "t/b": "0" };
  const { session, calls, type } = saved(start);
  type("t/a", "two", "one");
  let theirs = start;
  for (let i = 1; i <= 40; i++) {
    theirs = { ...theirs, "t/b": String(i) };
    session.given(theirs, undefined);
    await settled(calls.at(-1), "resolve");
    t.mock.timers.tick(1000);
    // Slower each time after a while, up to half a minute.
    if (i > 20) assert.equal(calls.length, i);
    t.mock.timers.tick(30_000);
    assert.equal(calls.at(-1).files["t/b"], String(i));
    assert.equal(calls.length, i + 1);
  }
  await settled(calls.at(-1), "resolve", calls.at(-1).files);
  t.mock.timers.tick(3_600_000);
  assert.equal(calls.length, 41);
  assert.equal(calls.at(-1).files["t/a"], "two");
});

test("a picture that's put in is handed over once, and the others aren't fetched again", async () => {
  const kept = { "/_blob/old": "data:image/png;base64,b2xk" };
  const url = (ref, files) =>
    kept[ref] ?? Object.entries(files).find(([path]) => `/${path.slice(0, path.lastIndexOf("."))}` === ref)?.[1];
  const { session, calls, said, hears, type } = saved({ "m.json": "{}", "t/a": "" }, { url });
  const asks = async (op, value) => {
    hears({ ask: said.length, op, value });
    await new Promise((resolve) => setTimeout(resolve, 20));
    return said.at(-1).value;
  };
  const ref = await asks("picture", new Blob(["new"], { type: "image/png" }));
  assert.match(ref, /^\/_blob\/[0-9a-f]{32}$/);
  assert.deepEqual([await asks("file", "/_blob/old"), calls.length], [kept["/_blob/old"], 0]);
  type("t/a", `<img src="${ref}">`, "");
  const path = `${ref.slice(1)}.png`;
  assert.deepEqual(calls[0].paths, ["t/a", path]);

  // This app keeps pictures somewhere else, and shows only text.
  kept[ref] = calls[0].files[path];
  const { [path]: _, ...text } = calls[0].files;
  await settled(calls[0], "resolve", text);
  type("t/a", `<img src="${ref}"> it`, `<img src="${ref}">`);
  assert.deepEqual(calls[1].paths, ["t/a"]);
  // It says what's other in what the frame shows, and nothing else.
  const others = () => said.flatMap((m) => ("files" in m ? [m.files] : []));
  await settled(calls[1], "resolve", { ...calls[1].files, "other.css": "p {}" });
  assert.deepEqual(others(), []);
  kept["/_blob/old"] = "data:image/png;base64,bmV3";
  session.given({ ...calls[1].files, "other.css": "p { }" }, undefined);
  assert.deepEqual(others(), [["/_blob/old"]]);
});

test("a file that's put in is called what it was, and by what's in it", async () => {
  const start = { "m.json": "{}", "t/a": "" };
  const [mine, theirs] = [saved(start), saved(start)].map(({ session }) => session);
  const put = (session, says, name, type) => session.attach(Object.assign(new Blob([says], { type }), { name }));
  const red = await put(mine, "red", "image.png", "image/png");
  assert.match(red, /^files\/image-[a-z\d]{6}\.png$/);
  // Two people may each put in an image.png before they have the other's.
  assert.notEqual(await put(theirs, "blue", "image.png", "image/png"), red);
  // The same once more is the same, whoever has it.
  assert.equal(await put(theirs, "red", "image.png", "image/png"), red);
  assert.equal(await put(mine, "red", "image.png", "image/png"), red);
  assert.match(await put(mine, "words", "../Año nuevo?.txt", "text/plain"), /^files\/Ano-nuevo-[a-z\d]{6}\.txt$/);
  assert.match(await put(mine, "", ".png", "image/png"), /^files\/png-[a-z\d]{6}\.png$/);
});

test("what's undone is written as it was", async () => {
  const start = { "m.json": '{ "b": {"x":1,  "y":[1, 2]},\n"a": 2 }', "t/a": "" };
  const { session, calls, hears } = saved(start);
  hears({ n: 1, patch: { "m.json": { set: { b: { __delete__: true } } } } });
  assert.deepEqual(JSON.parse(calls[0].files["m.json"]), { a: 2 });
  session.given(calls[0].files, undefined);
  await settled(calls[0], "resolve");
  hears({ n: 2, patch: { "m.json": { set: { b: { x: 1, y: [1, 2] } } } } });
  assert.equal(calls[1].files["m.json"], start["m.json"]);
});

test("what's odd in a way that no reader thought of doesn't take the app's page down", () => {
  const start = { "m.json": '{"all":[]}', "t/a": "one" };
  const { session, calls, type } = saved(start, {}, undefined, (text) => JSON.parse(text).all.length);
  const shows = (text, words) => session.given({ "m.json": text, "t/a": words }, undefined);
  for (const text of ['{"none":1}', `${'{"all":'.repeat(3000)}[]${"}".repeat(3000)}`, "{"]) {
    shows(text, "one");
    assert.equal(session.broken, "m.json");
    shows(start["m.json"], "two");
    assert.equal(session.broken, "", "It's right again");
  }
  type("t/a", "two!", "two");
  assert.deepEqual(calls.map(({ files }) => files), [{ "m.json": start["m.json"], "t/a": "two!" }]);
});

test("files go back to what they were decoded from", () => {
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const given = {
    "board.json": '{ "v": 1 }\n',
    "readme.txt": "Ünï",
    "_blob/a.png": png,
    "_blob/b.svg": "<svg/>",
  };
  const { files, assetUrl } = decodeFiles(
    Object.fromEntries(Object.entries(given).map(([path, value]) => [path, Buffer.from(value).toString("base64")])),
  );
  assert.equal(typeof assetUrl, "function");
  // A picture that an editor put in is a data: URL.
  const all = { ...files, "_blob/new.png": `data:image/png;base64,${Buffer.from(png).toString("base64")}` };
  const back = encodeFiles(all);
  for (const path of Object.keys(files))
    if (path in back && !/\.png$/.test(path))
      assert.equal(Buffer.from(back[path]).toString(), String(given[path]), path);
  assert.deepEqual(back["_blob/new.png"], png);
  assert.deepEqual(Object.keys(encodeFiles(all, ["readme.txt"])), ["readme.txt"]);
});

test("an editor renders on a server, before there's a frame to put it in", () => {
  const draw = (props) => renderToStaticMarkup(createElement(RelicEditor, { onChange() {}, ...props }));
  const board = { "board.json": '{ "v": 1 }' };
  const none = '<div class="or-reader or-editor mine" data-theme="light"></div>';
  assert.equal(draw({ files: board, className: "mine" }), none);
  // One that's in the server's HTML may have loaded by the time that anybody listens for it.
  assert.equal(draw({ files: board, className: "mine", frameUrl: (name) => `/editors/${name}.html` }), none);
  assert.match(draw({ files: { "board.json": "{" } }), /role="alert">Cannot open board\.json\./);
  assert.match(draw({ files: { "doc.md": "# Only read" } }), /<h1[^>]*>Only read/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { decodeFiles, encodeFiles } from "@open-relics/react";
import { RelicEditor } from "@open-relics/react/editor";
import { Store as Board } from "../dist/editor/frame/board/store.js";
import { restacked } from "../dist/editor/frame/board/rules.js";
import { added, moved, removed, Store as Deck } from "../dist/editor/frame/deck/store.js";
import { JsonFile } from "../dist/editor/json.js";
import { applied, changesIn, undoing, woven } from "../dist/editor/rows.js";
import { Session } from "../dist/editor/session.js";
import { simulate } from "./editor-session.mjs";

const rowsOf = (rows) => new Map(Object.entries(rows));
const plain = (rows) => Object.fromEntries(rows);

test("two changes to one text are both kept where they're apart", () => {
  const was = "<h1>Plan</h1><p>Three bets</p>";
  const [one, other] = [was.replace("Plan", "Plan B"), was.replace("Three", "Four")];
  assert.equal(woven(was, one, other), "<h1>Plan B</h1><p>Four bets</p>");
  assert.equal(woven(was, other, one), "<h1>Plan B</h1><p>Four bets</p>");
  assert.equal(woven(was, was, other), other);
  // At one place, neither goes before the other.
  assert.equal(woven(was, was.replace("Plan", "Q3"), was.replace("Plan", "Q4")), null);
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

test("the editor and the app come to the same, whoever changes what when", () => {
  for (const app of ["state", "async", "slow", "server"])
    for (const hosted of [false, true])
      for (let seed = 1; seed <= 150; seed++) {
        const said = `simulate(${seed}, "${app}", ${hosted})`;
        const { editor, app: kept, lost } = simulate(seed, app, hosted);
        assert.deepEqual(editor, kept, said);
        assert.deepEqual(lost, [], said);
      }
});

// A session whose app answers when it's told to.
function saved(files) {
  const calls = [];
  const kind = {
    marker: "m.json",
    read: JSON.parse,
    file: (path) => (path === "m.json" ? "json" : path.startsWith("t/") ? "text" : undefined),
    row: () => false,
  };
  const session = new Session(kind, files, undefined, {
    change: (files, { paths }) =>
      new Promise((resolve, reject) => {
        calls.push({ files, paths, resolve, reject });
      }),
    open() {},
    full() {},
    url: () => undefined,
  });
  const port = { postMessage() {}, close() {}, onmessage: null };
  session.open(port, { theme: "light", user: "" });
  let n = 0;
  const type = (path, put, over) => port.onmessage({ data: { n: ++n, patch: { [path]: { put, over } } } });
  return { session, calls, type };
}

test("a save that fails is tried again, and one that's refused with what others saved", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const start = { "m.json": "{}", "t/a": "one two", "t/b": "b" };
  const { session, calls, type } = saved(start);
  const settled = async (call, how, value) => {
    call[how](value);
    await new Promise(setImmediate);
  };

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
  assert.equal(
    draw({ files: board, className: "mine" }),
    '<div class="or-reader or-editor mine" data-theme="light"></div>',
  );
  assert.match(
    draw({ files: board, frameUrl: (name) => `/editors/${name}.html` }),
    /<iframe title="Whiteboard" sandbox="allow-scripts allow-modals"[^>]* src="\/editors\/whiteboard\.html"/,
  );
  assert.match(draw({ files: { "board.json": "{" } }), /role="alert">Cannot open board\.json\./);
  assert.match(draw({ files: { "doc.md": "# Only read" } }), /<h1[^>]*>Only read/);
});

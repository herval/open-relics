// A package that's saved as a whole, a while after it was opened: what was changed in it goes in what others saved meanwhile.
import assert from "node:assert/strict";
import test from "node:test";
import { mergeFiles } from "../dist/editor/index.js";
import { Store as Canvas } from "../dist/editor/canvas/store.js";
import { Store as Dashboard } from "../dist/editor/dashboard/store.js";
import { same } from "../dist/editor/rows.js";
import { open } from "./editor-open.mjs";
import { example, validate } from "./packages.mjs";

const json = (value) => JSON.stringify(value, null, 2) + "\n";
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test("a page: the words, the files and the pictures of both", () => {
  const was = {
    "index.html": "<!doctype html>\n<title>Bread</title>\n<h1>Bread worth getting up for</h1>\n<p>Baked at five, gone by noon.</p>\n",
    "css/site.css": "h1 { color: brown }\n",
    "old.js": "// nothing\n",
    "both.js": "// one\n",
  };
  const mine = {
    ...was,
    "index.html": was["index.html"].replace("gone by noon", "gone by ten"),
    "about.html": "<h1>About</h1>\n",
    "files/loaf-abc123.png": PIXEL,
  };
  delete mine["both.js"];
  const now = {
    ...was,
    "index.html": was["index.html"].replace("Bread worth", "Rye worth"),
    "css/site.css": "h1 { color: black }\n",
    "app.js": "document.title += '!'\n",
    "both.js": "// two\n",
  };
  delete now["old.js"];
  const lost = [];
  const both = mergeFiles(now, was, mine, { lost: () => lost.push(1) });
  assert.deepEqual(both, {
    "index.html": was["index.html"].replace("Bread worth", "Rye worth").replace("gone by noon", "gone by ten"),
    "css/site.css": now["css/site.css"],
    "app.js": now["app.js"],
    "about.html": mine["about.html"],
    "files/loaf-abc123.png": PIXEL,
  });
  assert.deepEqual(lost, []);
  // Nothing was changed here, or there.
  assert.deepEqual(mergeFiles(now, was, was), now);
  assert.deepEqual(mergeFiles(was, was, mine), mine);
});

test("the same words changed by both are as others saved them, and that's said", () => {
  const was = { "index.html": "<p>Baked at five.</p>\n<p>Rye.</p>\n" };
  const mine = { "index.html": "<p>Baked at six.</p>\n<p>Dark rye.</p>\n" };
  const now = { "index.html": "<p>Baked at four.</p>\n<p>Rye.</p>\n" };
  let lost = 0;
  assert.deepEqual(mergeFiles(now, was, mine, { lost: () => lost++ }), { "index.html": "<p>Baked at four.</p>\n<p>Dark rye.</p>\n" });
  assert.equal(lost, 1);
});

test("which files are text is the app's to say, and what a package is", () => {
  // It names a doc, and it's a page all the same.
  const was = { "index.html": "<p>One</p>\n", "doc.md": "One\n", "loaf.svg": "<svg>\n<rect/>\n<circle/>\n</svg>\n" };
  const mine = { ...was, "loaf.svg": "<svg>\n<rect x='1'/>\n<circle/>\n</svg>\n", "index.html": "<p>One two</p>\n" };
  const now = { ...was, "loaf.svg": "<svg>\n<rect/>\n<circle r='1'/>\n</svg>\n", "index.html": "<p>Not one</p>\n" };
  const both = mergeFiles(now, was, mine, { as: "page", isText: (path) => /\.(html|md|svg)$/.test(path) });
  assert.equal(both["loaf.svg"], "<svg>\n<rect x='1'/>\n<circle r='1'/>\n</svg>\n");
  assert.equal(both["index.html"], "<p>Not one two</p>\n");
  // Without that word it's whole, as it's a picture.
  assert.equal(mergeFiles(now, was, mine, { as: "page" })["loaf.svg"], mine["loaf.svg"]);
});

const screens = (names) => Object.fromEntries(names.map((name) => [`screens/${name}.html`, `<h1>${name}</h1>\n`]));
const board = (x, more = {}) => ({ x, y: 0, w: 390, h: 640, ...more });
test("a canvas: a screen that one moved and another named, and one that's gone stays gone", () => {
  const canvas = {
    title: "Orders",
    boards: { "screens/a.html": board(0), "screens/b.html": board(500), "screens/c.html": board(1000) },
    order: ["screens/a.html", "screens/b.html", "screens/c.html"],
    notes: { n1: { text: "First", x: 0, y: 700 } },
  };
  const files = (canvas, names) => ({ "canvas.json": json(canvas), "index.html": "<p>Home</p>\n", ...screens(names) });
  const was = files(canvas, ["a", "b", "c"]);
  const { "screens/c.html": _, ...left } = canvas.boards;
  const mine = files({ ...canvas, boards: { ...left, "screens/a.html": board(40), "screens/b.html": board(560) }, order: canvas.order.slice(0, 2), notes: { n1: { text: "First", x: 10, y: 700 }, n2: { text: "Mine", x: 0, y: 900 } } }, ["a", "b"]);
  const { "screens/b.html": __, ...rest } = canvas.boards;
  const now = files({ ...canvas, title: "All orders", boards: { ...rest, "screens/a.html": board(0, { title: "Cart" }), "screens/c.html": board(1200), "screens/d.html": board(1700) }, order: ["screens/d.html", "screens/a.html", "screens/c.html"], notes: { n1: { text: "First of all", x: 0, y: 700 } } }, ["a", "c", "d"]);
  const both = mergeFiles(now, was, mine);
  validate(both);
  assert.deepEqual(JSON.parse(both["canvas.json"]), {
    title: "All orders",
    boards: { "screens/a.html": board(40, { title: "Cart" }), "screens/d.html": board(1700) },
    order: ["screens/d.html", "screens/a.html"],
    notes: { n1: { text: "First of all", x: 10, y: 700 }, n2: { text: "Mine", x: 0, y: 900 } },
  });
  assert.deepEqual(Object.keys(both).sort(), ["canvas.json", "index.html", "screens/a.html", "screens/d.html"]);
});

test("a canvas whose notes have no names: each is the one that it was", () => {
  const note = (text, x) => ({ text, x, y: 0 });
  const canvas = { artboards: [{ file: "a.html", ...board(0) }], annotations: [note("One", 0), note("Two", 300), note("Three", 600)] };
  const files = (annotations) => ({ "canvas.json": json({ ...canvas, annotations }), "index.html": "<p>Home</p>\n", "a.html": "<p>A</p>\n" });
  const [one, two, three] = canvas.annotations;
  const mine = files([one, { ...two, x: 340 }, three, note("Mine", 900)]);
  const now = files([{ ...one, text: "One!" }, { ...two, text: "Two!" }, note("Theirs", 1200)]);
  const both = mergeFiles(now, files(canvas.annotations), mine);
  assert.deepEqual(JSON.parse(both["canvas.json"]).annotations.map(({ text, x }) => `${text} ${x}`), ["One! 0", "Two! 340", "Mine 900", "Theirs 1200"]);
});

test("a dashboard: one panel with what both did in it, and those that each added", () => {
  const panels = [{ id: "a", type: "metric", title: "Sales", data: { value: 10, unit: "loaves" } }, { id: "b", type: "note", data: { text: "Hello there." } }];
  const file = (panels, more) => ({ "dashboard.json": json({ title: "Numbers", layout: "grid", params: {}, datasets: {}, ...more, panels }) });
  const mine = file([{ ...panels[0], title: "Loaves sold" }, panels[1], { id: "mine", type: "note", data: { text: "Mine" } }]);
  const now = file([{ ...panels[0], data: { value: 12, unit: "loaves" } }, { id: "theirs", type: "note", data: { text: "Theirs" } }, { ...panels[1], data: { text: "Hello there, you." } }], { title: "All numbers" });
  const both = mergeFiles(now, file(panels), mine);
  validate(both);
  assert.deepEqual(JSON.parse(both["dashboard.json"]), {
    title: "All numbers",
    layout: "grid",
    params: {},
    datasets: {},
    panels: [
      { ...panels[0], title: "Loaves sold", data: { value: 12, unit: "loaves" } },
      { id: "theirs", type: "note", data: { text: "Theirs" } },
      { ...panels[1], data: { text: "Hello there, you." } },
      { id: "mine", type: "note", data: { text: "Mine" } },
    ],
  });
});

test("one that's broken is put together as text", () => {
  const was = { "dashboard.json": '{\n  "title": "Numbers",\n  "layout": "grid",\n  "panels": [\n  ]\n}\n' };
  const now = { "dashboard.json": was["dashboard.json"].replace('"grid",', '"grid"') };
  const mine = { "dashboard.json": was["dashboard.json"].replace("Numbers", "Ours") };
  assert.deepEqual(mergeFiles(now, was, mine), { "dashboard.json": now["dashboard.json"].replace("Numbers", "Ours") });
});

test("a whiteboard, slides and a sheet too", () => {
  // `one` and `other`: what each does to the rows, or to the files.
  const rows = (was, does) => {
    const all = JSON.parse(was["rows.json"]);
    does(all);
    return { ...was, "rows.json": json(all) };
  };
  const board = example("whiteboard", "board.json", "rows.json");
  const [a, b, c] = ["elements/cart", "elements/n1", "elements/t1"];
  const drawn = mergeFiles(
    rows({ ...board, "board.json": board["board.json"].replace(/,?\s*"t1"/, "") }, (all) => (delete all[c], (all[a].text = "Theirs"), (all["elements/theirs"] = { type: "note", x: 0, y: 0, text: "New" }))),
    board,
    rows(board, (all) => ((all[a].x = 1234), (all[b].x = 777), (all[c].x = 5), (all["elements/mine"] = { type: "note", x: 9, y: 9, text: "Mine" }))),
  );
  validate(drawn);
  const now = JSON.parse(drawn["rows.json"]);
  assert.deepEqual([now[a].x, now[a].text, now[b].x, now[c], now["elements/theirs"].text, now["elements/mine"].text], [1234, "Theirs", 777, undefined, "New", "Mine"]);

  const [one, two] = ["slides/cover.html", "slides/plan.html"];
  const deck = example("slides", "deck.json", "deck.css", one, two);
  const told = mergeFiles({ ...deck, [one]: deck[one] + "<!-- theirs -->\n" }, deck, { ...deck, [one]: "<!-- mine -->\n" + deck[one], [two]: deck[two] + "<!-- mine -->\n" });
  assert.equal(told[one], "<!-- mine -->\n" + deck[one] + "<!-- theirs -->\n");
  assert.equal(told[two], deck[two] + "<!-- mine -->\n");

  const sheet = example("sheet", "sheet.json", "rows.json");
  const counted = mergeFiles(rows(sheet, ({ t1 }) => (t1[1].cells.a = "Theirs")), sheet, rows(sheet, ({ t1 }) => ((t1[1].cells.b = "Doing"), (t1[2].cells.c = 50))));
  validate(counted);
  const { t1 } = JSON.parse(counted["rows.json"]);
  assert.deepEqual([t1[1].cells.a, t1[1].cells.b, t1[2].cells.c, t1[3].cells.c.formula], ["Theirs", "Doing", 50, "=SUM(C2:C3)"]);
  for (const was of [board, deck, sheet]) assert.deepEqual(mergeFiles(was, was, was), was);
});

// Anything at all, by both: what each did is there, where the other didn't take it out.
const random = (seed) => {
  let n = seed * 7919 + 13;
  const chance = () => (n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return { chance, pick: (list) => list[Math.floor(chance() * list.length)] };
};
const IDS = ["a", "b", "c", "d"];
const canvasOf = {
  marker: "canvas.json",
  store: Canvas,
  files: () => ({
    "canvas.json": json({
      title: "T",
      boards: Object.fromEntries(IDS.map((id, i) => [`screens/${id}.html`, board(i * 500)])),
      order: IDS.map((id) => `screens/${id}.html`),
      notes: { n1: { text: "One", x: 0, y: 0 }, n2: { text: "Two", x: 9, y: 9 } },
    }),
    "index.html": "<p>Home</p>\n",
    ...screens(IDS),
  }),
  does(raw, files, who, i, { chance, pick }) {
    const [what, at] = [chance(), pick(Object.keys(raw.boards))];
    if (what < 0.4) raw.boards[at] = { ...raw.boards[at], [pick(["x", "y"])]: Math.round(chance() * 900) };
    else if (what < 0.5) raw.boards[at] = { ...raw.boards[at], title: `${who} ${i}` };
    else if (what < 0.65 && Object.keys(raw.boards).length > 1) {
      delete raw.boards[at];
      delete files[at];
      raw.order = raw.order.filter((name) => name !== at);
    } else if (what < 0.8) raw.notes[`${who}${i}`] = { text: `${who} says`, x: i, y: 0 };
    else raw.order = [...raw.order].reverse();
  },
};
const dashboardOf = {
  marker: "dashboard.json",
  store: Dashboard,
  files: () => ({ "dashboard.json": json({ title: "T", layout: "grid", params: {}, datasets: {}, panels: IDS.map((id) => ({ id, type: "note", title: id, width: 1, data: { text: `Say ${id}.` } })) }) }),
  does(raw, _files, who, i, { chance, pick }) {
    const [what, at] = [chance(), pick(raw.panels)];
    if (what < 0.3) at.title = `${who} ${i}`;
    else if (what < 0.6) at.width = pick([2, 3, 4]);
    else if (what < 0.75 && raw.panels.length > 1) raw.panels = raw.panels.filter((panel) => panel !== at);
    else if (what < 0.9) raw.panels.push({ id: `${who}${i}`, type: "note", data: { text: who } });
    else raw.panels.reverse();
  },
};
for (const [name, { marker, store, files, does }] of Object.entries({ canvas: canvasOf, dashboard: dashboardOf }))
  test(`a ${name} with whatever both do to it`, () => {
    let crossed = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const by = random(seed);
      const was = files();
      const after = (who) => {
        const all = { ...was };
        const raw = JSON.parse(all[marker]);
        for (let i = 0; i < 4; i++) does(raw, all, who, i, by);
        return { ...all, [marker]: json(raw) };
      };
      const [mine, now] = [after("mine"), after("theirs")];
      const both = mergeFiles(now, was, mine);
      const [had, ours, theirs, made] = [was, mine, now, both].map((files) => Object.fromEntries(open(name, store, files).live.rows));
      const say = `${seed}: ${both[marker]}`;
      const paths = [...new Set([had, ours, theirs].flatMap(Object.keys))];
      assert.deepEqual(Object.keys(made).sort(), paths.filter((path) => (path in ours && path in theirs) || !(path in had)).sort(), say);
      for (const [path, row] of Object.entries(made)) {
        // An order names each thing once: whose comes first where both put something in, they'd have to say.
        if (Array.isArray(row?.order)) {
          assert.equal(new Set(row.order).size, row.order.length, say);
          const all = [...ours[path].order, ...theirs[path].order];
          for (const id of row.order) assert.ok(all.includes(id), say);
        } else if (typeof row !== "object" || !(path in had)) assert.deepEqual(row, path in ours && !same(ours[path], had[path]) ? ours[path] : theirs[path], say);
        else
          for (const key of new Set([had, ours, theirs, made].flatMap((rows) => Object.keys(rows[path])))) {
            const [before, one, other] = [had, ours, theirs].map((rows) => rows[path][key]);
            const crosses = !same(one, before) && !same(other, before);
            if (crosses) crossed++;
            // Changed by both: as one has it, or the words of both.
            const ofBoth = typeof one === "string" && row[key].includes(one) && row[key].includes(other);
            if (crosses) assert.ok(ofBoth || [one, other].some((value) => same(value, row[key])), `${path} ${key} of ${say}`);
            else assert.deepEqual(row[key], same(one, before) ? other : one, `${path} ${key} of ${say}`);
          }
      }
      assert.deepEqual(mergeFiles(both, now, now), both);
    }
    assert.ok(crossed > 20, `${crossed}`);
  });

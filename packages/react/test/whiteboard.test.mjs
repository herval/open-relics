import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RelicView } from "@open-relics/react";

// The page of a whiteboard that's shown first, by its elements.
function draw(elements, { order, host, ...rows } = {}) {
  for (const [id, row] of Object.entries(elements)) rows["elements/" + id] = row;
  const files = { "board.json": JSON.stringify({ v: 1, order }), "rows.json": JSON.stringify(rows) };
  return renderToStaticMarkup(h(RelicView, { files, host }));
}
const box = (x, y, more) => ({ type: "shape", x, y, w: 100, h: 60, ...more });
// The line of each arrow and pen line.
const lines = (html) => [...html.matchAll(/class="or-ink"[^>]*><path d="([^"]+)"/g)].map(([, d]) => d);
const only = (html) => (assert.equal(lines(html).length, 1), lines(html)[0]);

test("a pen line's points are from its x and y, and it's as wide as it says", () => {
  const stroke = { type: "stroke", x: 100, y: 50, points: [0, 0, 20, 10, 40, 0] };
  const html = draw({ s: stroke });
  assert.equal(only(html), "M100 50Q120 60 130 55L140 50");
  assert.match(html, /stroke-width="4"/);
  assert.equal(
    only(
      draw({
        s: {
          ...stroke,
          points: [
            [0, 0],
            [20, 10],
            [40, 0],
          ],
        },
      }),
    ),
    only(html),
  );
  assert.match(draw({ s: { ...stroke, color: "yellow", brush: "highlighter", width: 24 } }), /#f2a600.*multiply/);
  // One that can't be drawn is still there.
  assert.match(draw({ s: { ...stroke, points: ["a", "b"] } }), /or-unknown">Pen line</);
});

test("an arrow goes by its own bends and its own bow, or round what's in its way", () => {
  const ends = { a: box(0, 0), b: box(400, 200) };
  const arrow = (more, elements) =>
    only(draw({ ...ends, ...elements, x: { type: "arrow", from: "a", to: "b", ...more } }));
  // Each bend is a place on the board: down to y 300, and across to x 600. Its head is 12 long.
  const bent = arrow({ bends: ["v", 300, 600], heads: ["none", "none"] });
  assert.match(bent, /^M50 60L50 290Q50 300 60 300L590 300Q600 300 600 290L600 240Q600 230 590 230L500 230$/);
  // The peak of the curve is as far off the straight line as the bow says: half of 200 here.
  const bow = arrow({ from: [0, 0], to: [200, 0], bow: 0.5, heads: ["none", "none"] });
  const [x0, y0, x1, y1, x2, y2, x3, y3] = bow.match(/-?[\d.]+/g).map(Number);
  assert.deepEqual([(x0 + 3 * x1 + 3 * x2 + x3) / 8, Math.round((y0 + 3 * y1 + 3 * y2 + y3) / 8)], [100, 100]);
  // Straight across, unless there's something between them.
  const across = { b: box(400, 0) };
  assert.equal(arrow({ head: "none" }, across), "M100 30L400 30");
  const round = arrow({ head: "none" }, { ...across, wall: box(200, 0) });
  const ys = [...round.matchAll(/L[\d.]+ (-?[\d.]+)/g)].map(([, y]) => Number(y));
  assert.ok(Math.min(...ys) < 0 || Math.max(...ys) > 60, round);
});

test("an arrow is on the page of what it joins, and one with an end missing isn't drawn", () => {
  const pages = { "board/pages": { pages: { p2: { name: "Two" }, old: { gone: true } } } };
  const arrow = { type: "arrow", from: "a", to: "b", label: "Joins" };
  const on = (page) => ({ a: box(0, 0, { page }), b: box(400, 0, { page }), x: arrow });
  assert.match(draw(on("p1"), pages), /Joins/);
  assert.doesNotMatch(draw(on("p2"), pages), /Joins/);
  assert.doesNotMatch(draw(on("old"), pages), /Joins/);
  // On a page that nobody made: the first.
  assert.match(draw(on("p7"), pages), /Joins/);
  assert.doesNotMatch(draw({ a: box(0, 0), x: arrow }), /Joins/);
});

test("the first page is the one that opens: p1, unless others are put before it", () => {
  const elements = { a: box(0, 0, { text: "One" }), b: box(0, 0, { text: "Two", page: "p2" }) };
  const first = (pages) => /<p>(One|Two)<\/p>/.exec(draw(elements, { "board/pages": { pages } }))[1];
  assert.equal(first({ p2: { name: "Refunds", at: 1 } }), "One");
  assert.equal(first({ p1: { name: "Overview" }, p2: { name: "Refunds", at: 1 } }), "One");
  assert.equal(first({ p1: { name: "Overview", at: 2 }, p2: { name: "Refunds", at: 1 } }), "Two");
});

test("no element takes the board down, whatever it says", () => {
  // From a place to itself.
  assert.equal(only(draw({ x: { type: "arrow", from: [9, 9], to: [9, 9], heads: ["none", "none"] } })), "M9 9L9 9");
  const over = { a: box(0, 0), b: box(0, 60), x: { type: "arrow", from: "a", to: "b", bends: ["v"] } };
  assert.equal(lines(draw(over)).length, 1);
  // By a name that every object in JavaScript has.
  for (const type of ["constructor", "toString", "valueOf"])
    assert.match(draw({ a: { type, x: 0, y: 0 } }), /width:200px;height:120px"><div class="or-unknown">/);
  const table = (cols, rows, more) => draw({ t: { type: "table", x: 0, y: 0, cols, rows, ...more } });
  const odd = table(
    { constructor: {} },
    { r1: {}, toString: { constructor: "Here" } },
    { fills: { r1: { b: "red" } } },
  );
  assert.equal(odd.match(/<t[hd] /g).length, 2);
  assert.match(odd, /<p>Here<\/p>/);
  // One of sixteen million cells, in 100 KB: its first rows.
  const many = Object.fromEntries(Array.from({ length: 4000 }, (_, i) => ["n" + i, {}]));
  const first = table(many, many);
  assert.deepEqual([first.match(/<t[hd] /g).length, first.match(/<tr>/g).length], [20_000, 5]);
});

test("words on a whiteboard are only what the format says they are", () => {
  const html = draw({
    a: box(0, 0, { text: "**From** $10k to $20k @ana\n[[as it is]] `code`\n\n- one\n- *two*\n3. three" }),
  });
  assert.match(html, /<p><strong>From<\/strong> \$10k to \$20k @ana<\/p><p>\[\[as it is\]\] <code>code<\/code><\/p>/);
  assert.match(html, /<p><br\/><\/p><ul><li>one<\/li><li><em>two<\/em><\/li><\/ul><ol><li value="3">three<\/li><\/ol>/);
  const table = { type: "table", x: 0, y: 0, cols: { a: {} }, rows: { r: { a: "**All**" } }, aligns: { a: "right" } };
  assert.match(draw({ table }), /<th style="[^"]*text-align:right"><p><strong>All/);
  const links = [];
  const host = { openLink: (href) => links.push(href) };
  assert.match(draw({ a: box(0, 0, { text: "[a link](https://example.com/)" }) }, { host }), /<button[^>]*>a link</);
  assert.match(draw({ a: box(0, 0, { text: "[a link](javascript:1)" }) }, { host }), /\[a link\]\(javascript:1\)/);
});

test("each element is as large and in the color that the format gives it", () => {
  const at = { x: 0, y: 0 };
  const sizes = { shape: [180, 120], note: [180, 180], container: [400, 300], hologram: [200, 120] };
  for (const [type, [w, h]] of Object.entries(sizes))
    assert.match(
      draw({ a: { type, ...at } }),
      new RegExp(`data-element="\\w+" style="[^"]*width:${w}px;height:${h}px`),
    );
  const fill = (color) => /<svg[^>]* fill="([^"]+)"/.exec(draw({ a: box(0, 0, { color }) }))[1];
  // One that says no color, or none that's there, is in the design system's where the board follows one.
  assert.equal(fill(undefined), "var(--or-own-fill, #c6efd7)");
  assert.equal(fill("url(x)"), fill(undefined));
  assert.equal(fill("green"), "#c6efd7");
  assert.equal(fill("grey"), "#ffffff");
  assert.equal(fill("orange"), fill("peach"));
  // Words that read on a fill of its own: a dark one, one in the middle and a light one.
  for (const [color, ink] of [["#102030", "#ffffff"], ["#c2701c", "#000000"], ["#ffe08a", "#243336"]])
    assert.match(draw({ a: box(0, 0, { color, text: "Hi" }) }), new RegExp(`color:${ink}"`));
  const rows = { r1: { a: "Head" }, r2: { a: "Dark", b: "Light" } };
  const table = {
    type: "table",
    ...at,
    color: "#102030",
    cols: { a: {}, b: {} },
    rows,
    fills: { r2: { a: "#102030" } },
  };
  const inks = [...draw({ table }).matchAll(/<t[hd] style="[^"]*;color:([^;"]+)/g)].map(([, ink]) => ink);
  assert.deepEqual(inks, ["#ffffff", "#ffffff", "#ffffff", "var(--or-own-ink, #243336)"]);
  assert.match(draw({ a: { type: "hologram", ...at } }), /or-unknown">Hologram</);
});

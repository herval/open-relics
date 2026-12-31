import assert from "node:assert/strict";
import { test } from "node:test";
import { designStyles } from "../dist/design.js";
import { deckFrom } from "../dist/editor/frame/deck/rules.js";
import { editors } from "../dist/editor/kinds.js";

const slides = editors.find(({ name }) => name === "slides");
// What the editor's frame has of a package, and makes of it.
const drawn = (files) => {
  const rows = Object.entries({ "deck.json": "{}", ...files }).filter(([path]) => slides.file(path));
  const { system, css } = deckFrom(new Map(rows.map(([path, x]) => [path, path === "deck.json" ? JSON.parse(x) : x])));
  return { system, css };
};
const system = { "relic.json": '{ "design": { "files": "ds/harbor" } }' };
const [tokens, own] = ["ds/harbor/tokens.css", "deck.css"];

test("a deck is drawn with its design system under its own rules, as the reader draws it", () => {
  const files = { ...system, [tokens]: ":root{--a:1px}", [own]: "p{margin:var(--a)}", "slides/a.html": "<section>" };
  assert.deepEqual(drawn(files), { system: [":root{--a:1px}"], css: ["p{margin:var(--a)}"] });
  assert.equal(designStyles(files).css, ".or-root{--a:1px;}");
  // A copy that relic.json doesn't name, or that isn't there, or a relic.json that can't be read.
  const css = [files[own]];
  for (const other of [
    { "relic.json": "{}" },
    { "relic.json": '{ "design": { "files": "ds/other" } }' },
    { "relic.json": "{" },
  ])
    assert.deepEqual(drawn({ ...files, ...other }), { system: [], css });
  assert.deepEqual(drawn({}), { system: [], css: [] });
});

test("a stylesheet comes after those of the package that it imports, each of them once", () => {
  const files = {
    ...system,
    [tokens]: `@charset "utf-8";/* Its type */ @import 'type.css';\n.a{}`,
    "ds/harbor/type.css": '@import url(tokens.css);@import "../../deck.css" print;.type{}',
    [own]: `@import url("looks/one.css"); @import url( "https://example.org/web.css" );
@import "//example.org/web.css"; @import "gone.css"; @import "../out.css"; @import "looks/two.css" screen; .b{} @import "looks/two.css";`,
    "looks/one.css": '@import "/looks/three.css"; @import "one.css"; .one{}',
    "looks/two.css": ".two{}",
    "looks/three.css": '@import "one.css";.three{}',
  };
  const says = Object.fromEntries(Object.entries(drawn(files)).map(([of, all]) => [of, all.map((css) => css.trim())]));
  assert.deepEqual(says, {
    system: [".type{}", ".a{}"],
    css: [".three{}", ".one{}", '.b{} @import "looks/two.css";'],
  });
});

test("what a stylesheet names is by its own folder, and by the deck's in what's drawn", () => {
  const named = {
    'url("fonts/a.woff2") format("woff2")': 'url("ds/harbor/fonts/a.woff2") format("woff2")',
    "url( ../../media/a.png )": 'url("media/a.png")',
    "url('My sign%20(1).png')": 'url("ds/harbor/My%20sign%20(1).png")',
    'url("100%25.png")': 'url("ds/harbor/100%25.png")',
    "url(/_blob/a1)": 'url("_blob/a1")',
    "url(data:image/gif;base64,R0lG)": "url(data:image/gif;base64,R0lG)",
    'url("#g")': 'url("#g")',
    // Nothing that isn't in the package.
    'url("../../../a.png")': 'url("")',
    "url(https://example.org/a.png)": 'url("")',
  };
  for (const [is, to] of Object.entries(named)) {
    assert.deepEqual(drawn({ ...system, [tokens]: `p{background:${is}}` }).system, [`p{background:${to}}`]);
    // The deck's own is where its paths start.
    assert.deepEqual(drawn({ [own]: `p{background:${is}}` }).css, [`p{background:${is}}`]);
  }
});

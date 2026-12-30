import test from "node:test";
import assert from "node:assert/strict";
import { designStyles, followed } from "../dist/design.js";
import { faceNames, withFaces } from "../dist/faces.js";
import { safeCss } from "../dist/style.js";

const relic = (files) => JSON.stringify({ spec: "1.0", design: { files } });
const tokens = "ds/harbor/tokens.css";

test("relic.json names the copy of a design system that a package follows", () => {
  assert.equal(followed({ "relic.json": relic("ds/harbor"), [tokens]: "" }), "ds/harbor");
  for (const files of [
    {},
    { [tokens]: "" },
    { "relic.json": "{", [tokens]: "" },
    { "relic.json": '{"spec":"1.0"}', [tokens]: "" },
    { "relic.json": relic("ds/harbor") },
    { "relic.json": relic("ds/../ds/harbor"), [tokens]: "" },
    { "relic.json": relic("harbor"), "harbor/tokens.css": "" },
    { "relic.json": relic(["ds/harbor"]), [tokens]: "" },
  ])
    assert.equal(followed(files), undefined);
});

test("a system's names, themes and fonts are kept, each file found from its own folder", () => {
  const files = {
    "relic.json": relic("ds/harbor"),
    [tokens]: `:root, [data-theme="light"] { --color-ink: #0f2a2e; --space-1\\.5: 6px; --2xl: 40px; --ease_out: cubic-bezier(0.2, 0, 0, 1) }
      [data-theme="dark"] { --color-ink: color(display-p3 0.9 0.94 0.93) }
      .type-1\\.5 { padding: var(--space-1\\.5) } .\\32 xl { color: var(--color-ink) }
      .mark { background: url(assets/mark.svg) }
      @font-face { font-family: "Harbor Sans"; src: url("fonts/a.woff2") format("woff2"); font-weight: 400 700; font-style: italic }
      @font-face { font-family: Gone; src: url("../../../gone.woff2") }`,
  };
  const { css, faces } = designStyles(files, { assetUrl: (path) => "blob:" + path });
  assert.equal(
    css,
    '.or-root,[data-theme="light"]{--color-ink:#0f2a2e;--space-1\\.5:6px;--2xl:40px;--ease_out:cubic-bezier(0.2,0,0,1);}' +
      '[data-theme="dark"]{--color-ink:color(display-p3 0.9 0.94 0.93);}' +
      ".type-1\\.5{padding:var(--space-1\\.5);}.\\32 xl{color:var(--color-ink);}" +
      ".mark{background:url(blob:ds/harbor/assets/mark.svg);}",
  );
  const [sans, gone] = faces;
  assert.deepEqual(
    { ...sans },
    { family: "Harbor Sans", url: "blob:ds/harbor/fonts/a.woff2", weight: "400 700", style: "italic", range: undefined },
  );
  assert.deepEqual([gone.family, gone.url], ["Gone", undefined]);
});

test("a stylesheet takes in the package's own, once, and none from the web", () => {
  const files = {
    "css/a.css": '@import "b.css"; @import "/deck.css"; .a { color: red }',
    "css/b.css": '@import "a.css"; .b { color: red }',
    "css/late.css": ".late { color: red }",
  };
  const read = (css) => safeCss(css, { files, from: "deck.css" }).match(/\.\w+/g)?.join("") ?? "";
  assert.equal(read('@charset "utf-8"; @import "css/a.css"; @import url(css/b.css); .c { color: red }'), ".b.a.c");
  assert.equal(read('.c { color: red } @import "css/late.css";'), ".c");
  assert.equal(read('@import "css/late.css" print; @import url("css/late.css") layer(x) supports(color: red);'), "");
  assert.equal(read('@import "https://example.org/a.css"; @import "//example.org/a.css"; @import "../a.css";'), "");
});

test("an escape in a name can be a dot or a digit, and nothing that hides what it says", () => {
  const read = (css) => safeCss(css, { files: {} });
  assert.equal(read(":h\\6fst { color: red } .a\\{b { color: red } :\\68ost { color: red }"), "");
  assert.equal(read(".a { --x\\7b: 1px; color: r\\65 d; width: var(--a\\.b) }"), ".a{width:var(--a\\.b);}");
});

test("styles ask for a package's fonts by the names that the document has them under", () => {
  const face = (family, url = "blob:1") => ({ family, url, weight: "normal", style: "normal" });
  const names = faceNames([face("Harbor Sans"), face("M+ (1)*", "blob:2"), face("serif"), { ...face("Gone"), url: undefined }]);
  assert.deepEqual([...names.keys()], ["harbor sans", "m+ (1)*", "serif"]);
  const own = (name) => `"${names.get(name)}"`;
  const read = (css) => withFaces(css, names);
  const sans = own("harbor sans");
  assert.equal(read('a{font-family:"Harbor Sans",serif;}'), `a{font-family:${sans},"Harbor Sans",serif;}`);
  assert.equal(read("a{font:600 20px/1.2 harbor sans,serif;}"), `a{font:600 20px/1.2 ${sans},"harbor sans",serif;}`);
  assert.equal(read('a{--font-sans:"Harbor Sans",x;}'), `a{--font-sans:${sans},"Harbor Sans",x;}`);
  assert.equal(read('a{font-family:"M+ (1)*";}'), `a{font-family:${own("m+ (1)*")},"M+ (1)*";}`);
  // A word that means a kind of font isn't a font's name, unless it's in quotes.
  assert.equal(read('a{font-family:"serif",serif;}'), `a{font-family:${own("serif")},"serif",serif;}`);
  for (const css of [
    'a{content:"Harbor Sans";}',
    "a{font-family:Harbor Sans Mono;}",
    "a{background:url(data:x;Harbor Sans);}",
    ".Harbor{color:red;}",
  ])
    assert.equal(read(css), css);
  // The same files have the same name wherever they're used, and others don't.
  assert.equal(faceNames([face("Harbor Sans")]).get("harbor sans"), names.get("harbor sans"));
  assert.notEqual(faceNames([face("Harbor Sans", "blob:3")]).get("harbor sans"), names.get("harbor sans"));
});

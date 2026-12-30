import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as script from "../../../scripts/tokens-css.mjs";
import { decodeFiles, designData, designSystem, Markdown, officialReaders, readDesignSystem } from "../dist/index.js";
import { componentPage } from "../dist/component-page.js";
import { address, firstWords, groundOf, inWords, shownTheme } from "../dist/design-data.js";
import { unmarked } from "../dist/markdown.js";
import { sizer } from "../dist/preview-size.js";
import { safeCss } from "../dist/style.js";
import { selectMarker } from "../dist/registry.js";
import { cssSays, tokensCss } from "../dist/tokens-css.js";

function read(dir, prefix = "", files = {}) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) read(`${dir}/${entry.name}`, path + "/", files);
    else files[path] = readFileSync(`${dir}/${entry.name}`, "utf8");
  }
  return files;
}
const harbor = read("../../examples/design-system");
const look = (files, host) => designData(readDesignSystem(files["design-system.json"]), files, host);
const system = (marker, files = {}) => look({ "design-system.json": JSON.stringify({ title: "Kit", ...marker }), ...files });

test("a design system's tokens, components, pictures and documents, each in its own order", () => {
  const data = look(harbor);
  assert.equal(data.title, "Harbor");
  assert.deepEqual(data.themes, ["light", "dark"]);
  assert.deepEqual(data.problems, []);
  const ink = data.tokens.find((token) => token.id === "color.ink");
  assert.deepEqual([ink.name, ink.type, ink.is], ["color-ink", "color", ["#0f2a2e", "#e6f0ec"]]);
  assert.deepEqual(
    data.components.map(({ name, group, height, preview }) => [name, group, height, preview]),
    [
      ["Button", "Actions", 76, true],
      ["Sailing", "Board", 162, true],
    ],
  );
  assert.match(data.components[0].readme, /^Starts what the screen is for\./);
  const [logo] = data.pictures;
  assert.deepEqual([logo.id, logo.tile, logo.files.map((file) => file.name)], ["Logo", "l", ["mark.svg", "wordmark.svg"]]);
  // AGENTS.md is made from the rest, for agents.
  assert.deepEqual(
    data.guides.map((guide) => guide.path),
    ["README.md"],
  );
});

test("the package has the same token code as the script", () => {
  const input = { tokens: JSON.parse(harbor["design.tokens.json"]), resolver: JSON.parse(harbor["design.resolver.json"]) };
  assert.equal(tokensCss(input).css, script.tokensCss(input).css);
  assert.deepEqual(cssSays(harbor["tokens.css"]), script.cssSays(harbor["tokens.css"]));
});

test("what's wrong with a system is said, and the rest of it is shown", () => {
  const files = { ...harbor, "tokens.css": harbor["tokens.css"].replace("--color-buoy: #ffb81c", "--color-buoy: #ff0000") };
  assert.match(look(files).problems.join("\n"), /^tokens\.css says .*--color-buoy is #ff0000; the tokens say #ffb81c\.$/);
  assert.match(look({ ...harbor, "tokens.css": ":root { --x: 1 }" }).problems.join("\n"), /tokens\.css lacks .*--color-ink/);
  assert.match(look({ ...harbor, "design.resolver.json": "{" }).problems.join("\n"), /design\.resolver\.json isn't a JSON object/);
  // With no tokens.css it's drawn with what the tokens come to.
  const { "tokens.css": css, ...none } = harbor;
  assert.deepEqual(cssSays(look(none).css), cssSays(css));
  assert.deepEqual(look(none).problems, ["tokens.css isn't here, so this is what the tokens come to."]);
  for (const tokens of ["{", "[]", "null", '"x"']) {
    const data = look({ ...harbor, "design.tokens.json": tokens });
    assert.equal(data.tokens.length, 0);
    assert.ok(data.problems.length > 0, tokens);
    assert.equal(data.components.length, 2);
  }
  // Tokens are its values and README.md its rules. One of them is enough.
  const words = system({}, { "README.md": "# Kit\n\nBe brief.", "voice.md": "Kind.", "notes/a.md": "Not beside it." });
  assert.deepEqual([words.tokens, words.problems, words.themes], [[], [], ["light"]]);
  assert.deepEqual(
    words.guides.map((guide) => guide.path),
    ["README.md", "voice.md"],
  );
  // With no tokens, its themes are the ones that tokens.css has.
  assert.deepEqual(system({}, { "tokens.css": '[data-theme="dim"] { --x: 1px }' }).themes, ["light", "dim"]);
});

test("the marker's order comes first, then the others by name, and what isn't there is left out", () => {
  const preview = (name, card = "") => ({ [`components/${name}/preview.html`]: `<!-- @dsCard ${card} -->\n<b>x</b>` });
  const marker = {
    components: ["Tabs", "Gone", "Tabs"],
    groups: ["Icons"],
    assetGroups: {
      Icons: { name: "Small signs", tile: "s", order: ["b.svg", "no.svg"], files: { x: { name: "sent.png", blob: "abc" } } },
      Empty: { name: "Empty" },
    },
  };
  const files = {
    ...preview("Badge10"),
    ...preview("Badge2", 'group="Forms &quot; more" width=900 height="40" subtitle="Said here"'),
    ...preview("Tabs", "height=99999"),
    "components/Alone/README.md": "# Alone",
    "components/bundle.js": "",
    "assets/Icons/a.svg": "<svg/>",
    "assets/Icons/b.svg": "<svg/>",
    "assets/Icons/README.md": "# Icons",
    "assets/Photos/c.svg": "<svg/>",
    "_blob/abc.png": "data:image/png;base64,",
  };
  const data = system(marker, files);
  assert.deepEqual(
    data.components.map((part) => [part.name, part.preview, part.width, part.height]),
    [
      ["Tabs", true, 0, 8000],
      ["Alone", false, 0, 0],
      ["Badge2", true, 900, 40],
      ["Badge10", true, 0, 0],
    ],
  );
  assert.equal(data.components[2].about, "Said here");
  assert.deepEqual(
    data.pictures.map((group) => [group.name, group.readme, group.files.map((file) => file.path)]),
    [
      ["Small signs", "# Icons", ["assets/Icons/b.svg", "assets/Icons/a.svg", "_blob/abc.png"]],
      ["Photos", "", ["assets/Photos/c.svg"]],
    ],
  );
});

test("pictures are found by the host's paths, or by the names that the marker gives", () => {
  const input = {
    "design-system.json": btoa(JSON.stringify({ title: "Kit", assetGroups: { Logo: { order: ["mark.png", "gone.png"] } } })),
    "assets/Logo/mark.png": Uint8Array.of(137, 80, 78, 71),
    "assets/Logo/other.png": Uint8Array.of(137, 80, 78, 71),
  };
  const { files, assetUrl, paths } = decodeFiles(input);
  assert.deepEqual(paths, Object.keys(input));
  const names = (host) => look(files, host).pictures.flatMap((group) => group.files.map((file) => file.name));
  assert.deepEqual(names({ assetUrl, paths }), ["mark.png", "other.png"]);
  assert.deepEqual(names({ assetUrl }), ["mark.png"]);
  assert.deepEqual(names(), []);
});

test("a system with odd or hostile fields is read, and one with no title isn't", () => {
  for (const source of ["{", "[]", "{}", '{"title":" "}', '{"title":7}']) assert.throws(() => readDesignSystem(source));
  const odd = readDesignSystem(
    `{"title":"  A\\n  kit  ","components":["A",1,null],"groups":"x","fonts":[null,{"family":"F"}],"libraries":[{"name":"r"},{}],
      "assetGroups":{"__proto__":{"name":"P","order":["a.svg"]},"constructor":7,"Logo":{"name":3,"files":{"a":{"name":"a.png"},"b":[]}}}}`,
  );
  assert.equal(odd.title, "A kit");
  assert.deepEqual([odd.components, odd.groups, odd.fonts.length, odd.libraries.length], [["A"], [], 1, 1]);
  assert.deepEqual([...odd.assetGroups.keys()], ["__proto__", "Logo"]);
  assert.deepEqual(odd.assetGroups.get("Logo"), { name: "3", tile: "", order: [], files: [] });
  assert.equal(readDesignSystem(JSON.stringify({ title: "x".repeat(500) })).title.length, 120);
  const names = system({ components: ["__proto__", "constructor"] }, { "assets/__proto__/a.svg": "<svg/>" });
  assert.deepEqual([names.components, names.pictures[0].files.length], [[], 1]);
});

test("a design system is a draft: its reader is one that a host adds", () => {
  const readers = [...officialReaders, designSystem];
  assert.equal(selectMarker(harbor, officialReaders), "index.html");
  assert.equal(selectMarker(harbor, readers), "design-system.json");
  assert.equal(selectMarker({ ...harbor, "sheet.json": "{}" }, readers), "sheet.json");
});

test("names, first words, themes and grounds", () => {
  assert.deepEqual(["TabBar", "surface-raised", "URL", "iOS switch", ""].map(inWords), [
    "Tab bar",
    "Surface raised",
    "URL",
    "IOS switch",
    "",
  ]);
  assert.deepEqual(firstWords("# Button\n\nStarts *what* the [screen](x.md) is `for`.\n\nMore."), ["Starts what the screen is for.", true]);
  assert.deepEqual(firstWords("# Button\n\nOnly this."), ["Only this.", false]);
  assert.deepEqual(firstWords("# Button\n\n- a\n- b"), ["", true]);
  assert.deepEqual(firstWords("# Button"), ["", false]);
  assert.deepEqual(firstWords("Use `Button_Primary`, not Button_Plain &amp; co."), ["Use Button_Primary, not Button_Plain & co.", false]);
  const start = Date.now();
  assert.equal(firstWords("a" + "[".repeat(1e6))[1], true);
  assert.equal(unmarked("a" + "[".repeat(1e5)).length, 1e5 + 1);
  assert.ok(Date.now() - start < 3000);
  assert.equal(address("assets/Logo/\ud800 \u{1f6a2}.svg"), "assets/Logo/%EF%BF%BD%20%F0%9F%9A%A2.svg");
  const themes = ["Light", "dark", "sepia"];
  assert.deepEqual(
    [shownTheme(themes, "", "light"), shownTheme(themes, "", "dark"), shownTheme(themes, "sepia", "dark"), shownTheme(["a", "b"], "c", "dark")],
    ["Light", "dark", "sepia", "a"],
  );
  const color = (...path) => ({ path, type: "color", name: path.join("-") });
  const is = (token) => token.name;
  assert.equal(groundOf([color("color", "ink"), color("color", "surface"), color("color", "background")], is, "light"), "color-background");
  assert.equal(groundOf([color("color", "background"), color("color", "deck"), color("relic", "ground")], is, "light"), "relic-ground");
  assert.equal(groundOf([color("color", "ink")], is, "dark"), "#16181d");
  assert.equal(groundOf([color("color", "button", "bg")], is, "light"), "#fff");
  assert.equal(groundOf([color("color", "button", "bg"), color("color", "semantic", "surface", "bg")], is, "light"), "color-semantic-surface-bg");
});

test("a document's links and pictures start from its own folder, and its headings from the page's", () => {
  const source = "# One\n\n## Two\n\n[Button](../Button/README.md) [Web](https://example.com) [Out](../../../x.md)\n\n![Mark](mark.svg)\n";
  const host = { assetUrl: (path) => (path === "components/Tabs/mark.svg" ? "blob:mark" : undefined) };
  const opened = [];
  const html = renderToStaticMarkup(
    createElement(Markdown, {
      source,
      files: { "components/Button/README.md": "" },
      host,
      from: "components/Tabs/README.md",
      level: 3,
      open: (path) => (path === "components/Button/README.md" ? () => opened.push(path) : undefined),
    }),
  );
  assert.match(html, /<h3[^>]*>One<\/h3>/);
  assert.match(html, /<h4[^>]*>Two<\/h4>/);
  assert.match(html, /<button type="button" class="or-text-link">Button<\/button>/);
  assert.match(html, /<img[^>]*src="blob:mark"/);
  // As it was for everyone else.
  assert.match(renderToStaticMarkup(createElement(Markdown, { source: "# One", files: {} })), /<h1[^>]*>One<\/h1>/);
});

const said = (url) => decodeURIComponent(url.slice(url.indexOf(",") + 1));
const all = (html, find) => [...html.matchAll(find)].map((found) => found[1]);

test("a component's page has all that draws it inside, and asks the web for nothing", async () => {
  const files = {
    "tokens.css": ':root { --ink: #111 } @font-face { font-family: F; src: url("fonts/f.woff2") }',
    "components/bundle.css": '@import "./more.css"; .a { background: url(../assets/Logo/a.svg) } /* url(no.svg) */',
    "components/more.css": '@import url("bundle.css"); .more::after { content: "url(x.svg)" }',
    "components/bundle.js": "window.Kit = 1;",
    "libs/r.js": "window.R = 1;",
    "assets/Logo/a.svg": "<svg/>",
    "components/Tabs/preview.html":
      '<!-- @dsCard --><!doctype html><html lang="en"><head><title>Tabs</title><style>b { background: url("../../assets/Logo/a.svg") }</style></head>' +
      '<body><img src="../../assets/Logo/a.svg" srcset="../../assets/Logo/a.svg 2x, https://example.com/b.png 3x"><a href="../../x.html">x</a>' +
      '<textarea>Fish &amp; &lt;b&gt;chips</textarea><script src="tabs.js" defer></script></body></html>',
    "components/Tabs/tabs.js": "document.title = 1;",
  };
  const assetUrl = (path) => (path === "fonts/f.woff2" ? "data:font/woff2;base64,AAAA" : undefined);
  const html = await componentPage("components/Tabs/preview.html", { files, host: { assetUrl }, libraries: ["libs/r.js"], theme: "dark" });
  // The policy is ahead of all that the file has, whatever that is.
  assert.match(html, /^<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'[^>]*><script>/);
  assert.ok(html.indexOf('<!-- @dsCard --><!doctype html><html lang="en"><head><title>') > 0);
  const [policy] = all(html, /Content-Security-Policy" content="([^"]*)"/g);
  assert.doesNotMatch(policy, /https?:|\*|connect-src|unsafe-eval/);
  assert.match(policy, /form-action 'none'; base-uri 'none'/);
  const [tokens, bundle] = all(html, /<link rel="stylesheet" href="([^"]+)"/g).map(said);
  assert.match(tokens, /url\("data:font\/woff2;base64,AAAA"\)/);
  assert.match(bundle, /^@import url\("data:text\/css[^"]+"\); \.a \{ background: url\("data:image\/svg\+xml[^"]+"\) \} \/\* url\(no\.svg\) \*\/$/);
  // A sheet that's in the one it takes in comes to nothing there, and words in quotes stay words.
  const more = said(all(bundle, /@import url\("([^"]+)"\)/g)[0]);
  assert.match(more, /^@import url\("data:text\/css;charset=utf-8,"\); \.more::after \{ content: "url\(x\.svg\)" \}$/);
  // Libraries, then the bundle, before the preview's own.
  const scripts = all(html, /<script[^>]* src="([^"]+)"/g).map(said);
  assert.deepEqual(scripts, ["window.R = 1;", "window.Kit = 1;", "document.title = 1;"]);
  assert.match(html, /srcset="data:image\/svg\+xml[^"]+ 2x, https:\/\/example\.com\/b\.png 3x"/);
  assert.match(html, /<a href="\.\.\/\.\.\/x\.html">/);
  assert.match(html, /<textarea>Fish &amp; &lt;b&gt;chips<\/textarea>/);
  assert.match(html, /set\("dark"\)/);

  // One that loads them itself isn't given them twice, and a theme's name can't be code.
  files["components/Tabs/preview.html"] =
    '<link rel="stylesheet" href="../../tokens.css"><link rel="preload" href="../bundle.css"><script src="../bundle.js"></script><b>x</b>';
  const own = await componentPage("components/Tabs/preview.html", { files, theme: '");alert(1)//' });
  assert.match(own, /^<!doctype html><meta/);
  assert.equal(all(own, /<link rel="(stylesheet)"/g).length, 2);
  assert.equal(all(own, /<(script) src/g).length, 1);
  assert.match(own, /set\(""\)/);
});

test("a component's page takes in what other tools write", async () => {
  const files = {
    "components/bundle.css": '@import"a.css";@import/**/"b.css";',
    "components/a.css": ".a{}",
    "assets/a.svg": "<svg/>",
    "assets/b.svg": "<svg/>",
    "assets/icons.svg": '<?xml version="1.0"?><svg><symbol id="star"><path fill="url(#g)"/><use href="#dot"/></symbol><g id="dot"/></svg>',
    "libs/r.js": "window.R = 1;",
    "components/bundle.js": "window.Kit = R;",
    "components/T/preview.html":
      '<img srcset="../../assets/a.svg 1x,../../assets/b.svg 2x" src="../../assets/a.svg#wide"><svg><use xlink:href="../../assets/icons.svg#star"/></svg>' +
      '<meta http-equiv="refresh" content="0;url=/orders"><script src="../../libs/r.js"></script><script>Kit;</script>',
  };
  const html = await componentPage("components/T/preview.html", { files, libraries: ["libs/r.js"], theme: "light" });
  assert.match(said(all(html, /<link rel="stylesheet" href="([^"]+)"/g)[0]), /^@import"?url\("data:text\/css/);
  assert.match(html, /srcset="data:[^ ]+ 1x, data:[^ ]+ 2x"/);
  assert.match(html, /src="data:image\/svg\+xml[^"]+%3E#wide"/);
  // An icon of another file is in the page, under a name that's only its own.
  assert.match(html, /<svg><use href="#or-0-star"\/><\/svg>/);
  assert.match(html, /<symbol id="or-0-star"><path fill="url\(#or-0-g\)"\/><use href="#or-0-dot"\/><\/symbol><g id="or-0-dot"\/>/);
  // The bundle comes after the library that the preview loads itself.
  assert.deepEqual(all(html, /<script(?: src="([^"]+)")?>/g).slice(1).map((url) => url && said(url)), ["window.R = 1;", "window.Kit = R;", undefined]);
  assert.doesNotMatch(html, /http-equiv="refresh"/);
  // Files that ask for each other over and over come to an end.
  const loop = Object.fromEntries(
    Array.from({ length: 24 }, (_, i) => [`s${i}.css`, `@import "s${i + 1}.css";@import "s${i + 1}.css?2";`]),
  );
  const start = Date.now();
  await assert.rejects(componentPage("p.html", { files: { ...loop, "p.html": '<link rel="stylesheet" href="s0.css">' }, theme: "" }), /Too much/);
  assert.ok(Date.now() - start < 3000);
});

test("a still's styles have what a page of its own would have", () => {
  const still = (css) => safeCss(css, { files: {}, still: true });
  const page = (css) => safeCss(css, { files: {} });
  const css = "@layer a, b; @layer a { p { width: 50vw; margin: 2rem !important } }";
  assert.deepEqual([still(css), page(css)], ["@layer a,b;@layer a{p{width:50cqw;margin:calc(2*var(--or-rem))!important;}}", ""]);
  // A rule in a rule, with its & or without.
  assert.equal(still("a{b{color:red}color:tan;c:hover{color:red} & d{top:0}}"), "a{color:tan;b{color:red;}c:hover{color:red;}& d{top:0;}}");
  // The box is its window, but not for a printer.
  assert.equal(still("@media (min-width: 40em) { p { top: 0 } }"), "@container or-window (min-width:640px){p{top:0;}}");
  assert.equal(still("@media print { p { top: 0 } }"), "@media print{p{top:0;}}");
  for (const no of ["a{:host{color:red}}", "a{b{background:url(//x.test/a)}}", "@layer a{b{color:expression(1)}}", "@media (x:url(y)){a{top:0}}"])
    assert.equal(still(no), "", no);
  // A large file that's full of what isn't CSS is left out, rather than read for ever.
  assert.equal(still("a{" + "b{top:0};".repeat(40000) + "}"), "");
});

test("a preview gets the height it asks for, and one that would never have enough stays small", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // A page in a frame: `needs` is what it says at a time, in a window of a height. It says so when either changes.
  function play(needs, { steps = 200, window: tells = true } = {}) {
    const seen = [160];
    const sizes = sizer(({ height }) => height && seen.push(height), 400);
    const hear = (said) => sizes.hear(said, (height) => height || 160);
    for (let step = 0; step < steps; step++) {
      const window = seen.at(-1);
      for (let twice = 0; twice < 2; twice++) hear({ height: needs(window, step), wide: 0, window: tells ? window : undefined });
      t.mock.timers.tick(16);
    }
    t.mock.timers.tick(1000);
    hear({ height: needs(seen.at(-1), steps), wide: 0, window: seen.at(-1) });
    t.mock.timers.tick(1000);
    return seen;
  }
  assert.deepEqual(play(() => 300), [160, 300]);
  assert.deepEqual(play(() => 40), [160, 40]);
  // Rows that come in, one that opens, and pictures that load one by one.
  assert.equal(play((_, step) => 40 + Math.min(14, step) * 38).at(-1), 572);
  assert.equal(play((_, step) => Math.min(420, 30 + step * 13)).at(-1), 420);
  assert.equal(play((_, step) => 180 + Math.floor(Math.min(step, 150) / 15) * 46).at(-1), 640);
  // A body of 100vh with a padding, one of 150vh, and one that says nothing of its window.
  for (const tells of [true, false]) {
    const grows = play((window) => window + 16, { window: tells });
    assert.ok(Math.max(...grows) < 300 && grows.at(-1) === 176, grows.join());
  }
  assert.equal(play((window) => window * 1.5).at(-1), 240);
  assert.deepEqual(play(() => 1e9), [160, 6000]);
  assert.deepEqual(play(() => 0), [160]);

  // As wide as it says, but not wider each time.
  const wide = [];
  const sizes = sizer((size) => wide.at(-1) !== size.wide && wide.push(size.wide));
  for (let i = 0; i < 20; i++) sizes.hear({ height: 160, wide: (wide.at(-1) ?? 800) + 32, window: 160 }, () => 160);
  assert.deepEqual(wide, [832, 864, 896]);
  sizes.again();
  assert.equal(wide.at(-1), 0);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as script from "../../../scripts/tokens-css.mjs";
import { decodeFiles, designData, designSystem, Markdown, officialReaders, readDesignSystem } from "../dist/index.js";
import { componentPage } from "../dist/component-page.js";
import { firstWords, groundOf, inWords, shownTheme } from "../dist/design-data.js";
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
  const themes = ["Light", "dark", "sepia"];
  assert.deepEqual(
    [shownTheme(themes, "", "light"), shownTheme(themes, "", "dark"), shownTheme(themes, "sepia", "dark"), shownTheme(["a", "b"], "c", "dark")],
    ["Light", "dark", "sepia", "a"],
  );
  const color = (...path) => ({ path, type: "color", name: path.join("-") });
  const is = (token) => token.name;
  assert.equal(groundOf([color("color", "ink"), color("color", "surface"), color("color", "background")], is, "light"), "color-background");
  assert.equal(groundOf([color("color", "ink")], is, "dark"), "#16181d");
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
      '<script src="tabs.js" defer></script></body></html>',
    "components/Tabs/tabs.js": "document.title = 1;",
  };
  const assetUrl = (path) => (path === "fonts/f.woff2" ? "data:font/woff2;base64,AAAA" : undefined);
  const html = await componentPage("components/Tabs/preview.html", { files, host: { assetUrl }, libraries: ["libs/r.js"], theme: "dark" });
  assert.match(html, /^<!-- @dsCard --><!doctype html><html lang="en"><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'/i);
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

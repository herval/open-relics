// The hosts here pass. And the test finds what's wrong: hosts with one fault each, and all that it has to say of each.
//   npm run test:conformance

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { cases, check, filesOf, folderOf } from "./check.mjs";
import react from "./hosts/react.mjs";
import scripts from "./hosts/scripts.mjs";

const { chromium } = createRequire(new URL("../packages/react/package.json", import.meta.url))("playwright-core");
const { CHROME_PATH: executablePath } = process.env;
const browser = chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
after(async () => (await browser).close());
const all = Object.fromEntries((await cases()).map((one) => [one.name, one]));

describe("the test passes", { concurrency: 3 }, () => {
  for (const host of ["react", "react-no-frames", "scripts"])
    test(host, async (t) => {
      const args = ["run.mjs", `hosts/${host}.mjs`].map((path) => fileURLToPath(new URL(path, import.meta.url)));
      const [failed, said] = await new Promise((done) => execFile(process.execPath, args, (e, out, err) => done([e, out + err])));
      t.diagnostic(said);
      assert.ok(!failed, said);
    });
});

// A host that reads a package wrong, is given other files than are there, or draws or writes something else.
const reads = (wrong) => ({ ...react, read: (folder) => ({ ...react.read(folder), ...wrong(react.read(folder)) }) });
const given = (wrong) => ({
  ...react,
  open(folder, theme) {
    const files = filesOf(folder);
    wrong(files);
    return react.open(folderOf(files), theme);
  },
});
const draws = (from, to) => ({
  ...react,
  open(folder, theme) {
    const { html } = react.open(folder, theme);
    assert.ok(html.includes(from), `the host has no ${from}`);
    return { html: html.replaceAll(from, () => to) };
  },
});
const adds = (more) => ({ ...react, open: (folder, theme) => ({ html: react.open(folder, theme).html + more(filesOf(folder)) }) });
const readsOnly = (host) => ({ ...host, levels: { "design-system": ["Reader"] } });
const writes = (wrong) => ({
  ...scripts,
  levels: { "design-system": ["Reader", "Editor", "Host"] },
  write(folder, change) {
    const files = scripts.write(folder, change);
    wrong(files, filesOf(folder), change);
    return files;
  },
});
const edit = (path, from, to) => (files) => {
  const was = String(files[path]);
  assert.ok(was.includes(from), `${path} has no ${from}`);
  files[path] = was.replaceAll(from, to);
};
const inBoth = (...names) => names.flatMap((name) => [`${name} in dark`, `${name} in light`]);
const styles = (css) => adds(() => `<style>${css}</style>`);
const drawn = inBoth("drawn");
const tokens = (from, to) => (files) => {
  files["ds/test-card/tokens.css"] = String(files["ds/test-card/tokens.css"]).replace(from, to);
};
// A host that draws in another theme of the system's than it should, by its own.
const inTheme = (wrong) => ({
  ...react,
  open: (folder, theme) => (wrong[theme] ? given(edit("relic.json", '"title": "Test card"', `"theme": "${wrong[theme]}"`)) : react).open(folder, theme),
});

const faults = [
  ["names nothing that can't be used", reads(() => ({ problems: [] })), { unusable: ["problems"], "tokens-css": ["problems"] }],
  ["finds a fault where there's none", reads(() => ({ problems: ["color.ink is odd"] })), { "every-type": ["problems"] }],
  ["puts the parts in order by name", reads(({ components }) => ({ components: components.sort((a, b) => (a.name < b.name ? -1 : 1)) })), { parts: ["components"] }],
  ["puts the themes in order by name", reads(({ themes }) => ({ themes: themes.sort() })), { themes: ["themes"] }],
  ["draws with the tokens where tokens.css differs", given((files) => delete files["tokens.css"]), { "tokens-css": ["looks in light"] }],
  ["has a color one step off", given(edit("design.tokens.json", "0.1098", "0.1137")), { "every-type": ["looks in light"] }],
  ["doesn't say an alias again in each theme", given(edit("tokens.css", "--color-link: var(--color-text);", "")), { themes: ["looks in contrast", "looks in dark", "looks in light"] }],
  ["leaves out the fonts", given((files) => Object.keys(files).filter((path) => /^fonts\//.test(path)).forEach((path) => delete files[path])), { fonts: ["looks in light"] }],
  ["draws a deck in the system over the deck's own", given(edit("deck.css", "#ff7a45", "#1c2321")), { deck: ["looks in light"] }],
  ["takes a copy from outside ds/", given(edit("deck.css", "section {", ":root { --color-ink: #ff0000 } section {")), { "deck-with-no-copy": ["looks in light"] }],
  ["is always light", { ...react, open: (folder) => react.open(folder, "light") }, { previews: ["looks in dark"] }],
  ["leaves out bundle.css", given((files) => delete files["components/bundle.css"]), { previews: inBoth("asked-styles", "given-styles", "looks") }],
  ["runs the libraries in another order", given(edit("design-system.json", "lib/first.js", "lib/second.js")), { previews: inBoth("given-bundle", "given-libraries") }],
  ["lets a preview ask the web", draws('http-equiv="Content-Security-Policy" content="${', 'data-was="${'), { sealed: ["fetch", "font", "picture", "script", "socket", "style"].map((name) => `no-${name} in light`) }],
  ["gives a preview the app's own origin", draws('sandbox:"allow-scripts"', 'sandbox:"allow-scripts allow-same-origin"'), { sealed: ["cookies", "origin", "parent", "storage"].map((name) => `no-${name} in light`) }],
  ["runs previews with no sandbox, as a Reader", readsOnly(draws('sandbox:"allow-scripts"', 'sandbox:"allow-scripts allow-same-origin"')), { sealed: ["sandbox"] }],
  ["puts the README in as it is", adds((files) => files["README.md"]), { sealed: ["sandbox"] }],
  ["shows no values but the colors", styles(".or-ds-type, .or-ds-others { display: none }"), { harbor: ["names"] }],
  ["keeps to itself what can't be used", styles(".or-ds-problems { display: none }"), { unusable: ["names"] }],
  ["draws a doc and the rest as if they followed nothing", given(edit("relic.json", '"files": "ds/test-card"', '"was": "ds/test-card"')), { doc: drawn, "doc-type": drawn, sheet: drawn, whiteboard: drawn, dashboard: drawn }],
  ["writes in the system's color on a color of the file's own", styles(".or-designed :is(td, [data-filled]) { color: var(--or-text) !important }"), { doc: ["drawn in dark"], "sheet-own-colors": drawn, whiteboard: drawn }],
  ["writes in white on a middle tone", draws('??"#000000"', '??"#ffffff"'), { "sheet-own-colors": drawn, whiteboard: drawn }],
  ["takes a type style's size where only its font goes", styles(".or-designed :is(.or-sheet td, .or-figure, .or-filter button) { font-size: var(--or-body-font-size) !important }"), { doc: [], sheet: drawn, dashboard: drawn }],
  ["leaves out the fonts", styles(".or-designed * { font-family: serif !important }"), { doc: drawn, "doc-type": drawn, sheet: drawn, whiteboard: drawn, dashboard: drawn }],
  ["loads a font's first file alone", given((files) => delete files["ds/test-card/fonts/bars-bold.ttf"]), { "doc-type": drawn }],
  ["writes every title in bold", styles(".or-doc h1 { font-weight: 700 !important }"), { "doc-type": drawn }],
  ["leaves out the letter spacing", styles(".or-doc h1 { letter-spacing: 0 !important }"), { "doc-type": drawn }],
  ["leaves out the line height", styles(".or-doc article { line-height: 1.6 !important }"), { "doc-type": drawn }],
  ["has the third level as large as the second", styles(".or-doc h3 { font-size: 40px !important }"), { "doc-type": drawn }],
  ["has a deep heading smaller than the words", styles(".or-doc h6 { font-size: 15px !important }"), { "doc-type": drawn }],
  ["has corners of its own", styles(".or-designed :is(pre, .or-callout, .or-panel) { border-radius: 8px !important }"), { doc: drawn, dashboard: drawn }],
  ["has lines of its own", styles(".or-designed { --or-border: #d5dae2 !important }"), { sheet: drawn }],
  ["has small print of its own", styles(".or-designed { --or-muted: #808080 !important }"), { sheet: drawn, dashboard: drawn }],
  ["writes a sheet's letters and numbers as it writes the cells", styles(".or-sheet-scroll :is(thead th, tbody th) { color: var(--or-text) !important }"), { sheet: drawn }],
  ["writes a figure in a font of its own", styles(".or-designed .or-figure { font-family: system-ui !important }"), { dashboard: drawn, "few-names": drawn }],
  ["has callouts of its own", styles(".or-designed .or-callout { background: #e7f0ff !important; color: #12305c !important }"), { doc: drawn, "see-through": drawn }],
  ["says what's good in green of its own", styles(".or-designed { --or-positive: #188038 !important }"), { dashboard: drawn }],
  ["has the colors of a chart of its own", styles(".or-designed { --or-series-1: #146657 !important }"), { dashboard: drawn }],
  ["has the colors of a chart in another order", given(tokens(/--relic-series-([12])/g, (_, n) => `--relic-series-${3 - n}`)), { dashboard: drawn }],
  ["writes in white on a button that's on", styles('.or-filter [aria-pressed="true"] { color: #fff !important }'), { dashboard: drawn, "few-names": drawn }],
  ["knows no color but #rrggbb", given(edit("ds/test-card/tokens.css", "oklch(", "none(")), { dashboard: drawn }],
  ["draws a whiteboard in dark where it's dark itself", inTheme({ dark: "dark" }), { whiteboard: ["drawn in dark"] }],
  ["draws a whiteboard in the theme called light", inTheme({ light: "light", dark: "light" }), { whiteboard: drawn }],
  ["takes the first theme for the light one", inTheme({ light: "dark" }), { sheet: ["drawn in light"] }],
  ["passes over the theme that relic.json names", given(edit("relic.json", '"theme"', '"was"')), { "kept-in-a-theme": drawn, "whiteboard-in-dark": drawn, "sheet-own-colors": ["drawn in light"], "dashboard-in-a-theme": drawn }],
  ["has greens and reds that don't read on the system's ground", styles(".or-designed { --or-positive: #147454 !important; --or-negative: #b32928 !important }"), { "dashboard-in-a-theme": drawn }],
  ["draws a see-through color as a full one", given(tokens(/ \/ 0\.\d+\)/g, ")")), { "see-through": drawn }],
  ["takes a ground with no words to go on it", styles(".or-designed { background: #d9f0e3 }"), { "ground-alone": drawn, "no-relic": drawn }],
  ["takes the other colors where it leaves out those two", styles(".or-doc :is(a, .or-text-link) { color: #0a5c8f !important }"), { "ground-alone": drawn }],
  ["takes any type style where there's none under relic", given(edit("ds/test-card/tokens.css", ".type-", ".relic-")), { "no-relic": drawn }],
  ["has the system's font win over the doc's", given((files) => delete files["doc.json"]), { "own-font": drawn }],
  ["puts tokens.css in its own page", adds((files) => `<style>${files["ds/test-card/tokens.css"]}</style>`), { "odd-values": drawn }],
  ["puts the name of a font in its styles as it is", adds((files) => `<style>pre { font-family: ${/--relic-code: (.+);/.exec(files["ds/test-card/tokens.css"])[1]} }</style>`), { "odd-values": drawn }],
  ["goes by the system's tokens where tokens.css differs", given((files) => (files["ds/test-card/tokens.css"] = filesOf(all.doc.folder)["ds/test-card/tokens.css"])), { "odd-values": drawn }],
  ["drops a file it doesn't know", writes((files) => delete files["notes.txt"]), { "taken-in": ["other files"] }],
  ["keeps somebody else's AGENTS.md", writes((files, was) => (files["AGENTS.md"] = was["AGENTS.md"])), { "taken-in": ["AGENTS.md"] }],
  ["leaves tokens.css as it was", writes((files, was) => (files["tokens.css"] = was["tokens.css"])), { "a-change": ["a valid package", "tokens.css in light"] }],
  ["forgets a field it doesn't know", writes((files) => (files["design-system.json"] = '{ "title": "Changed" }')), { "a-change": ["other values"] }],
  ["changes the first theme for a change to another", writes((files, was, change) => Object.assign(files, scripts.write(folderOf(was), { ...change, theme: "light" }))), { "a-change-in-dark": ["tokens.css in dark", "tokens.css in light"] }],
];
// The checks that the host doesn't pass without a fault either.
const missed = (name, what) => Object.keys(react.misses).some((miss) => `${name}: ${what}`.startsWith(miss));

// Hosts that draw these in another way, and that's theirs to say.
const fair = [
  ["sets the name of a panel in small, spaced capitals", styles(".or-panel h3 { font-size: 12px !important; letter-spacing: 0.08em; text-transform: uppercase; color: var(--or-muted) !important }"), ["dashboard", "few-names"]],
  ["has a wide shadow round what lies on the ground", styles(":is(.or-panel, .or-callout, pre) { box-shadow: 0 4px 16px rgb(0 0 0 / 0.2) !important }"), ["doc", "dashboard"]],
  ["writes in half a color where it's in its own", styles(".or-in-app :is(h1, p, td, .or-element) { color: rgb(0 0 0 / 0.87) }"), ["ground-alone"]],
  ["shows a sheet with no letters or numbers", styles(".or-sheet-scroll th { visibility: hidden }"), ["sheet"]],
  ["has tight cells", styles(".or-sheet td, .or-sheet td > * { height: 20px !important; padding: 0 3px !important; line-height: 20px; font-size: 13.3px !important }"), ["sheet", "sheet-own-colors"]],
  ["has bars of its own round the package", adds(() => '<style>body { margin: 64px 0 0 220px !important } nav { position: fixed; inset: 0 0 auto; height: 64px; background: #20262e; color: #fff }</style><nav>My app</nav>'), ["doc", "sheet", "whiteboard", "dashboard"]],
  ["shows a filter as a menu", styles(".or-filter button { border: 0 !important; border-radius: 0 !important; padding: 0 !important; width: 264px; height: 22px } .or-filter button:not([aria-pressed='true']) { display: none }"), ["dashboard", "few-names"]],
  ["has a rem of its own", styles("html { font-size: 62.5% }"), ["doc-type"]],
  ["shows a photo and a field of its own", adds(() => `<nav><input style="width: 240px; height: 40px; border: 0; background: #eceff1"><canvas width="1200" height="200"></canvas></nav>
<style>body { margin-top: 260px !important } nav { position: absolute; inset: 0 0 auto }</style><script>
  const g = document.querySelector("canvas").getContext("2d"), photo = g.createImageData(1200, 200);
  let some = 7;
  photo.data.forEach((_, i, all) => (all[i] = i % 4 === 3 ? 255 : (some = (some * 16807) % 2147483647) % 256));
  g.putImageData(photo, 0, 0);
</script>`), ["no-relic", "own-font", "ground-alone", "dashboard"]],
  ["is dense, and has no lines in a doc's table", styles(".or-designed .or-figure { font-size: 18px !important } .or-panel h3, .or-filter button { font-size: 12px !important } .or-doc table { border-collapse: separate; border-spacing: 3px } .or-doc :is(td, th) { border: 0 !important }"), ["doc", "dashboard", "few-names"]],
  ["puts each letter on a whole pixel, as on Linux", styles(".or-panel h3 { font-size: 12.8px !important; letter-spacing: -0.96px !important }"), ["dashboard", "few-names"]],
  ["has see-through bars in a chart, and its deepest heading in muted", styles(".or-chart svg rect { fill-opacity: 0.8 } .or-doc h6 { color: var(--or-muted) !important }"), ["dashboard", "doc-type"]],
  ["draws a quote for a callout", styles(".or-callout { background: none !important; border-left: 3px solid var(--or-border) }"), ["doc"]],
];

describe("it finds a host that", { concurrency: 7 }, () => {
  for (const [what, host, due] of faults)
    test(what, async () => {
      for (const name of Object.keys(due)) {
        const results = await check(host, all[name], await browser);
        const wrong = results.filter((one) => one.wrong && !missed(name, one.what)).map((one) => one.what);
        assert.deepEqual(wrong.sort(), due[name], name);
      }
    });
});

describe("it passes a host that", { concurrency: 7 }, () => {
  for (const [what, host, names] of fair)
    test(what, async () => {
      for (const name of names) {
        const results = await check(host, all[name], await browser);
        assert.deepEqual(results.filter((one) => one.wrong).map((one) => `${name}: ${one.what}: ${one.wrong}`), []);
      }
    });
});

// What follows a design system, in Chrome: the colors, themes, type and fonts of the copy it carries.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { boxFont } from "./font.mjs";
import { openOffice } from "./office-file.mjs";

const system = {
  "relic.json": JSON.stringify({ spec: "1.0", design: { files: "ds/harbor", title: "Harbor" } }),
  "ds/harbor/tokens.css": `:root { --font-sans: "Harbor Sans", monospace; --space-1\\.5: 6px }
    :root, [data-theme="light"] { --color-ground: #e8efe9; --color-ink: #0f2a2e }
    [data-theme="dark"] { --color-ground: #0c1a1c; --color-ink: #e6f0ec }
    .type-title { font-family: var(--font-sans); font-size: 34px; font-weight: 700 }
    @font-face { font-family: "Harbor Sans"; src: url("fonts/harbor.ttf") format("truetype"); font-weight: 400 700; font-style: normal; font-display: swap; }`,
  "ds/harbor/fonts/harbor.ttf": boxFont("Harbor Sans", 2000),
};
const deck = {
  ...system,
  "deck.json": JSON.stringify({ order: ["a", "b"], faces: { own: { family: "Own", files: [{ src: "files/own.ttf" }] } } }),
  "deck.css": `@import "files/more.css"; @import url("https://example.org/web.css");
    section { background: var(--color-ground); color: var(--color-ink); padding: var(--space-1\\.5) }
    section .type-title { font-size: 100px }`,
  "files/more.css": ".more { color: #0000ff }",
  "files/own.ttf": boxFont("Own", 500),
  "slides/a.html": `<section id="a"><h1><span class="type-title">iii</span></h1>
    <p class="more">Imported</p><p><span style="font: 100px/1.2 Own, monospace">own</span></p></section>`,
  "slides/b.html": `<section id="b" data-theme="dark"><p>Dark</p></section>`,
};
const page = {
  ...system,
  "index.html": `<!doctype html><html data-theme="dark"><head><link rel="stylesheet" href="ds/harbor/tokens.css">
    <style>body { background: var(--color-ground) } h1 { color: var(--color-ink) }</style></head>
    <body><h1 class="type-title"><span>iii</span></h1></body></html>`,
};

// What a doc, a sheet, a whiteboard and a dashboard take of it: its values in the group "relic".
const given = {
  ...system,
  "ds/harbor/tokens.css": `:root { --relic-action: #ffb81c; --relic-radius: 5px; --relic-code: "Harbor Sans", monospace; --relic-series-1: #aa00aa }
    :root, [data-theme="light"] { --relic-ground: #e8efe9; --relic-text: #0f2a2e; --relic-card: #ffffff; --relic-muted: #48615f }
    [data-theme="dark"] { --relic-ground: #0c1a1c; --relic-text: #e6f0ec; --relic-card: #152a2d; --relic-muted: #9db5af }
    .relic-title { font-family: "Harbor Sans", monospace; font-size: 50px; font-weight: 400; letter-spacing: 1px; line-height: 1.5 }
    .relic-heading { font-family: monospace; font-size: 30px; font-weight: 400; letter-spacing: 0; line-height: 1.5 }
    .relic-body { font-family: "Harbor Sans", monospace; font-size: 10px; font-weight: 400; letter-spacing: 0; line-height: 2 }
    body, .or-doc { background: #ff0000 !important }
    @font-face { font-family: "Harbor Sans"; src: url("fonts/harbor.ttf") format("truetype"); }`,
};
const words = `# <u>iii</u>

<sub>iii</sub> and \`iii\` in <span data-c="blue">blue</span>, [[Status: Late]] and [[2027-01-08]]

\`\`\`choices
Status: Late:yellow
\`\`\`

> ⛴️ Said aside

## Second

### Third

| One | Two |
| --- | --- |
| Pale | Plain |
{: fills="1,0:yellow"}
`;
const doc = { ...given, "doc.md": words };
const sheet = {
  ...given,
  "sheet.json": JSON.stringify({
    tabs: [
      {
        id: "a",
        name: "One",
        columns: [{ id: "x" }, { id: "y" }],
        charts: [{ id: "c", kind: "bar", title: "Two bars", x: "A1:A2", series: [{ values: "B1:B2" }], at: "D1:F8" }],
      },
      { id: "b", name: "Two", columns: [{ id: "x" }] },
    ],
  }),
  "rows.json": JSON.stringify({
    a: [{ cells: { x: "iii", y: 1 } }, { cells: { x: "Filled", y: 2 }, styles: { x: { fill: "yellow" } } }],
    b: [],
  }),
};
const board = {
  ...given,
  "board.json": JSON.stringify({ v: 1, order: ["plain", "own", "words"] }),
  "rows.json": JSON.stringify({
    "elements/plain": { type: "shape", x: 0, y: 0, w: 100, h: 60, text: "Plain" },
    "elements/own": { type: "shape", x: 200, y: 0, w: 100, h: 60, text: "Own", color: "yellow" },
    "elements/words": { type: "text", x: 0, y: 100, text: "Words" },
  }),
};
const grid = {
  ...given,
  "dashboard.json": JSON.stringify({
    layout: "grid",
    params: { pier: "One" },
    datasets: {},
    panels: [
      { id: "pier", type: "filter", data: { values: ["One", "Two"] } },
      { id: "n", type: "metric", title: "Boats", data: { value: 12 } },
      { id: "c", type: "chart", title: "By day", data: { kind: "bar", x: ["a", "b"], series: [{ name: "One", values: [1, 2] }, { name: "Two", values: [2, 1] }] } },
    ],
  }),
};

export async function designTest(browser) {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "jsx",
      contents: `
        import { createRoot } from "react-dom/client";
        import { RelicView, decodeFiles } from "@open-relics/react";
        import { deckToPptx } from "@open-relics/react/pptx";
        import "@open-relics/react/styles.css";
        const root = createRoot(document.querySelector("main"));
        const host = (all) => decodeFiles(all);
        window.draw = (all, theme) => {
          const { files, assetUrl } = host(all ?? {});
          root.render(all && <RelicView files={files} host={{ assetUrl, theme }} />);
        };
        window.make = async (all) => {
          const { files, assetUrl } = host(all);
          const { bytes, lost } = await deckToPptx(files, { assetUrl });
          return { lost, data: btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")) };
        };
      `,
    },
    bundle: true,
    write: false,
    outdir: "out",
    jsx: "automatic",
  });
  const tab = await browser.newPage({ offline: true });
  const unexpected = [];
  tab.on("pageerror", (e) => unexpected.push(e.message));
  tab.on("request", (r) => /^(data|blob):/.test(r.url()) || unexpected.push(r.url()));
  tab.setDefaultTimeout(4000);
  // The app writes in a font that a package happens to bring too.
  await tab.setContent(`<p><span id="app" style="font: 100px 'Harbor Sans', monospace">iii</span></p><main></main>`);
  for (const { path, text: content } of bundle.outputFiles) {
    if (path.endsWith(".css")) await tab.addStyleTag({ content });
    else await tab.addScriptTag({ content });
  }
  const bytes = (files) =>
    Object.fromEntries(Object.entries(files).map(([path, value]) => [path, Buffer.from(value).toString("base64")]));
  const draw = (files, theme) => tab.evaluate(([files, theme]) => window.draw(files, theme), [files && bytes(files), theme]);
  const style = (at, name) => tab.locator(at).first().evaluate((el, name) => getComputedStyle(el)[name], name);
  /** How wide it is before the slide is scaled, once its font is there. */
  const wide = (at) =>
    tab
      .locator(at)
      .first()
      .evaluate(async (el) => {
        el.getBoundingClientRect();
        await document.fonts.ready;
        return el.offsetWidth;
      });
  const fonts = () => tab.evaluate(() => document.fonts.size);
  const app = await wide("#app");

  // relic.json alone has a deck drawn with its system: colors, type and fonts, under what deck.css says.
  await draw(deck);
  assert.equal(await style("section#a", "backgroundColor"), "rgb(232, 239, 233)");
  assert.equal(await style("section#a", "color"), "rgb(15, 42, 46)");
  assert.equal(await style("section#a", "paddingLeft"), "6px");
  assert.equal(await style("#a .type-title", "fontWeight"), "700");
  assert.equal(await wide("#a .type-title"), 600);
  // The fonts that deck.json names, and a stylesheet of the package that deck.css imports.
  assert.equal(await wide("#a p > span"), 150);
  assert.equal(await style(".more", "color"), "rgb(0, 0, 255)");
  // The document has the fonts under names of their own, so the app's words stay as they were.
  assert.equal(await fonts(), 2);
  assert.equal(await wide("#app"), app);
  await tab.getByRole("button", { name: "Next step" }).click();
  assert.equal(await style("section#b", "backgroundColor"), "rgb(12, 26, 28)");
  assert.equal(await style("section#b", "color"), "rgb(230, 240, 236)");

  // A system that relic.json doesn't name stays out.
  await draw({ ...deck, "relic.json": '{"spec":"1.0"}' });
  await tab.waitForFunction(() => document.fonts.size === 1);
  assert.equal(await style("section#b", "backgroundColor"), "rgba(0, 0, 0, 0)");

  // A page drawn with no frame has its theme from <html>, and the fonts of the stylesheet it links.
  await draw(page);
  assert.equal(await style(".or-page h1", "color"), "rgb(230, 240, 236)");
  assert.equal(await wide(".or-page h1 span"), 3 * 2 * 34);

  // The others have no CSS of their own, so the reader takes the values of the group "relic", and nothing else of the file.
  const ground = () => style(".or-designed", "backgroundColor");
  const [light, dark, yellow] = ["rgb(232, 239, 233)", "rgb(12, 26, 28)", "rgb(255, 240, 163)"];
  await draw(doc);
  assert.equal(await ground(), light);
  assert.equal(await style("article", "color"), "rgb(15, 42, 46)");
  assert.deepEqual([await style("article h1", "fontSize"), await style("article h1", "lineHeight")], ["50px", "75px"]);
  assert.equal(await wide("article h1 u"), 3 * (2 * 50 + 1));
  assert.deepEqual([await style("article h2", "fontSize"), await style("article h3", "fontSize")], ["30px", "20px"]);
  assert.match(await style("article h2", "fontFamily"), /^monospace$/);
  assert.equal(await style("article p", "fontSize"), "10px");
  assert.match(await style("article code", "fontFamily"), /Harbor Sans/);
  assert.equal(await style(".or-callout", "backgroundColor"), "rgb(255, 255, 255)");
  assert.equal(await style(".or-callout", "borderTopLeftRadius"), "5px");
  assert.equal(await wide("#app"), app);
  // The app goes dark, and the doc with it, in the system's own. What the doc colors itself stays, in words that read.
  await tab.evaluate(() => document.documentElement.style.setProperty("--or-text", "#eeeeee"));
  await tab.waitForFunction((dark) => getComputedStyle(document.querySelector(".or-designed")).backgroundColor === dark, dark);
  assert.equal(await style("article", "color"), "rgb(230, 240, 236)");
  assert.deepEqual([await style("article td", "backgroundColor"), await style("article td", "color")], [yellow, "rgb(31, 48, 46)"]);
  assert.deepEqual([await style(".or-chip", "backgroundColor"), await style(".or-chip", "color")], [yellow, "rgb(31, 48, 46)"]);
  assert.equal(await style(".or-chip >> nth=1", "color"), "rgb(230, 240, 236)");
  await tab.evaluate(() => document.documentElement.style.removeProperty("--or-text"));
  await draw(doc, "dark");
  assert.equal(await ground(), dark);
  // It names a theme itself, or one that the system hasn't.
  const inTheme = (files, theme) => ({ ...files, "relic.json": files["relic.json"].replace('"files"', `"theme":"${theme}","files"`) });
  await draw(inTheme(doc, "dark"), "light");
  assert.equal(await ground(), dark);
  await draw(inTheme(doc, "sepia"), "light");
  assert.equal(await ground(), light);

  await draw(sheet, "dark");
  assert.equal(await ground(), dark);
  assert.equal(await style(".or-sheet td", "backgroundColor"), "rgb(21, 42, 45)");
  assert.equal(await style(".or-sheet td[data-look]", "color"), "rgb(31, 48, 46)");
  assert.equal(await style(".or-sheet thead th", "color"), "rgb(157, 181, 175)");
  assert.match(await style(".or-sheet td", "fontFamily"), /Harbor Sans/);
  assert.equal(await style(".or-sheet-chart rect[fill*='series-1']", "fill"), "rgb(170, 0, 170)");
  const picked = await style('.or-tools [aria-pressed="true"]', "backgroundColor");
  assert.deepEqual([picked, await style('.or-tools [aria-pressed="true"]', "color")], ["rgb(255, 184, 28)", dark]);

  // A board's colors were picked on one ground, so it stays on it in a dark app.
  await draw(board, "dark");
  assert.equal(await ground(), light);
  assert.equal(await style(".or-viewport", "backgroundColor"), light);
  assert.equal(await style('[data-element="shape"] svg', "fill"), "rgb(255, 255, 255)");
  assert.equal(await style('[data-element="shape"] >> nth=1 >> svg', "fill"), yellow);
  assert.equal(await style('[data-element="text"]', "color"), "rgb(15, 42, 46)");
  await draw(inTheme(board, "dark"), "light");
  assert.equal(await style('[data-element="shape"] svg', "fill"), "rgb(21, 42, 45)");
  assert.equal(await style('[data-element="shape"]', "color"), "rgb(230, 240, 236)");
  assert.equal(await style('[data-element="shape"] >> nth=1', "color"), "rgb(36, 51, 54)");

  await draw(grid, "light");
  assert.equal(await ground(), light);
  assert.equal(await style(".or-panel", "backgroundColor"), "rgb(255, 255, 255)");
  assert.equal(await style(".or-panel", "borderTopLeftRadius"), "5px");
  assert.match(await style(".or-panel h3", "fontFamily"), /^monospace$/);
  assert.equal(await style(".or-panel rect[fill*='series-1']", "fill"), "rgb(170, 0, 170)");
  assert.equal(await style('.or-filter [aria-pressed="true"]', "backgroundColor"), "rgb(255, 184, 28)");
  assert.equal(await style('.or-filter [aria-pressed="true"]', "color"), "rgb(15, 42, 46)");

  // A system with no such group changes nothing here.
  await draw({ ...doc, "ds/harbor/tokens.css": system["ds/harbor/tokens.css"] }, "light");
  assert.equal(await ground(), "rgba(0, 0, 0, 0)");
  assert.equal(await style("article h1", "fontFamily"), await style("main", "fontFamily"));
  assert.equal(await style("body", "backgroundColor"), "rgba(0, 0, 0, 0)");
  await draw();
  await tab.waitForFunction(() => document.fonts.size === 0);

  // The same deck as a PowerPoint file, which names its fonts.
  const { data, lost } = await tab.evaluate((files) => window.make(files), bytes(deck));
  const parts = openOffice(Buffer.from(data, "base64"));
  const [first, second] = [1, 2].map((n) => parts.get(`ppt/slides/slide${n}.xml`) + parts.get("ppt/theme/theme1.xml"));
  assert.match(first, /E8EFE9.*0F2A2E|0F2A2E.*E8EFE9/s);
  assert.match(first, /typeface="Harbor Sans"/);
  assert.match(second, /0C1A1C/);
  assert.deepEqual(
    lost.map(({ kind, name }) => kind + " " + name),
    ["font Harbor Sans", "font Own"],
  );
  assert.equal(await fonts(), 0);
  assert.deepEqual(unexpected, []);
  await tab.close();
  console.log("Relics of each type that follow a design system passed");
}

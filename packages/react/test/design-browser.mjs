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
        window.draw = (all) => {
          const { files, assetUrl } = host(all ?? {});
          root.render(all && <RelicView files={files} host={{ assetUrl }} />);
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
  const draw = (files) => tab.evaluate((files) => window.draw(files), files && bytes(files));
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
  console.log("A deck and a page that follow a design system passed");
}

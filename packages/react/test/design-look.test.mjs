import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RelicView } from "@open-relics/react";
import { contrast, isLight, lightness } from "../dist/colors.js";
import { designLook, themesOf } from "../dist/design-look.js";

const pair = "--relic-ground: #fdf6e3; --relic-text: #073642;";
const paintOf = (css, theme) => designLook(css, theme)?.paint;

test("what a design system gives a doc is read from its tokens.css, by theme", () => {
  const css = `/* Harbor */
    :root { --color-buoy: #ffb81c; --relic-action: var(--color-buoy); --font-board: ui-monospace, "SF Mono", monospace; --relic-code: var(--font-board); --radius-panel: 18px; --relic-radius: var(--radius-panel) }
    :root, [data-theme="light"] { --color-deck: #e8efe9; --color-ink: #0f2a2e; --relic-ground: var(--color-deck); --relic-text: var(--color-ink) }
    [data-theme="dark"] { --color-deck: #0c1a1c; --color-ink: #e6f0ec; --type-title\\.font-size: 40px }
    :root { --type-title\\.font-size: 34px }
    [data-theme="dark"] { --type-title\\.font-size: 40px }
    .relic-title { font-family: "Avenir Next", system-ui; font-size: var(--type-title\\.font-size); font-weight: 700; letter-spacing: -0.3px; line-height: 1.2 }`;
  assert.deepEqual(themesOf(css), ["light", "dark"]);
  const light = designLook(css);
  assert.deepEqual(designLook(css, "light"), light);
  assert.deepEqual(
    [light.paint.dark, light.paint.ground, light.paint.text, light.paint.action, light.radius],
    [false, "#e8efe9", "#0f2a2e", "#ffb81c", "18px"],
  );
  assert.equal(light.code, 'ui-monospace,"SF Mono",monospace');
  assert.deepEqual(light.type.title, {
    "font-family": '"Avenir Next",system-ui',
    "font-size": "34px",
    "font-weight": "700",
    "letter-spacing": "-0.3px",
    "line-height": "1.2",
  });
  const dark = designLook(css, "dark");
  // What's the same in every theme is said once.
  assert.deepEqual([dark.paint.dark, dark.paint.ground, dark.paint.action], [true, "#0c1a1c", "#ffb81c"]);
  assert.equal(dark.type.title["font-size"], "40px");
});

test("what a system doesn't say comes from what it does", () => {
  const paint = paintOf(`:root { ${pair} }`);
  assert.deepEqual([paint.card, paint.accent, paint.action, paint["on-action"]], ["#fdf6e3", "#073642", "#073642", "#fdf6e3"]);
  assert.deepEqual([paint.muted, paint.line].map((color) => /^color-mix\(in srgb, #073642 \d+%, #fdf6e3\)$/.test(color)), [true, true]);
  assert.deepEqual(paint.series, []);
  // Nothing shows through a card.
  const card = (color) => paintOf(`:root { --relic-ground: #102030; --relic-text: #fff; --relic-card: ${color} }`).card.replace("color-mix(in srgb, ", "");
  for (const color of ["rgb(255 255 255 / 0.2)", "rgb(255 255 255/20%)", "rgba(255, 255, 255, .2)", "rgba(255,255,255,20%)"])
    assert.match(card(color), /^rgba?\(255[ ,]+255[ ,]+255\) 20%, #102030\)$/, color);
  assert.deepEqual(["#ffffff33", "#fff3"].map(card), ["#ffffff 20%, #102030)", "#fff 20%, #102030)"]);
  for (const color of ["#ffffff", "#fff", "rgb(1,2,3)", "hsl(120 10% 20%)", "white"]) assert.equal(card(color), color);
  // A main button's words are whichever of the two reads on it.
  assert.equal(paintOf(`:root { ${pair} --relic-action: #ffd400 }`)["on-action"], "#073642");
  assert.equal(paintOf(`:root { ${pair} --relic-action: #202060 }`)["on-action"], "#fdf6e3");
  assert.equal(paintOf(":root { --relic-ground: #111; --relic-text: #eee; --relic-action: #ffd400 }")["on-action"], "#111");
  // Neither light nor dark, and white doesn't read there.
  assert.equal(paintOf(":root { --relic-ground: #fff; --relic-text: #111; --relic-action: #d97706 }")["on-action"], "#111");
  assert.equal(paintOf(":root { --relic-ground: #fff; --relic-text: #111; --relic-action: oklch(0.55 0.2 260) }")["on-action"], "#fff");
  // White that's mostly seen through is as dark as the ground.
  const onAction = (action) => paintOf(`:root { --relic-ground: #0e1f33; --relic-text: #fff; --relic-action: ${action} }`)["on-action"];
  assert.deepEqual(["rgb(255 255 255 / 0.15)", "#ffffff26", "rgb(255 255 255 / 0.9)", "#fff"].map(onAction), ["#fff", "#fff", "#0e1f33", "#0e1f33"]);
  // The system's own are on the accent too, where that's what a button is in.
  const { action, "on-action": words } = paintOf(`:root { ${pair} --relic-accent: #268bd2; --relic-on-action: #002b36 }`);
  assert.deepEqual([action, words], ["#268bd2", "#002b36"]);
  // A chart's colors are those in a row from the first: one that's missing would move the rest.
  const some = `:root { ${pair} --relic-series-1: #101010; --relic-series-2: #202020; --relic-series-4: #404040 }`;
  assert.deepEqual(paintOf(some).series, ["#101010", "#202020"]);
});

test("colors come together: with no ground, or no text, none is taken", () => {
  assert.equal(designLook(""), undefined);
  assert.equal(designLook(":root { --color-ground: #fff; --color-text: #000 }"), undefined);
  assert.equal(designLook(":root { --relic-ground: #fff; --relic-card: #eee }"), undefined);
  const only = designLook(":root { --relic-text: #123456; --relic-accent: #abcdef; --relic-radius: 4px }");
  assert.deepEqual([only.paint, only.radius], [undefined, "4px"]);
});

test("a value is taken only where it's what it should be", () => {
  const ground = (value) => paintOf(`:root { --relic-text: #000; --relic-ground: ${value} }`)?.ground;
  for (const color of ["#fff", "#ffff", "#a1b2c3", "#A1B2C3D4", "rgb(1 2 3)", "rgba(1,2,3,0.5)", "hsl(120 10% 20%)", "color(display-p3 0.1 0.2 0.3 / 0.5)", "oklch(0.5 0.1 200)", "lab(50 -20 30)", "hwb(120 10% 20%)", "white"])
    assert.equal(ground(color)?.replace(/ /g, ""), color.replace(/ /g, ""), color);
  for (const other of [
    "url(https://example.org/a)",
    "#12345",
    "16px",
    "red url(x)",
    "rgb(1 2 3) url(https://example.org/a)",
    "rgb(var(--x))",
    "image-set('https://example.org/a' 1x)",
    "expression(alert(1))",
    "inherit",
    "currentColor",
    "var(--none)",
    "var(--relic-ground)",
    '"#fff"',
    "rgb(1 2 3)</style><script>",
  ])
    assert.equal(ground(other), undefined, other);

  const style = (said) => designLook(`.relic-body { ${said} }`)?.type.body;
  // A rem is the page's, and an app may make its own another size.
  assert.deepEqual(style("font-size: 1.125rem; line-height: 1.6; font-weight: 450; letter-spacing: 0"), {
    "font-size": "18px",
    "font-weight": "450",
    "letter-spacing": "0px",
    "line-height": "1.6",
  });
  for (const said of [
    "font-size: 100vw",
    "font-size: 9000px",
    "font-size: 0",
    "font-weight: bolder",
    "line-height: 40",
    "letter-spacing: 300px",
    "font-family: url(x)",
    'font-family: "a;b"',
    "position: fixed",
    "background: url(https://example.org/a)",
  ])
    assert.equal(style(said), undefined, said);
  assert.equal(designLook(":root { --relic-radius: 4000px; --relic-code: 12px }"), undefined);
});

test("names that go round in a circle, or that grow, come to nothing", () => {
  assert.equal(paintOf(`:root { --relic-text: #000; --relic-ground: var(--a); --a: var(--b); --b: var(--a) }`), undefined);
  const grows = Array.from({ length: 40 }, (_, i) => `--g${i + 1}: var(--g${i}) var(--g${i})`).join(";");
  const started = Date.now();
  assert.equal(paintOf(`:root { --relic-text: #000; --g0: #fff; ${grows}; --relic-ground: var(--g40) }`), undefined);
  assert.ok(Date.now() - started < 1000);
  assert.equal(paintOf(`:root { --relic-text: #000; --relic-ground: var(--none, #fafafa) }`).ground, "#fafafa");
});

test("a file of any kind is read in a moment, and one that's in a layer is read", () => {
  assert.equal(paintOf(`@layer base, theme; @layer theme { :root { ${pair} } }`).ground, "#fdf6e3");
  assert.equal(paintOf(`@media print { :root { ${pair} } }`), undefined);
  const long = Array.from({ length: 5000 }, (_, i) => `--l${i}: var(--l${i + 1});`).join("");
  const started = Date.now();
  for (const css of [
    `:root { --relic-text: #000; --relic-ground: var(--l0); ${long} --l5000: #fff }`,
    `:root { ${pair} }${" ".repeat(1e6)}`,
    "a{b{".repeat(2e5),
    `:root { ${pair} }${"a;".repeat(4e5)}`,
    `:root{--x:${"var(--x,".repeat(1e5)}`,
  ])
    paintOf(css);
  assert.ok(Date.now() - started < 8000, `${Date.now() - started} ms`);
});

test("a color is a light one or a dark one however it's written", () => {
  const all = {
    light: ["#fff", "#e8efe9", "white", "rgb(232, 239, 233)", "rgba(255 255 255 / 0.9)", "color(srgb 0.9 0.94 0.9)", "hsl(120 20% 90%)", "hwb(120 80% 5%)", "lab(92 -2 1)", "oklch(0.94 0.02 160)", "oklab(94% 0 0)"],
    dark: ["#000", "#0c1a1c", "#111f", "black", "rgb(12, 26, 28)", "color(display-p3 0.05 0.1 0.1)", "hsl(190 40% 8%)", "hwb(190 5% 88%)", "lab(8 -5 -3)", "oklch(0.2 0.02 200)", "oklab(20% 0 0)"],
  };
  for (const [kind, colors] of Object.entries(all)) for (const color of colors) assert.equal(isLight(color), kind === "light", color);
  // #c97735 in each way, as Chrome paints them.
  const same = ["rgb(201 119 53)", "rgba(201, 119, 53, 1)", "rgb(78.8% 46.7% 20.8%)", "hsl(26.8 57.8% 49.8%)", "hwb(26.8 20.8% 21.2%)", "lab(58.4 29.1 49)", "lch(58.4% 57.1 59.3)", "oklab(0.647 0.072 0.108)", "oklch(64.7% 0.13 56.2)", "color(srgb 0.788 0.467 0.208)", "color(srgb-linear 0.584 0.184 0.036)", "color(xyz-d65 0.313 0.259 0.066)"];
  for (const color of same) assert.ok(contrast(color, "#c97735") < 1.02, `${color}: ${lightness(color)}`);
  assert.equal(lightness("oklch(0.5 none none)"), lightness("oklch(0.5 0 0)"));
});

test("a page made on a server has it too, and nothing else of the file", () => {
  const css = `:root { --relic-ground: #e8efe9; --relic-text: #0f2a2e; --relic-card: </style><script>alert(1)</script>; --x: "</div>" }
    [data-theme="dark"] { --relic-ground: #0c1a1c; --relic-text: #e6f0ec } .relic-body { font-family: "Harbor \\"Sans", serif; font-size: 17px }`;
  const files = { "doc.md": "Words", "relic.json": '{"spec":"1.0","design":{"files":"ds/harbor"}}', "ds/harbor/tokens.css": css };
  const draw = (files, theme) => renderToStaticMarkup(h(RelicView, { files, host: { theme } }));
  const light = draw(files);
  assert.match(light, /class="or-designed" data-paint="light" data-has="body" style="[^"]*--or-workspace:#e8efe9;--or-text:#0f2a2e;/);
  assert.match(light, /--or-body-font-size:17px/);
  assert.doesNotMatch(light, /script|alert|Harbor|<style/);
  assert.match(draw(files, "dark"), /data-paint="dark"[^>]*--or-workspace:#0c1a1c;/);
  assert.doesNotMatch(draw({ ...files, "relic.json": "{}" }), /or-designed/);
});

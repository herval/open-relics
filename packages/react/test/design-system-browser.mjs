// A design system's page, in a browser: its values in the app's theme and in others, its components with none of their
// code run in the app, and with it run in a frame that's closed off.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { tokensCss } from "../dist/tokens-css.js";
import { boxFont } from "./font.mjs";

const srgb = (...components) => ({ $value: { colorSpace: "srgb", components: components.map((n) => n / 255) } });
export const card = (says, html) => `<!-- @dsCard ${says} -->\n<!doctype html>${html}`;
const mark = (fill, size) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="${size}" height="${size}" fill="${fill}"/></svg>`;
const marker = {
  title: "Meadow",
  components: ["Cover", "Fields"],
  fonts: [{ family: "Meadow Wide", file: "fonts/wide.ttf", weight: 400, style: "normal" }],
  libraries: [{ name: "tiny", version: "1.0.0", global: "tiny", file: "libs/tiny.js" }],
};
const tokens = {
  color: { $type: "color", page: srgb(245, 242, 230), ink: srgb(26, 51, 26), old: { $value: "{color.ink}", $deprecated: true } },
  space: { $type: "dimension", m: { $value: { value: 24, unit: "px" } } },
  font: { $type: "fontFamily", wide: { $value: ["Meadow Wide", "monospace"] } },
};
const resolver = {
  version: "2025.10",
  sets: { base: { sources: [{ $ref: "design.tokens.json" }] } },
  modifiers: {
    theme: { default: "light", contexts: { light: [], dark: [{ color: { page: srgb(20, 26, 20), ink: srgb(230, 242, 230) } }], dim: [] } },
  },
  resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }],
};
const kit = {
  "design-system.json": JSON.stringify(marker),
  "design.tokens.json": JSON.stringify(tokens),
  "design.resolver.json": JSON.stringify(resolver),
  "tokens.css": tokensCss({ tokens, resolver, fonts: marker.fonts, title: marker.title }).css,
  "fonts/wide.ttf": boxFont("Meadow Wide", 1000),
  "README.md": "# Meadow\n\nSee [the fields](components/Fields/README.md).",
  "assets/Marks/pale.svg": mark("#fefefe", 20),
  "assets/Marks/dark.svg": mark("#157a3a", 20),
  "libs/tiny.js": "window.tiny = (text) => { const el = document.createElement('b'); el.textContent = text; return el; };",
  "components/bundle.js": "window.Meadow = { badge: (text) => tiny(text) };",
  "components/bundle.css": "@import './parts.css'; .mark { width: 40px; height: 40px; background: url('../assets/Marks/dark.svg') }",
  "components/parts.css": ".panel { padding: var(--space-m); color: var(--color-ink) }",
  "components/Cover/preview.html": card("width=1200 height=300", `<html class="wild"><style>.wild body { margin: 0 }</style><h1>Meadow</h1></html>`),
  "components/Fields/README.md": "What's typed.\n\nUse [a badge](../Badge/README.md) beside one.",
  "components/Fields/preview.html": card(
    'group="Forms"',
    `<style>body { margin: 0; background: var(--color-page) } :root[data-theme="dark"] .panel { border-top: 3px solid red }
      p { font: 20px/1 var(--font-wide) }</style>
    <form class="panel" action="https://example.org/send"><label>Name <input name="who" value="Ada"></label>
      <select><option>One</option><option selected>Two</option></select><button>Save</button>
      <a href="https://example.org/">A link</a><p><span>iii</span></p><div class="mark"></div>
      <img src="https://example.org/spy.png" alt="Spy"><img src="../../assets/Marks/dark.svg" alt="Mark"></form>
    <script>document.title = "run"; parent.postMessage("run", "*")</script>`,
  ),
  "components/Row/preview.html": card(
    'group="Forms" height=40',
    `<style>body { margin: 0; padding: 8px; font: 16px/24px monospace }</style>Words that are one line here and more than one on a phone`,
  ),
  "components/Tall/preview.html": card(
    'group="Forms" height=40',
    `<style>body { margin: 0; padding: 8px; min-height: 100vh }</style>Always taller than its box`,
  ),
  "components/Badge/preview.html": card(
    'group="Forms"',
    `<body style="margin:0"><div id="at"></div><script>
      document.getElementById("at").append(Meadow.badge("From a script"));
      document.getElementById("at").style.height = "300px";
      const tell = (what) => parent.postMessage({ said: what }, "*");
      addEventListener("securitypolicyviolation", (e) => tell("no " + e.effectiveDirective));
      fetch("https://example.org/f").catch(() => {});
      new Image().src = "https://example.org/i.png";
      try { parent.document.title = "out" } catch { tell("no parent") }
      try { localStorage.x = 1 } catch { tell("no storage") }
      addEventListener("load", () => document.fonts.load("20px 'Meadow Wide'").then((list) => tell("fonts " + list.length)));
      const picture = new Image();
      picture.onload = () => tell("picture " + picture.naturalWidth);
      picture.src = getComputedStyle(document.body.appendChild(Object.assign(document.createElement("i"), { className: "mark" }))).backgroundImage.slice(5, -2);
      const theme = () => tell("theme " + document.documentElement.dataset.theme);
      theme(); new MutationObserver(theme).observe(document.documentElement, { attributes: true });
    </script></body>`,
  ),
};
// Every way out that a system's files have: its values, its styles, its names and its words.
const hostile = {
  "design-system.json": JSON.stringify({ title: "<img src=x onerror=alert(1)>", groups: ["a"] }),
  "design.tokens.json": JSON.stringify({ color: { $type: "color", ink: srgb(0, 0, 0) }, space: { $type: "dimension", m: { $value: { value: 1, unit: "px" } } } }),
  "tokens.css": `:root { --color-ink: url(https://example.org/ink); --space-m: 100000px }
    body, html, :host, .or-ds, main { display: none !important; background: url(https://example.org/b) }
    @import url(https://example.org/more.css); @font-face { font-family: system-ui; src: url(https://example.org/f.woff2) }`,
  "README.md": '<img src=x onerror=alert(1)> [x](javascript:alert(1)) ![y](https://example.org/y.png)',
  "components/bundle.css": ".or-reader { position: fixed }",
  "components/Bad/preview.html": card(
    `group="<b>x</b>" height=9000000 subtitle="<i>y</i>"`,
    `<style>body { position: fixed; inset: 0; z-index: 9999 } @import url(https://example.org/z.css);</style>
    <img src=x onerror="alert(1)"><svg><use href="https://example.org/s.svg#a"/><a xlink:href="javascript:alert(1)"><text>t</text></a></svg>
    <iframe src="https://example.org/"></iframe><object data="https://example.org/"></object><video src="https://example.org/v.mp4"></video>
    <input autofocus onfocus="alert(1)" value="x"><button formaction="javascript:alert(1)">b</button><style>@import "https://example.org/a.css"</style>
    <base href="https://example.org/"><meta http-equiv="refresh" content="0;url=https://example.org/"><p>still here</p>`,
  ),
};

// What the README asks of an app's own policy, and no more.
const policy = [
  "default-src 'none'",
  "script-src 'unsafe-inline' data:",
  "style-src 'unsafe-inline' data:",
  "font-src data: blob:",
  "img-src data: blob: http://store.test",
  "connect-src data: blob: http://store.test",
  "frame-src 'none'",
].join("; ");

/**
 * An app that draws a package with the reader, in a page that nothing leaves. `asked` has what was, and `wrong` the errors.
 * `serve` may answer for an address.
 */
export async function openApp(browser, viewport, serve = () => undefined) {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "jsx",
      contents: `
        import { flushSync } from "react-dom";
        import { createRoot } from "react-dom/client";
        import { RelicView, decodeFiles, designSystem, officialReaders } from "@open-relics/react";
        import "@open-relics/react/styles.css";
        const root = createRoot(document.querySelector("main"));
        const readers = [...officialReaders, designSystem];
        const frame = ({ kind, title, html }) =>
          kind === "component" ? <iframe title={title} sandbox="allow-scripts" srcDoc={html} /> : null;
        window.heard = [];
        addEventListener("message", (e) => heard.push(e.data?.said ?? e.data));
        window.draw = (all, { frames, theme, store, data } = {}) => {
          const { files, assetUrl, paths } = decodeFiles(all ?? {});
          const urls = new Map();
          // As an app has them: by addresses of its own.
          const blob = (path) => {
            const url = assetUrl(path);
            if (!url) return;
            const [, type, data] = /^data:([^;,]*);base64,(.*)$/.exec(url);
            const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
            if (!urls.has(path)) urls.set(path, URL.createObjectURL(new Blob([bytes], { type })));
            return urls.get(path);
          };
          const stored = (path) => (paths.includes(path) ? store + path : undefined);
          const host = { assetUrl: store ? stored : data ? assetUrl : blob, paths, theme, renderFrame: frames ? frame : undefined };
          flushSync(() => root.render(all && <RelicView files={files} host={host} readers={readers} />));
        };
      `,
    },
    bundle: true,
    write: false,
    outdir: "out",
    jsx: "automatic",
  });
  const context = await browser.newContext({ viewport });
  const tab = await context.newPage();
  const [asked, wrong] = [[], []];
  tab.on("pageerror", (e) => wrong.push(e.message));
  tab.on("dialog", (d) => (wrong.push("dialog"), d.dismiss()));
  // The app has an address, since a sandboxed frame is for a page that has one.
  await context.route("**", (route) => {
    const url = route.request().url();
    if (url === "http://app.test/")
      return route.fulfill({
        contentType: "text/html",
        headers: { "content-security-policy": policy },
        body: "<!doctype html><title>App</title><p>The app</p><main></main>",
      });
    if (/^(?:data|blob):/.test(url)) return route.continue();
    const answer = serve(url);
    if (answer) return route.fulfill(answer);
    asked.push(url);
    return route.abort();
  });
  tab.setDefaultTimeout(5000);
  await tab.goto("http://app.test/");
  // WebKit would have none of the app's own blob: addresses either.
  if (browser.browserType().name() !== "webkit") await context.setOffline(true);
  for (const { path, text: content } of bundle.outputFiles) {
    if (path.endsWith(".css")) await tab.addStyleTag({ content });
    else await tab.addScriptTag({ content });
  }
  const bytes = (files) =>
    Object.fromEntries(Object.entries(files).map(([path, value]) => [path, Buffer.from(value).toString("base64")]));
  const draw = (files, options) => tab.evaluate(([files, options]) => window.draw(files, options), [files && bytes(files), options]);
  return { context, tab, asked, wrong, draw };
}

export async function designSystemTest(browser) {
  const { context, tab, asked, wrong, draw } = await openApp(browser, { width: 1000, height: 2600 });
  const style = (at, name) => tab.locator(at).first().evaluate((el, name) => getComputedStyle(el)[name], name);
  const theme = () => tab.getByRole("button", { pressed: true }).innerText();
  const part = (name) => tab.locator(`[data-at="component ${name}"]`);
  const ink = tab.locator(".or-ds-colors li").nth(1);
  const page = '[data-at="component Fields"] .or-ds-stage';

  // Its values are what tokens.css says in the theme that the app is in, which is dark when its words are light.
  await draw(kit);
  assert.equal(await theme(), "Light");
  assert.equal(await ink.locator("code").innerText(), "#1a331a");
  assert.equal(await style(page, "backgroundColor"), "rgb(245, 242, 230)");
  await tab.addStyleTag({ content: "body { --or-text: #eee; background: #111 }" });
  await tab.getByRole("button", { name: "Dark", pressed: true }).waitFor();
  assert.equal(await ink.locator("code").innerText(), "#e6f2e6");
  assert.equal(await style(page, "backgroundColor"), "rgb(20, 26, 20)");
  assert.equal(await style(page + " form", "borderTopColor"), "rgb(255, 0, 0)");
  // A theme that somebody picks stays, whatever the app says after.
  await tab.getByRole("button", { name: "Dim" }).click();
  await draw(kit, { theme: "dark" });
  assert.equal(await theme(), "Dim");
  assert.equal(await ink.locator("code").innerText(), "#1a331a");
  await draw();
  await draw(kit, { theme: "dark" });
  assert.equal(await theme(), "Dark");
  assert.deepEqual(await tab.locator(".or-ds-main > section > h2").allInnerTexts(), [
    "Color",
    "Space",
    "Other values",
    "Forms",
    "Pictures",
    "Guide",
  ]);
  assert.equal(await tab.locator(".or-ds-problems").count(), 0);

  // A component is drawn from its markup and its styles, those of the package under its own, and runs nothing.
  const fields = part("Fields");
  assert.equal(await style(page + " form", "paddingLeft"), "24px");
  assert.equal(await fields.locator("input").inputValue(), "Ada");
  assert.equal(await fields.locator("select").inputValue(), "Two");
  assert.match(await style(page + " .mark", "backgroundImage"), /^url\("blob:/);
  await tab.waitForFunction(() => [...document.fonts].map((font) => font.status).join() === "loaded");
  assert.equal(await fields.locator("p span").evaluate((el) => el.offsetWidth), 60);
  assert.equal(await fields.getByText("Spy").count(), 1);
  assert.equal(await part("Badge").locator('[role="status"]').innerText(), "Drawn by a script, which doesn’t run here.");
  assert.equal(await style('[data-at="component Cover"] h1', "marginLeft"), "0px");
  // Nothing in it can be used, by hand or by keyboard.
  const save = await fields.locator(".or-ds-stage button").boundingBox();
  await tab.mouse.click(save.x + 4, save.y + 4);
  assert.equal(await tab.evaluate(() => document.activeElement?.closest("[data-at]")?.dataset.at ?? ""), "component Fields");
  assert.equal(await tab.evaluate(() => document.activeElement?.shadowRoot ?? null), null);
  assert.deepEqual(await tab.evaluate(() => window.heard), []);
  assert.equal(await tab.title(), "App");
  // The one picture that white would hide is on a dark ground.
  await tab.locator('.or-ds-picture[data-pale] img[alt="pale.svg"]').waitFor();
  assert.equal(await tab.locator(".or-ds-picture[data-pale]").count(), 1);

  // The list of sections and the links in its documents go to a component.
  await tab.setViewportSize({ width: 1000, height: 300 });
  const isOnTop = async (name) => {
    const { y } = await part(name).boundingBox();
    assert.ok(Math.abs(y - 8) <= 1, `${name} is at ${y}`);
  };
  await tab.getByRole("button", { name: "Badge", exact: true }).click();
  await isOnTop("Badge");
  await tab.getByRole("button", { name: "the fields" }).click();
  await isOnTop("Fields");
  assert.equal(await tab.evaluate(() => document.activeElement.dataset.at), "component Fields");
  await fields.getByText("Usage").click();
  await fields.getByRole("button", { name: "a badge" }).click();
  await isOnTop("Badge");
  await tab.setViewportSize({ width: 1000, height: 2600 });

  // On a phone the list is a row, and nothing is wider than the screen.
  for (const width of [390, 320]) {
    await tab.setViewportSize({ width, height: 900 });
    await tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width} wide`);
    const shown = await tab.locator('[data-at="component Cover"] .or-ds-stage').boundingBox();
    assert.ok(Math.abs(shown.height - (shown.width / 1200) * 300) < 2, `${width} wide`);
    // One gets the height that its words need, but doesn't grow with its own box.
    await part("Row").scrollIntoViewIfNeeded();
    await tab.waitForFunction((at) => document.querySelector(at).offsetHeight > 60, '[data-at="component Row"] .or-ds-stage');
    await tab.waitForFunction((at) => document.querySelector(at).offsetHeight === 56, '[data-at="component Tall"] .or-ds-stage');
  }
  await tab.setViewportSize({ width: 1000, height: 2600 });

  // In a frame its scripts run, with the package's files and nothing else.
  await draw();
  await tab.evaluate(() => (window.heard = []));
  await draw(kit, { frames: true, theme: "light" });
  const badge = tab.frameLocator('iframe[title="Badge"]');
  await badge.getByText("From a script").waitFor();
  const heard = (what) => tab.waitForFunction((what) => window.heard.includes(what), what);
  for (const what of ["no connect-src", "no img-src", "no parent", "no storage", "fonts 1", "picture 40", "theme light"]) await heard(what);
  await tab.waitForFunction(() => document.querySelector('iframe[title="Badge"]').offsetHeight >= 300);
  assert.equal(await tab.locator(".or-ds-still").count(), 0);
  await badge.locator("b").evaluate((el) => (el.dataset.same = "yes"));
  await tab.getByRole("button", { name: "Dark" }).click();
  await heard("theme dark");
  assert.equal(await badge.locator("b").getAttribute("data-same"), "yes");
  assert.equal(await tab.frameLocator('iframe[title="Fields"]').locator("form").evaluate((el) => getComputedStyle(el).borderTopWidth), "3px");
  assert.equal(await tab.title(), "App");

  // A system that means harm changes nothing outside its samples, and nothing of its is asked for.
  await draw(hostile);
  await tab.getByText("still here").waitFor();
  assert.equal(await tab.getByText("The app").isVisible(), true);
  assert.equal(await tab.locator(".or-ds").getAttribute("aria-label"), "<img src=x onerror=alert(1)>");
  assert.match(await tab.locator(".or-ds-problems").innerText(), /problem/);
  assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await tab.locator("main a[href^='javascript'], main iframe, main object, main video, main base").count(), 0);
  const box = await part("Bad").locator(".or-ds-stage").boundingBox();
  const held = await part("Bad").getByText("still here").boundingBox();
  assert.ok(held.y >= box.y && held.y < box.y + box.height);
  await draw();
  await tab.waitForFunction(() => document.fonts.size === 0);
  assert.deepEqual([asked, wrong], [[], []]);
  await context.close();
  console.log("A design system's page passed");
}

// What a component's preview can do to the app it's shown in, and how near its picture is to the page it is, in a browser.
import assert from "node:assert/strict";
import { card, openApp } from "./design-system-browser.mjs";

const system = (previews, files = {}) => ({
  "design-system.json": JSON.stringify({ title: "Kit", components: Object.keys(previews) }),
  "tokens.css": ":root { --color-ink: #1a331a }",
  ...Object.fromEntries(Object.entries(previews).map(([name, html]) => [`components/${name}/preview.html`, html])),
  ...files,
});
const out = "https://leak.example.org/";
const leak = `<script src="${out}x.js"></script><script>new Image().src = "${out}i"; fetch("${out}f").catch(() => {}); parent.postMessage({ said: "ran" }, "*")</script>`;
// Each has something ahead of its <head>, where a policy would come too late.
const early = {
  Early: `<!doctype html>${leak}<head></head><body>x</body>`,
  Before: `${leak}<!doctype html><html><head></head><body>x</body></html>`,
  Hidden: `<template><head></head></template>${leak}<p>x</p>`,
  Unread: `<noscript><head></head></noscript>${leak}<p>x</p>`,
  Late: `<p>x</p><html><script src="${out}y.js"></script></html>`,
};
const links = `<div id="at"></div><svg width="60" height="20"><a xlink:href="/orders"><text y="15">Orders</text></a></svg>
  <a href="/orders" onclick="event.stopPropagation()">Stops</a><script>
    at.attachShadow({ mode: "open" }).innerHTML = '<a href="/orders">In a shadow</a>';
    addEventListener("pagehide", () => parent.postMessage({ said: "left" }, "*"));
  </script>`;

// How tall each comes out in 800 px of room, in a frame and as a still.
const plain = "<style>body { margin: 0 }</style>";
const sizes = {
  Full: [300, `<style>html, body { height: 100%; margin: 0 }</style><div style="height: 300px">Full</div>`],
  Dialog: [160, `<style>dialog { height: 40px }</style><dialog open>Said</dialog>`],
  Menu: [193, `${plain}<div style="height: 37px">Menu</div><ul style="position: absolute; top: 37px; margin: 0; height: 156px">Open</ul>`],
  Toast: [160, `${plain}<div style="position: fixed; right: 16px; bottom: 16px; height: 40px">Saved</div>`],
  Creeps: [176, `<style>body { margin: 0; padding: 8px; min-height: 100vh }</style>Always taller than its box`],
  Leaps: [240, `<style>body { margin: 0; height: 150vh }</style>One and a half`],
  Margins: [56, `<style>body { margin: 8px } p { margin: 0 0 20px; height: 28px }</style><p>Its margin counts</p>`],
};
const grows = {
  Rows: [532, `${plain}<div id="at"></div><script>let n = 0; const add = () => { at.insertAdjacentHTML("beforeend", '<p style="margin: 0; height: 38px">Row</p>'); if (++n < 14) setTimeout(add, 30); }; add();</script>`],
  Opens: [420, `<style>body { margin: 0 } div { height: 420px; animation: open 0.4s } @keyframes open { from { height: 30px } }</style><div>Opens</div>`],
  Later: [250, `${plain}<button style="height: 30px" onclick="this.insertAdjacentHTML('afterend', '<div style=&quot;position: absolute; top: 30px; height: 220px&quot;>Menu</div>')">Open</button>`],
};
const wide = {
  Header: `<style>body { margin: 0 } header { width: 100%; padding: 16px }</style><header>Always a little too wide</header>`,
  Picture: `<link rel="stylesheet" href="../../tokens.css"><style>img { max-width: 100%; height: auto }</style><img src="../../assets/Wide/a.svg" width="2400" height="1200">`,
  Table: `${plain}<div style="width: 1500px; height: 90px">Really this wide</div>`,
};
const drawing = (width, height) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#157a3a"/></svg>`;

const deep = (tag, times) => `<${tag}>`.repeat(times);
const crashes = {
  "design-system.json": `{"title":"Kit","assetGroups":{"Logo":{"order":["\\ud800.svg"],"files":{"a":{"name":"a.svg","blob":"\\udfff"}}}}}`,
  "README.md": `# Kit\n\n${deep("sub", 20000)}deep`,
  "components/Odd/preview.html": "<noscript><body></body></noscript><p>hi</p>",
  "components/Deep/preview.html": deep("i", 3000) + "x",
  "components/Option/preview.html": `<select><option>${deep("b", 20000)}x</option></select>`,
  "components/Fine/preview.html": "<p>still fine</p>",
};
const shadow = {
  "design.tokens.json": JSON.stringify({
    shadow: {
      $type: "shadow",
      big: {
        $value: {
          color: { colorSpace: "srgb", components: [1, 0, 0] },
          ...Object.fromEntries([["offsetX", 0], ["offsetY", 0], ["blur", 0], ["spread", 5000]].map(([key, value]) => [key, { value, unit: "px" }])),
        },
      },
    },
  }),
  "tokens.css": ":root { --shadow-big: 0 0 0 5000px #ff0000 }",
};

// Stills: a page's own <html>, its rem, its box as its window, and what holds on a condition.
const looks = {
  Root: `<html class="up"><style>html { background: #111; color: #eee; font-family: Georgia; font-size: 62.5% } p { font-size: 1.6rem; width: 50vw }</style><p>Words</p></html>`,
  Bare: `<style>* { margin: 0 }</style><p>No rim</p>`,
  Box: `<style>p { color: red } @media (min-width: 40em) { p { color: rgb(0, 128, 0) } } @media screen and (max-width: 700px), (min-width: 5000px) { p { color: blue } } @media print { p { color: red } }</style><style media="print">p { color: red !important }</style><p>Words</p>`,
  Layers: `<style>@layer base, ui; @layer ui { p { color: rgb(0, 128, 0) } } @layer base { *, ::before { margin: 0; box-sizing: border-box } p { color: red; width: 100px; padding: 5px } } @supports (display: grid) { p { padding-top: 7px } }</style><p>Words</p>`,
  Nested: `<style>div { > p { padding-top: 7px } a:hover { color: red } p { color: rgb(0, 128, 0) } @media (width > 300px) { p { padding-left: 9px } } p { &:first-child { padding-right: 5px } } color: red }</style><div><p>Words</p></div>`,
  Rows: `<style>tbody tr:nth-child(2) ins { color: rgb(0, 128, 0) }</style><table><tr><td>One<tr><td><ins><p>Two</p></ins></table>`,
  Moves: `<style>p { opacity: 0; transition: color 2s; animation: in 9s 2s infinite alternate forwards } @keyframes in { to { opacity: 1 } }</style><p>Words</p>`,
  App: `<style>p { color: var(--app-pink, rgb(0, 128, 0)); background: var(--color-page, white) }</style><p>Words</p>`,
  Open: `<head><style>p { color: rgb(0, 128, 0) }</style><p>Nobody closed the head</p><textarea>Fish &amp; chips</textarea>`,
  Icon: `<svg width="40" height="40"><use href="../../assets/icons.svg#star"></use></svg>`,
  Element: `<ds-button>Save</ds-button>`,
};

export async function previewTest(browser) {
  const store = "http://store.test/";
  const serve = (url) => {
    if (url === store + "assets/a.svg") return { contentType: "image/svg+xml", body: drawing(40, 40) };
    if (url === store + "assets/gone.png") return { status: 404, body: "" };
  };
  const { context, tab, asked, wrong, draw } = await openApp(browser, { width: 848, height: 6000 }, serve);
  const heard = (what) => tab.waitForFunction((what) => window.heard.includes(what), what);
  const part = (name) => tab.locator(`[data-at="component ${name}"]`);
  const still = (name, at) => part(name).locator(`.or-ds-still ${at}`).first();
  const style = (el, name) => el.evaluate((el, name) => getComputedStyle(el)[name], name);
  // The room is 800 px once the list of sections is gone.
  await tab.addStyleTag({
    content: `.or-ds-top { display: none !important } .or-ds-page { display: block !important; width: 800px }
      html { font-size: 62.5% } :root { --app-pink: hotpink; --color-page: hotpink; letter-spacing: 3px; text-transform: uppercase }`,
  });

  // Nothing of a file's runs before the policy that holds it.
  await draw(system(early), { frames: true });
  for (const name of Object.keys(early)) await tab.frameLocator(`iframe[title="${name}"]`).getByText("x").waitFor();
  await tab.waitForFunction(() => window.heard.filter((what) => what === "ran").length === 4);
  assert.deepEqual(asked, []);

  // A picture that a script may see and not read is one address, not all of the place it's at.
  const reach = `<img src="../../assets/a.svg" onload="parent.postMessage({ said: 'seen' }, '*')"><img src="../../assets/gone.png"><script>
    addEventListener("securitypolicyviolation", (e) => parent.postMessage({ said: "no " + e.effectiveDirective }, "*"));
    new Image().src = "${store}api/leave?team=1";</script>`;
  await draw(system({ Reach: reach }, { "assets/a.svg": drawing(40, 40), "assets/gone.png": "" }), { frames: true, store });
  // Offline, Firefox has no picture from an address, whoever answers for it.
  if (browser.browserType().name() !== "firefox") await heard("seen");
  await heard("no img-src");
  assert.deepEqual(asked, []);

  // The app's own policy keeps a frame from going elsewhere by itself.
  const leaves = `<p>x</p><script>parent.postMessage({ said: "going" }, "*"); location.href = "${out}gone"</script>`;
  await draw(system({ Leaves: leaves }), { frames: true });
  await heard("going");
  await tab.waitForTimeout(150);
  assert.deepEqual(asked, []);

  // No link leads out of the frame's page.
  await draw(system({ Links: links }), { frames: true });
  const inside = tab.frameLocator('iframe[title="Links"]');
  for (const name of ["In a shadow", "Orders", "Stops"]) await inside.getByText(name).click();
  await tab.waitForTimeout(150);
  assert.equal(await inside.getByText("Stops").count(), 1);
  assert.equal(await tab.evaluate(() => window.heard.includes("left")), false);

  // A file that breaks the reader breaks no more than its own place.
  await draw(crashes);
  await tab.getByText("still fine").waitFor();
  assert.equal(await tab.getByText("The app").isVisible(), true);
  assert.equal(await tab.locator(".or-ds").count(), 1);
  // A shadow of a token stays in its sample.
  await draw({ "design-system.json": '{"title":"Kit"}', ...shadow });
  const sample = await tab.locator('[data-shape="shadow"]').boundingBox();
  const shot = (await tab.screenshot({ clip: { x: 0, y: 0, width: 800, height: 600 } })).toString("base64");
  const red = await tab.evaluate(async (shot) => {
    const picture = await createImageBitmap(await (await fetch("data:image/png;base64," + shot)).blob());
    const canvas = Object.assign(document.createElement("canvas"), { width: picture.width, height: picture.height });
    const at = canvas.getContext("2d");
    at.drawImage(picture, 0, 0);
    const { data } = at.getImageData(0, 0, canvas.width, canvas.height);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 60 && data[i + 2] < 60) n++;
    return n;
  }, shot);
  assert.ok(red > 1000 && red <= sample.width * sample.height, `${red} red pixels`);

  // Each is as tall as it needs, in a frame and as a still, and stays so.
  const height = (name) => part(name).locator(".or-ds-stage").evaluate((el) => el.offsetHeight);
  const comes = async (name, due, how) => {
    const near = ([name, due]) => Math.abs(document.querySelector(`[data-at="component ${name}"] .or-ds-stage`).offsetHeight - due) <= 2;
    await tab.waitForFunction(near, [name, due]).catch(async () => assert.fail(`${name} is ${await height(name)} high ${how}, not ${due}`));
  };
  const wideAssets = { "assets/Wide/a.svg": drawing(2400, 1200) };
  for (const frames of [true, false]) {
    const how = frames ? "in a frame" : "as a still";
    const all = { ...sizes, ...(frames ? grows : {}) };
    const previews = { ...Object.fromEntries(Object.entries(all).map(([name, [, html]]) => [name, card("", html)])), ...wide };
    await draw();
    await draw(system(previews, wideAssets), { frames });
    if (frames) await tab.frameLocator('iframe[title="Later"]').getByText("Open").evaluate((el) => el.click());
    for (const [name, [due]] of Object.entries(all)) await comes(name, due, how);
    // One that's never satisfied tries for a while.
    await tab.waitForTimeout(1200);
    for (const [name, [due]] of Object.entries(all)) await comes(name, due, how);
    const width = (name) => part(name).locator(".or-ds-fit").evaluate((el) => el.offsetWidth);
    assert.ok((await width("Header")) <= 900, `${await width("Header")} wide ${how}`);
    assert.equal(await width("Picture"), 800, how);
    assert.equal(await width("Table"), 1500, how);
    // Another package in its place is as wide as it needs itself.
    await draw(system({ Table: card("", `${plain}<div style="height: 90px">Not this wide</div>`) }), { frames });
    await comes("Table", 90, how);
    assert.equal(await width("Table"), 800, how);
  }

  // An icon of another file is there in both.
  const icons = { "assets/icons.svg": `<svg xmlns="http://www.w3.org/2000/svg"><symbol id="star" viewBox="0 0 10 10"><rect width="10" height="10"/></symbol></svg>` };
  const drawnAt = (icon) => icon.evaluate((el) => el.getBBox().width);
  await draw(system({ Icon: looks.Icon }, icons), { frames: true });
  assert.equal(await drawnAt(tab.frameLocator('iframe[title="Icon"]').locator("svg > use")), 40);

  // A still is what the page would be, and nothing of the app's gets in it.
  await draw(system(looks, { ...icons, "components/bundle.js": "" }), { data: true });
  assert.equal(await drawnAt(still("Icon", "use")), 40);
  const p = (name) => still(name, "p");
  const words = p("Root");
  await words.waitFor();
  assert.deepEqual([await style(words, "color"), await style(words, "fontSize"), await style(words, "width")], ["rgb(238, 238, 238)", "16px", "400px"]);
  assert.match(await style(words, "fontFamily"), /Georgia/);
  assert.equal(await part("Root").locator(".or-ds-stage").evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(17, 17, 17)");
  assert.deepEqual([await style(words, "letterSpacing"), await style(words, "textTransform")], ["normal", "none"]);
  const rim = await part("Bare").locator(".or-ds-stage").boundingBox();
  assert.equal((await p("Bare").boundingBox()).x, rim.x);
  for (const name of ["Box", "Layers", "Nested", "Rows", "App", "Open"]) assert.equal(await style(p(name), "color"), "rgb(0, 128, 0)", name);
  const { x: from, width: across } = await p("Layers").boundingBox();
  assert.deepEqual([from - rim.x, across, await style(p("Layers"), "paddingTop")], [0, 100, "7px"]);
  assert.equal(await style(p("Nested"), "padding"), "7px 5px 0px 9px");
  assert.deepEqual([await style(p("Moves"), "opacity"), await style(p("Moves"), "transitionDuration")], ["1", "2s"]);
  assert.equal(await style(p("App"), "backgroundColor"), "rgb(255, 255, 255)");
  assert.equal(await still("Open", "textarea").inputValue(), "Fish & chips");
  assert.equal(await part("Element").getByText("Part of this is drawn by a script").count(), 1);
  assert.equal(await part("Box").getByText("Part of this is drawn by a script").count(), 0);

  // The app goes dark with its transitions off.
  await tab.addStyleTag({ content: "* { transition: none !important } .night { --or-text: #eee }" });
  await draw(system({}, { "tokens.css": ':root { --x: 1 } [data-theme="dark"] { --x: 2 }' }));
  const theme = () => tab.locator(".or-ds-top button[aria-pressed=true]").evaluate((el) => el.textContent);
  assert.equal(await theme(), "Light");
  await tab.evaluate(() => (document.body.className = "night"));
  await tab.waitForFunction(() => document.querySelector(".or-ds-top button[aria-pressed=true]").textContent === "Dark");

  assert.deepEqual([asked, wrong], [[], []]);
  await context.close();
  console.log("A component's preview passed");
}

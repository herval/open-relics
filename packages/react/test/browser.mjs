import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { build } from "esbuild";
import { officeTest } from "./office-browser.mjs";

const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" },
);
try {
  for (const width of [1100, 390, 320]) {
    const page = await browser.newPage({ offline: true, viewport: { width, height: 850 } });
    const errors = [];
    page.setDefaultTimeout(4500);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text().slice(0, 200));
    });
    page.on("request", (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url());
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const click = (name) => button(name).click();
    const see = (text) => page.getByText(text, { exact: true }).first().waitFor();
    async function check(name) {
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
      if (process.env.SHOTS)
        await page.screenshot({
          path: join(process.env.SHOTS, name + "-" + width + ".png"),
          fullPage: true,
          animations: "disabled",
        });
      const size = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(size <= width, name + " page overflows at " + width + "px (" + size + "px)");
      assert.deepEqual(errors, [], name);
    }
    try {
      await page.goto(process.env.DEMO_URL || new URL("../demo/index.html", import.meta.url).href);
      await button("09h, api 19").waitFor();
      await check("grid");
      await click("web");
      await button("09h, web 8").waitFor();
      await click("p95 (ms)");
      assert.match(await page.locator("tbody tr").first().innerText(), /220/);

      await click("HTML dashboard");
      const dashboard = page.frameLocator("iframe[title=Dashboard]");
      await dashboard.getByText("2026-12-15: 51").waitFor();
      await dashboard.getByLabel("Plan").selectOption("team");
      await dashboard.getByText("2026-12-15: 9").waitFor();
      await check("html");

      await click("Page");
      const poll = page.frameLocator("iframe[title=Page]");
      await poll.getByText("Ramen").click();
      await poll.getByRole("button", { pressed: true }).getByText("1").waitFor();
      await check("page");

      await click("Canvas");
      await button("Open Cart").waitFor();
      await check("canvas");
      const zoom = button("Fit");
      const before = await zoom.textContent();
      await click("Zoom in");
      assert.notEqual(await zoom.textContent(), before);
      await click("Fit");
      await click("Open Cart");
      await page.keyboard.press("ArrowRight");
      await see("Total $48.00");
      await page.keyboard.press("ArrowLeft");
      await see("2 items · $48.00");
      await page.getByRole("link", { name: "Continue to pay" }).click();
      await see("Total $48.00");
      await check("focus");
      await click("Previous screen");
      await see("2 items · $48.00");
      await click("Overview");

      await click("Slides");
      await see("Three bets, one quarter.");
      await check("slides");
      await click("Notes");
      await see("Open with the one-line summary; the next slide has the three bets.");
      await page.keyboard.press("ArrowRight");
      const second = page.getByText("Import from PowerPoint and Excel");
      await second.waitFor({ state: "attached" });
      assert.equal(await second.isVisible(), false);
      await click("Next step");
      await second.waitFor();
      await click("Next step");
      await see("Publish the spec, MIT licensed");
      assert.equal(await button("Next step").isDisabled(), true);
      await check("steps");

      await click("Sheet");
      await click("Show formula E4");
      assert.equal(await page.locator(".or-formula").textContent(), "E4 =SUM(E2:E3)");
      assert.match(await page.locator(".or-sheet").textContent(), /\$4,320\.00/);
      await check("sheet");

      await click("Whiteboard");
      await see("continue");
      await see("Cart");
      assert.equal(await page.locator(".or-ink path[marker-end]").count(), 1);
      await check("whiteboard");

      await click("Doc");
      await page.locator(".or-toggle summary").click();
      await see("Anyone can ship a reader, an editor or a host.");
      await check("doc");
      await click("Draft message");
      assert.match(await page.getByRole("textbox", { name: "Draft" }).inputValue(), /^Which package/);
      await click("Notes");
      await see("2026-12-21: spec 1.0 drafted.");
      await click("Launch plan");
      await see("Steps");

      await click("Quiz");
      await click("deck.json");
      await click("Next question");
      await click("Dashboard");
      await click("Quiz");
      await see("Question 2 of 5");
      await click("Flashcards");
      await click("Show answer");
      await click("Remembered");
      await see("Card 2 of 4");
      await check("quiz");
      console.log(width + "px: all examples passed offline");
    } catch (error) {
      console.error(width, errors, (await page.locator("body").innerText()).slice(0, 440));
      throw error;
    } finally {
      await page.close();
    }
  }
  await hostTest(browser);
  await officeTest(browser);
  await drawTest(browser);
  await chartTest(browser);
} finally {
  await browser.close();
}

async function hostTest(browser) {
  const bundle = await build({ entryPoints: ["test/host.jsx"], bundle: true, write: false, jsx: "automatic" });
  const page = await browser.newPage({ offline: true });
  const unexpected = [];
  page.on("pageerror", (e) => unexpected.push(e.message));
  page.on("request", (r) => unexpected.push(r.url()));
  page.on("console", (m) => {
    if (m.type() === "error") unexpected.push(m.text().slice(0, 200));
  });
  page.setDefaultTimeout(4000);
  await page.setContent("<main></main>");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const open = (files, scope = "a") => page.evaluate(([data, id]) => window.openFiles(data, id), [files, scope]);
  const see = (text) => page.getByText(text, { exact: true }).first().waitFor();
  const click = (name) => page.getByRole("button", { name, exact: true }).first().click();
  const wait = (n) => page.waitForFunction((n) => window.requests.length === n, n);
  const resolve = (index, value) =>
    page.evaluate(([index, value]) => window.requests[index].resolve({ first: { value } }), [index, value]);
  const grid = {
    "dashboard.json": JSON.stringify({
      params: { region: "East" },
      datasets: {
        a: { source: { kind: "query", text: "private", rules: { region: { enum: ["East", "West"] } } } },
        b: { source: { kind: "call" }, saved: { path: "file.json" } },
      },
      panels: [
        { id: "region", type: "filter", data: { values: ["East", "West", "Blocked"] } },
        { id: "first", type: "metric", dataset: "a" },
        { id: "second", type: "metric", dataset: "a" },
        { id: "inline", type: "metric", query: { text: "private" } },
        { id: "stored", type: "metric", dataset: "b" },
        { id: "local", type: "metric", data: { value: "Local" } },
      ],
    }),
    "file.json": '{"value":"Snapshot"}',
  };
  await open(grid);
  await wait(1);
  assert.deepEqual(
    await page.evaluate(() => {
      const { signal, ...body } = window.requests[0].request;
      return body;
    }),
    { datasetIds: ["a"], panelIds: ["inline"], params: { region: "East" } },
  );
  assert.doesNotMatch(await page.locator("body").innerText(), /Blocked|private/);
  await click("West");
  await wait(2);
  assert.equal(await page.evaluate(() => window.requests[0].request.signal.aborted), true);
  await resolve(1, "Current");
  await see("Current");
  await see("Dataset unavailable.");
  await resolve(0, "Stale");
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await see("Current");
  await click("East");
  await wait(3);
  await page.evaluate(() => window.requests[2].reject(new Error("private")));
  await see("Retry");
  await see("Local");
  await see("Snapshot");
  assert.doesNotMatch(await page.locator("body").innerText(), /Current|Stale|private/);
  await click("Retry");
  await wait(4);
  await resolve(3, "Recovered");
  await see("Recovered");
  await open(grid, "b");
  await wait(5);
  assert.doesNotMatch(await page.locator("body").innerText(), /Recovered/);

  const file = (name) => ({
    "quiz.json": JSON.stringify({
      questions: [
        { id: "first", text: name, kind: "truefalse", answer: false },
        { id: "next", text: "Next?", kind: "truefalse", answer: true },
      ],
    }),
  });
  await open(file("First?"));
  await see("First?");
  assert.equal(await page.evaluate(() => window.requests[4].request.signal.aborted), true);
  await click("False");
  await click("Next question");
  await see("Question 2 of 2");
  await open(file("First?"), "b");
  await see("Question 1 of 2");
  await open(file("First?"));
  await see("Question 2 of 2");
  await open(file("Changed?"), "b");
  await see("Changed?");

  await open({
    "index.html":
      '<style>@import "https://example.org/x";body{color:red;background:url(https://example.org/image)}</style><body><h1>Static</h1><img src="https://example.org/file"><script>window.ran=true</script></body>',
  });
  await see("Static");
  assert.equal(await page.evaluate(() => window.ran), undefined);
  assert.equal(await page.getByText("Static").evaluate((el) => getComputedStyle(el).color), "rgb(255, 0, 0)");
  assert.deepEqual(unexpected, []);
  await page.close();
  console.log("Host callbacks, scope isolation and static preview passed");
}

async function drawTest(browser) {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "jsx",
      contents: `
        import { createRoot } from "react-dom/client";
        import { RelicView } from "@open-relics/react";
        import "@open-relics/react/styles.css";
        const root = createRoot(document.querySelector("main"));
        window.draw = (files) => root.render(<RelicView files={files} />);
      `,
    },
    bundle: true,
    write: false,
    outdir: "out",
    jsx: "automatic",
  });
  const page = await browser.newPage({ offline: true });
  const unexpected = [];
  page.on("pageerror", (e) => unexpected.push(e.message));
  page.on("request", (r) => /^data:/.test(r.url()) || unexpected.push(r.url()));
  page.setDefaultTimeout(4000);
  await page.setContent("<main></main>");
  for (const { path, text: content } of bundle.outputFiles) {
    if (path.endsWith(".css")) await page.addStyleTag({ content });
    else await page.addScriptTag({ content });
  }
  const draw = (files) => page.evaluate((files) => window.draw(files), files);
  const style = (text, name) => page.getByText(text).evaluate((el, name) => getComputedStyle(el)[name], name);
  const svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 10'><rect width='20' height='10' fill='#f00'/></svg>";

  // What deck.css says reaches the slide: a color named on :root, a rule for a child, a picture behind the words.
  // A style on the element itself still wins.
  await draw({
    "deck.json": '{"order":["a"]}',
    "deck.css": `:root { --ink: #f00; color: #00f } body { font-style: italic }
      .stop { position: absolute; top: 400px; width: 400px; height: 200px }
      .stop > p { color: var(--ink) }
      .photo { background-image: url(media/dot.png) }
      .way { border: 9px solid #0f0 }`,
    "media/dot.png": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "slides/a.html": `<section id="a">
      <x-shape class="stop" style="left: 100px"><p>Quay</p></x-shape>
      <x-shape class="stop" style="left: 1420px"><p style="color: #0f0">Island</p></x-shape>
      <x-connector class="way" x1="500" y1="500" x2="900" y2="500"></x-connector>
      <x-connector class="way" x1="50%" y1="50%" x2="1420px" y2="50%"></x-connector>
      <p>Words</p><p class="photo">Photo</p></section>`,
  });
  assert.equal(await style("Quay", "color"), "rgb(255, 0, 0)");
  assert.equal(await style("Island", "color"), "rgb(0, 255, 0)");
  assert.equal(await style("Words", "color"), "rgb(0, 0, 255)");
  assert.equal(await style("Words", "fontStyle"), "italic");
  assert.match(await style("Photo", "backgroundImage"), /^url\("data:image\/png;base64,/);

  // Each line is where its numbers say, in px or %, and its border doesn't frame the slide.
  const lines = await page.locator("section[id=a]").evaluate((section) => {
    const slide = section.getBoundingClientRect(), scale = 1920 / slide.width;
    return [...section.querySelectorAll("line")].map((line) => {
      const { left, top, width } = line.getBoundingClientRect();
      const at = [left - slide.left, top - slide.top, width].map((n) => Math.round((n * scale) / 5) * 5);
      return [...at, getComputedStyle(line.ownerSVGElement).borderTopWidth];
    });
  });
  assert.deepEqual(lines, [
    [500, 500, 400, "0px"],
    [960, 540, 460, "0px"],
  ]);

  // An SVG inside the file draws, as base64 and as text with quotes and # in it.
  const picture = { type: "image", y: 0, w: 200, h: 100 };
  await draw({
    "board.json": '{"v":1}',
    "rows.json": JSON.stringify({
      "elements/a": { ...picture, x: 0, src: "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64") },
      "elements/b": { ...picture, x: 300, src: "data:image/svg+xml," + svg },
    }),
  });
  await page.waitForFunction(() => {
    const drawn = [...document.querySelectorAll(".or-board img")];
    return drawn.length === 2 && drawn.every((img) => img.complete && img.naturalWidth);
  });
  assert.deepEqual(unexpected, []);
  await page.close();
  console.log("Deck styles, slide connectors and embedded SVG passed");
}

async function chartTest(browser) {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "jsx",
      contents: `
        import { createRoot } from "react-dom/client";
        import { Chart } from "@open-relics/react";
        import "@open-relics/react/dashboard.css";
        const data = { x: ["A", "B", "C"], times: [0, 1000, 2000], series: [{ name: "Load", values: [4, null, 6] }] };
        const zoom = (a, b) => window.selection = [a, b];
        createRoot(document.querySelector("main")).render(<Chart data={data} onZoom={zoom} />);
      `,
    },
    bundle: true,
    write: false,
    outdir: "out",
    jsx: "automatic",
  });
  const page = await browser.newPage({ offline: true });
  page.setDefaultTimeout(4000);
  await page.setContent("<main></main>");
  for (const { path, text: content } of bundle.outputFiles) {
    if (path.endsWith(".css")) await page.addStyleTag({ content });
    else await page.addScriptTag({ content });
  }
  const first = page.getByRole("button", { name: "A, Load 4" });
  const last = page.getByRole("button", { name: "C, Load 6" });
  const tip = page.locator(".or-chart-tip");
  await last.hover();
  assert.match(await tip.innerText(), /6/);
  await first.focus();
  await page.keyboard.press("ArrowRight");
  assert.match(await tip.innerText(), /—/);
  await page.keyboard.press("Escape");
  await tip.waitFor({ state: "hidden" });
  await last.dragTo(first);
  assert.deepEqual(await page.evaluate(() => window.selection), [0, 2000]);
  await page.close();
  console.log("Chart hover, keyboard navigation and reverse drag to zoom passed");
}

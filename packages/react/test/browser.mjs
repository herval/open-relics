import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { designTest } from "./design-browser.mjs";
import { designSystemTest } from "./design-system-browser.mjs";
import { build } from "esbuild";
import { canvasTest } from "./canvas-browser.mjs";
import { hand as canvasHand, screen } from "./canvas-hand.mjs";
import { dashboardTest } from "./dashboard-browser.mjs";
import { docAppTest } from "./doc-app-browser.mjs";
import { docTest } from "./doc-browser.mjs";
import { LINE_END } from "./editor-app.mjs";
import { editorTest } from "./editor-browser.mjs";
import { layoutTest } from "./layout-browser.mjs";
import { officeTest } from "./office-browser.mjs";
import { ownPageTest } from "./own-page-browser.mjs";
import { pageTest } from "./page-browser.mjs";
import { hand } from "./page-hand.mjs";
import { panelsTest } from "./panels-browser.mjs";
import { previewTest } from "./preview-browser.mjs";
import { sheetTest as sheetEditorTest } from "./sheet-browser.mjs";
import { sheetLooksTest } from "./sheet-looks-browser.mjs";

// All of it, or the parts that are named: node test/browser.mjs doc editor
const named = process.argv.slice(2);
const runs = (part) => !named.length || named.includes(part);
const chrome = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" };
const browser = await chromium.launch(chrome);
// What fails doesn't keep the rest from being tried: all that's wrong on a machine that nobody has here shows at once.
const failed = [];
const fails = (what, error) => {
  console.error(`${what} failed.`, error);
  failed.push(what);
};
try {
  for (const width of runs("demo") ? [1100, 390, 320] : []) {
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
    const drawn = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    // Chrome loses a click on a frame that it hasn't drawn yet.
    async function clickIn(words) {
      await words.evaluate(drawn);
      await words.click();
    }
    async function check(name) {
      await page.evaluate(drawn);
      if (process.env.SHOTS)
        await page.screenshot({
          path: join(process.env.SHOTS, name + "-" + width + ".png"),
          fullPage: true,
          animations: "disabled",
        });
      const size = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(size <= width, name + " page overflows at " + width + "px (" + size + "px)");
      // An editor's tools have room, or wait for somebody to scroll to them: none is on another.
      const over = await page.locator("[role=toolbar]").evaluateAll((bars) =>
        bars.flatMap((bar) => {
          const all = [...bar.querySelectorAll("button")].map((el) => [el, el.getBoundingClientRect()]).filter(([, { width }]) => width);
          const says = (el) => el.getAttribute("aria-label") ?? el.textContent;
          return all.flatMap(([a, { right, bottom }], i) => all.slice(i + 1).filter(([, b]) => b.left < right - 1 && b.top < bottom - 1).map(([b]) => `${says(a)} / ${says(b)}`));
        }),
      );
      assert.deepEqual(over, [], name + " tools at " + width + "px");
      assert.deepEqual(errors, [], name);
    }
    try {
      await page.goto(process.env.DEMO_URL || new URL("../demo/index.html", import.meta.url).href);
      if (process.env.FONT) await page.addStyleTag({ content: `body, body * { font-family: ${process.env.FONT} !important }` });
      await button("09h, api 19").waitFor();
      await check("grid");
      await click("web");
      await button("09h, web 8").waitFor();
      await click("p95 (ms)");
      assert.match(await page.locator("tbody tr").first().innerText(), /220/);
      await click("Edit");
      await page.getByRole("button", { name: "Edit Uptime" }).click();
      await page.getByRole("textbox", { name: "The number", exact: true }).fill("99.97");
      await check("grid-editor");
      await page.keyboard.press("Escape");
      await page.locator(".or-figure").getByText("99.97").waitFor();
      // What's asked of the host is, in its editor too.
      await click("api");
      await button("09h, api 19").waitFor();
      await page.getByRole("button", { name: "Edit Slowest endpoints" }).click();
      await check("grid-editor-table");
      await page.locator(".title").getByRole("button", { name: "Done" }).click();
      await page.locator(".or-figure").getByText("99.97").waitFor();

      await click("Every chart");
      await see("Harbor Coffee, 2026");
      assert.equal(await page.locator(".or-plot-svg").count(), 22);
      await check("charts");
      await button("Explain the autumn").click();
      assert.equal(await page.getByRole("textbox", { name: "Draft" }).inputValue(), "Why does Market grow from September on, and Quay not?");
      await click("Edit");
      await page.getByRole("button", { name: "Edit How long people wait at Station" }).click();
      await check("charts-editor");
      await page.locator(".title").getByRole("button", { name: "Done" }).click();

      await click("HTML dashboard");
      const dashboard = page.frameLocator("iframe[title=Dashboard]");
      await dashboard.getByText("2026-12-15: 51").waitFor();
      await dashboard.getByLabel("Plan").selectOption("team");
      await dashboard.getByText("2026-12-15: 9").waitFor();
      await check("html");
      await click("Edit");
      const { press } = hand(page);
      await press("Signups");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" by day");
      await check("html-editor");
      await page.keyboard.press("Escape");
      await page.locator(".title").getByRole("button", { name: "Done" }).click();
      await dashboard.getByRole("heading", { name: "Signups by day" }).waitFor();

      await click("Page");
      const poll = page.frameLocator("iframe[title=Page]");
      await clickIn(poll.getByText("Ramen"));
      await poll.getByRole("button", { pressed: true }).getByText("1").waitFor();
      await check("page");
      // Its scripts put its words there, so it's its files that are changed.
      await click("Edit");
      const code = page.getByRole("textbox", { name: "index.html" });
      await code.evaluate((el) => {
        el.setSelectionRange(el.value.indexOf("</h1>") + 5, el.value.indexOf("</h1>") + 5);
        el.focus();
      });
      await page.keyboard.type("<p>One vote each</p>");
      await check("page-editor");
      await page.locator(".title").getByRole("button", { name: "Done" }).click();
      await poll.getByText("One vote each").waitFor();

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
      await click("Edit");
      const canvas = canvasHand(page);
      await canvas.press(screen("pay"));
      await page.keyboard.press("F2");
      await page.keyboard.type("Payment");
      await page.keyboard.press("Enter");
      await canvas.press(screen("cart"));
      await check("canvas-editor");
      await canvas.float.getByRole("button", { name: "Edit Cart" }).click();
      await press("2 items");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(", today");
      await check("canvas-editor-screen");
      await page.locator(".title").getByRole("button", { name: "Done" }).click();
      await button("Open Payment").waitFor();
      await click("Open Cart");
      await see("2 items · $48.00, today");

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

      await click("Slides with a brand");
      // Its logo is a file of the design system's copy.
      await page.getByRole("img", { name: "Harbor" }).evaluate((img) => img.decode());
      await check("branded");

      await click("Design system");
      await click("Pictures");
      await page.getByRole("img", { name: "wordmark.svg" }).evaluate((img) => img.decode());
      await click("Actions");
      await see("Buy ticket");
      await check("design-system");
      await click("Dark");
      await see("#0c1a1c");

      await click("Sheet");
      await click("Show formula E4");
      assert.equal(await page.locator(".or-formula").textContent(), "E4 =SUM(E2:E3)");
      assert.match(await page.locator(".or-sheet").textContent(), /\$4,320\.00/);
      await check("sheet");

      await click("Sheet with charts");
      await button("Apr, Planned $4,600, Actual $5,120").waitFor();
      await check("sheet-charts");
      await click("Busy hours");
      await button("12 pm, Saturday 63, All days 46").waitFor();
      await check("sheet-hours");
      await click("Edit");
      const sheet = page.frameLocator("iframe[title=Sheet]");
      const cell = (row, column) => sheet.locator(`[aria-rowindex="${row}"] > [aria-colindex="${column}"]`);
      await clickIn(cell(3, 2));
      await page.keyboard.type("5200");
      await page.keyboard.press("Enter");
      await cell(9, 2).getByText("$28,600").waitFor();
      await check("sheet-editor");
      // Another sheet has an editor of its own.
      await click("Sheet");
      await cell(4, 5).getByText("$4,320.00").waitFor();
      await click("Sheet with charts");
      await click("Done");
      await button("Jan, Planned $5,200, Actual $3,980").waitFor();

      await click("Whiteboard");
      await see("continue");
      await see("Cart");
      // An arrow is its line and its head.
      assert.equal(await page.locator(".or-ink path").count(), 2);
      await check("whiteboard");
      await click("Edit");
      await clickIn(page.frameLocator("iframe[title=Whiteboard]").getByText("Pay?"));
      await check("whiteboard-editor");
      await page.keyboard.press("Delete");
      await click("Done");
      await page.getByText("Pay?").waitFor({ state: "detached" });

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
      await click("Edit");
      await page.locator(".or-paper").getByText("Extract the packages").click();
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" now");
      await check("doc-editor");
      await click("Done");
      await see("Extract the packages now");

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
      fails(`The demo at ${width}px`, error);
    } finally {
      await page.close();
    }
  }
  const parts = {
    sheet: sheetTest, host: hostTest, office: officeTest, editor: editorTest, layout: layoutTest,
    "sheet-editor": sheetEditorTest, "sheet-looks": sheetLooksTest, doc: docTest, "doc-app": docAppTest, "own-page": ownPageTest,
    dashboard: dashboardTest, page: pageTest, canvas: canvasTest, draw: drawTest, design: designTest,
    "design-system": designSystemTest, chart: chartTest, panels: panelsTest, preview: previewTest, range: rangeTest,
  };
  for (const [name, part] of Object.entries(parts)) if (runs(name)) await part(browser).catch((error) => fails(name, error));
  if (failed.length) throw new Error(`Failed: ${failed.join(", ")}`);
} finally {
  await browser.close();
}

// Where a sheet's charts, merged cells and frozen parts end up, which the markup alone doesn't say.
async function sheetTest(browser) {
  const example = (name) => readFileSync("../../examples/sheet-charts/" + name, "utf8");
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "jsx",
      contents: `
        import { createRoot } from "react-dom/client";
        import { Chart, RelicView } from "@open-relics/react";
        import "@open-relics/react/styles.css";
        const root = createRoot(document.querySelector("main"));
        const host = { openLink() {} };
        window.open = (files) => root.render(<RelicView files={files} host={host} />);
        window.chart = (width, props) => root.render(<div style={{ width }}><Chart {...props} /></div>);
      `,
    },
    bundle: true,
    write: false,
    outdir: "out",
    jsx: "automatic",
  });
  const errors = [];
  async function start(browser, viewport) {
    const page = await browser.newPage({ offline: true, viewport });
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(4000);
    await page.setContent("<!doctype html><main></main>");
    for (const { path, text: content } of bundle.outputFiles) {
      if (path.endsWith(".css")) await page.addStyleTag({ content });
      else await page.addScriptTag({ content });
    }
    return page;
  }
  const page = await start(browser, { width: 1200, height: 900 });
  const sheet = JSON.parse(example("sheet.json")),
    rows = JSON.parse(example("rows.json"));
  const open = () =>
    page.evaluate((files) => window.open(files), { "sheet.json": JSON.stringify(sheet), "rows.json": JSON.stringify(rows) });
  const settle = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 60))));
  const cell = (words) => page.locator("td,th", { has: page.locator(`[title="${words}"]`) });
  const box = (locator) => locator.boundingBox();
  const chart = page.locator(".or-sheet-chart");
  const grid = page.locator(".or-sheet-scroll");
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 2, what + ": " + a + " and " + b);

  // F1:I9 begins where column E ends, and goes from row 1 to the end of row 9.
  await open();
  await settle();
  let at = await box(chart);
  const title = await box(cell("Harbor Coffee, first half of 2027")),
    total = await box(cell("Total"));
  near(at.x - 6, title.x + title.width, "the chart's left edge");
  near(at.y - 6, title.y, "its top");
  near(at.y + at.height + 6, total.y + total.height, "its bottom");
  near(at.width + 12, 480, "its width");
  near(title.width, 480, "the merged title, over five columns");
  const drawing = await box(chart.locator(".or-plot-svg"));
  assert.ok(drawing.y + drawing.height <= at.y + at.height && drawing.height > 200, "the drawing fills its frame");
  assert.equal(await cell("$5,120").evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(255, 213, 206)");
  await cell("Harbor Coffee, first half of 2027").click({ position: { x: 400, y: 10 } });
  assert.equal(await page.locator(".or-formula").textContent(), "A1 Harbor Coffee, first half of 2027");

  // With no room beside the cells it goes after them, whole.
  await page.setViewportSize({ width: 380, height: 800 });
  await settle();
  at = await box(chart);
  const cells = await box(grid);
  assert.ok(at.y >= cells.y + cells.height && at.x >= 0 && at.x + at.width <= 380, "the chart is below the cells");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 380);

  // What's frozen stays over the cells and the charts that scroll under it.
  await page.setViewportSize({ width: 1200, height: 420 });
  rows.budget.push(...Array.from({ length: 60 }, (_, i) => ({ cells: { month: "More " + i } })));
  sheet.tabs[0].charts[0].at = "A12:D20";
  rows.budget.splice(11, 9, ...Array.from({ length: 9 }, () => ({ cells: {} })));
  await open();
  await settle();
  await grid.evaluate((el) => el.scrollTo(0, 430));
  await settle();
  const top = await box(cell("Planned"));
  at = await box(chart);
  assert.ok(at.y < top.y && at.y + at.height > top.y + top.height, "the chart is behind the frozen row");
  const seen = ({ x, y, width, height }) =>
    page.evaluate(([x, y]) => document.elementFromPoint(x, y).textContent, [x + width / 2, y + height / 2]);
  assert.equal(await seen(top), "Planned");

  // A tab with no rows says so. It's measured all the same, for what comes later: here a chart, with no room beside it.
  await page.setViewportSize({ width: 600, height: 800 });
  const tab = { id: "t", name: "Later", columns: [{ id: "day" }, { id: "cups" }] };
  const show = (rows) =>
    page.evaluate((files) => window.open(files), {
      "sheet.json": JSON.stringify({ tabs: [tab] }),
      "rows.json": JSON.stringify(rows),
    });
  await show({ t: [] });
  await page.getByText("No rows.", { exact: true }).waitFor();
  await settle();
  await show({
    "sheet/shape": { tabs: [{ ...tab, charts: [{ id: "c", series: [{ values: "B2:B3" }], at: "D1:G8" }] }] },
    t: [{ head: true, cells: { day: "Day", cups: "Cups" } }, { cells: { day: "Mon", cups: 3 } }, { cells: { day: "Tue", cups: 5 } }],
  });
  await settle();
  const later = await box(grid);
  assert.ok((await box(chart)).y >= later.y + later.height, "the chart that came later is below the cells");

  // From right to left the columns go the other way, and a chart goes with them.
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.evaluate(() => (document.documentElement.dir = "rtl"));
  await settle();
  const day = await box(cell("Mon"));
  at = await box(chart);
  near(day.x - 120 - 6 - 120, at.x + at.width, "the chart is two columns after the first, on the left");
  await page.evaluate(() => (document.documentElement.dir = "ltr"));

  // A link takes the color that reads on its cell's fill.
  const plan = { day: { markdown: "[the plan](https://example.org/)" } };
  await show({ t: [{ cells: plan, style: { fill: "#1d4f4a" } }, { cells: plan }] });
  const links = await page.locator("td :is(a, .or-text-link)").evaluateAll((all) => all.map((el) => getComputedStyle(el).color));
  assert.deepEqual([links.length, links[0], links[1] === links[0]], [2, "rgb(255, 255, 255)", false]);

  // The pixels asked for are those it has, also where the drawing is shrunk to fit.
  const data = { x: ["a", "b"], series: [{ name: "One", values: [1, 2] }, { name: "Two", values: [2, 1] }] };
  for (const width of [200, 600]) {
    await page.evaluate(([width, props]) => window.chart(width, props), [width, { data, height: 300 }]);
    await settle();
    near((await box(page.locator(".or-chart"))).height, 300, `a chart ${width} px wide`);
  }
  await page.close();

  // Below the cells the chart makes the page shorter, and its scrollbar goes. That's no reason to put it back.
  const scrolling = await chromium.launch({ ...chrome, ignoreDefaultArgs: ["--hide-scrollbars"] });
  try {
    const page = await start(scrolling, { width: 552, height: 600 });
    await page.addStyleTag({ content: "::-webkit-scrollbar { width: 15px }" });
    const columns = ["a", "b", "c", "d"].map((id) => ({ id }));
    const charts = [{ id: "c", x: "A1:A3", series: [{ values: "B1:B3" }], at: "A5:D24" }];
    await page.evaluate((files) => {
      window.moves = 0;
      new MutationObserver(() => window.moves++).observe(document.querySelector("main"), { childList: true, subtree: true });
      window.open(files);
    }, {
      "sheet.json": JSON.stringify({ tabs: [{ id: "t", name: "One", columns, charts }, { id: "u", name: "Two", columns }] }),
      "rows.json": JSON.stringify({ t: [3, 5, 4].map((b, i) => ({ cells: { a: "Day " + i, b } })) }),
    });
    const inside = () => page.locator(".or-sheet-scroll .or-sheet-chart").count();
    const rest = () => page.evaluate(() => new Promise((done) => setTimeout(() => done(window.moves), 400)));
    const moves = await rest();
    assert.equal(await rest(), moves, "the chart comes to rest");
    assert.equal(await inside(), 0);
    await page.setViewportSize({ width: 590, height: 600 });
    await rest();
    assert.equal(await inside(), 1, "with room again it's back over the cells");
  } finally {
    await scrolling.close();
  }
  assert.deepEqual(errors, []);
  console.log("Charts, merged cells, frozen rows, links and an empty tab of a sheet passed");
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

async function rangeTest(browser) {
  const bundle = await build({ entryPoints: ["test/host.jsx"], bundle: true, write: false, jsx: "automatic" });
  const page = await browser.newPage({ offline: true, timezoneId: "America/Sao_Paulo", locale: "en-US" });
  page.setDefaultTimeout(4000);
  await page.setContent("<main></main>");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  const answer = async (index, count) => {
    await page.waitForFunction((n) => window.requests.length === n, index + 1);
    const rows = Array.from({ length: count }, (_, i) => ["Row " + i, i]);
    await page.evaluate(([i, rows]) => window.requests[i].resolve({ list: { columns: ["Name", "Count"], rows } }), [index, rows]);
  };
  const first = () => page.locator("tbody tr").first().innerText();
  const status = (text) => page.getByText(text, { exact: true }).waitFor();
  const open = (rules, scope) => page.evaluate(([rules, scope]) => window.openFiles({
    "dashboard.json": JSON.stringify({
      params: { range: "7d" },
      datasets: { a: { source: { kind: "query", rules: { range: rules } } } },
      panels: [
        { id: "range", type: "filter", data: { kind: "time", values: ["7d", "30d"], custom: true } },
        { id: "list", type: "table", dataset: "a", shape: { pageSize: 10 } },
      ],
    }),
  }, scope), [rules, scope]);
  await open({ pattern: ".+" }, "a");
  await answer(0, 25);
  await status("1–10 of 25");
  await click("Next page");
  await click("Next page");
  await status("21–25 of 25");
  assert.equal(await page.getByRole("button", { name: "Next page" }).isDisabled(), true);
  await click("Count");
  await status("1–10 of 25");
  await click("Count");
  assert.match(await first(), /Row 24/);
  await click("Next page");
  assert.match(await first(), /Row 14/);

  await click("Custom");
  await page.getByLabel("From").fill("2026-12-10");
  await page.getByLabel("To").fill("2026-12-01");
  assert.equal(await page.getByRole("button", { name: "Apply" }).isDisabled(), true);
  await page.getByLabel("To").fill("2026-12-15");
  assert.equal(await page.evaluate(() => window.requests.length), 1);
  await click("Apply");
  await answer(1, 12);
  assert.equal(await page.evaluate(() => window.requests[1].request.params.range), "2026-12-10/2026-12-15");
  await status("1–10 of 12");
  // The label keeps the picked days west of UTC.
  await page.getByRole("button", { name: "Dec 10, 2026 – Dec 15, 2026", pressed: true }).waitFor();
  await click("30d");
  await answer(2, 3);
  await page.getByRole("button", { name: "Custom", pressed: false }).waitFor();
  await page.getByText("Row 2").waitFor();
  assert.equal(await page.locator(".or-pages").count(), 0);

  await open({ enum: ["7d", "30d"] }, "b");
  await page.waitForFunction(() => window.requests.length === 4);
  assert.equal(await page.getByRole("button", { name: "Custom" }).count(), 0);
  await page.close();
  console.log("Table pages, custom period and its rules passed");
}

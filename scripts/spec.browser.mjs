// The spec page's own readers, in Chrome: packages typed into its examples, as a visitor would.
//   npm run test:spec

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

// The React package has the browser its tests use.
const { chromium } = createRequire(new URL("../packages/react/package.json", import.meta.url))("playwright-core");
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" },
);

async function open(type, colorScheme = "light") {
  const context = await browser.newContext({ offline: true, viewport: { width: 1280, height: 900 }, colorScheme });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(new URL("../spec/index.html#" + type.split("-")[0], import.meta.url).href);
  const box = page.locator("#pg-" + type);
  await box.waitFor();
  // Answers what the page says is wrong with them.
  async function put(files) {
    for (const [name, value] of Object.entries(files)) {
      await box.locator(`.pf[data-p="${name}"]`).click();
      await box.locator("textarea").fill(JSON.stringify(value));
      await page.waitForTimeout(250);
    }
    assert.deepEqual(errors, []);
    return box.locator(".pg-probs li").allTextContents();
  }
  return { page, box, put, close: () => context.close() };
}
const row = (cells, more) => ({ cells, ...more });
const tab = (columns, more) => ({ id: "t", name: "One", columns: columns.map((c) => (typeof c === "string" ? { id: c } : c)), ...more });

try {
  // A color from the file is a color or nothing. In a chart's markup it could be anything.
  {
    const { page, box, put, close } = await open("dashboard");
    const color = '"/><image href=x onerror="window.ran=1"/><g style="';
    const data = { kind: "bar", x: ["a", "b"], series: [{ name: "S", values: [1, 2], color }] };
    await put({ "dashboard.json": { layout: "grid", panels: [{ id: "c", type: "chart", title: "Pasted", data }] } });
    assert.equal(await box.locator("svg rect").count(), 2);
    assert.equal(await box.locator("svg image").count(), 0);
    assert.equal(await page.evaluate(() => window.ran), undefined);
    await close();
  }

  // The page draws four kinds of chart. Any other is there by its name and its numbers, and none is drawn as another one.
  {
    const { box, put, close } = await open("dashboard");
    const example = JSON.parse(readFileSync(new URL("../examples/dashboard-charts/dashboard.json", import.meta.url), "utf8"));
    assert.deepEqual(await put({ "dashboard.json": example }), []);
    const title = (id) => box.locator(".dp", { hasText: example.panels.find((p) => p.id === id).title });
    assert.match(await title("green").innerText(), /sankey, as its numbers[^]*Colombia[^]*Roastery[^]*14/);
    assert.match(await title("roasts").innerText(), /box, as its numbers[^]*18\.2, 19\.1/);
    assert.equal(await title("green").locator("svg").count(), 0);
    assert.equal(await box.locator(".dp .err").count(), 0);
    const globe = { id: "g", type: "chart", title: "Shops", data: { kind: '<img src=x onerror="window.ran=1">', series: [{ name: "Shops", values: [4] }] } };
    assert.match((await put({ "dashboard.json": { layout: "grid", panels: [globe] } })).join(), /a kind of chart this reader doesn't know/);
    assert.equal(await box.locator(".dp img").count(), 0);
    await close();
  }

  // A pen line is one list of numbers, two by two, from its own place.
  {
    const { box, put, close } = await open("whiteboard");
    const pen = { type: "stroke", x: 100, y: 50, points: [0, 0, 20, 10, 40, 0] };
    assert.deepEqual(await put({ "board.json": { v: 1 }, "rows.json": { "elements/pen": pen } }), []);
    assert.equal(await box.locator(".bd polyline").getAttribute("points"), "100,50 120,60 140,50");
    await close();
  }

  const { page, box, put, close } = await open("sheet-charts");
  const td = (address) => box.locator(`td[data-a="${address}"]`);
  const fill = (address) => td(address).evaluate((el) => getComputedStyle(el).backgroundColor);
  const over = box.locator(".sh-wrap .sh-chart"), charts = box.locator(".sh-chart");
  const axis = (chart) => chart.locator('svg text[text-anchor="end"]').allTextContents();
  const see = (tabs, rows) => put({ "sheet.json": { timeZone: "UTC", tabs }, "rows.json": rows });

  // Numbers past a color at either end take it, and a color that says its number has it.
  const red = "rgb(255, 0, 0)", white = "rgb(255, 255, 255)";
  assert.deepEqual(
    await see(
      [tab(["a", "b"], { conditionalFormats: [
        { range: "A1:A2", scale: [{ color: "#ffffff" }, { color: "#ff0000", at: 100 }] },
        { range: "B1:B2", scale: [{ color: "#0000ff" }, { color: "#ffffff", at: 0 }, { color: "#ff0000" }] },
      ] })],
      { t: [row({ a: 150, b: 0 }), row({ a: 200, b: 9 })] },
    ),
    [],
  );
  assert.deepEqual(await Promise.all(["A1", "A2", "B1", "B2"].map(fill)), [red, red, white, red]);

  // What a cell is compared by: the day of a date with a time, and nothing where a formula has no answer.
  const day = new Date().toISOString().slice(0, 10), blank = { formula: '=IF(TRUE,"")', value: null };
  const formats = [{ range: "A1:C1", when: { "=": { today: 0 } }, style: { fill: "#ff0000" } }, { range: "A2:C2", when: { empty: true }, style: { fill: "#ff0000" } }];
  assert.deepEqual(
    await see([tab(["a", "b", "c"], { conditionalFormats: formats })], { t: [row({ a: { dateTime: day + "T10:00" }, b: { date: day }, c: "x" }), row({ a: blank, c: { user: "u1", name: "" } })] }),
    [],
  );
  assert.deepEqual(await Promise.all(["A1", "B1", "A2", "B2"].map(fill)), [red, red, red, red]);
  assert.ok(![await fill("C1"), await fill("C2")].includes(red));
  assert.equal(await td("A2").textContent(), "");

  // A chart takes its names from merged cells too, and its axis goes by numbers the cells' format can say.
  const whole = { id: "b", format: "0" }, money = { id: "c", format: "$#,##0" };
  const sales = [row({ a: "Month", b: "Sales", c: "Cost" }, { head: true, merged: { b: { rows: 2 }, c: { rows: 2 } } }), row({}, { head: true }), row({ a: "Jan", b: 1, c: 2 }), row({ a: "Feb", b: 3, c: 1 })];
  const chart = (id, at, ...values) => ({ id, x: "A3:A4", series: values.map((v) => ({ values: v })), at });
  assert.deepEqual(await see([tab(["a", whole, money], { charts: [chart("one", "E1:H9", "B3:B4"), chart("two", "E10:H18", "B3:B4", "C3:C4")] })], { t: sales }), []);
  assert.deepEqual(await axis(charts.nth(0)), ["0", "3"]);
  assert.deepEqual(await axis(charts.nth(1)), ["0", "1.5", "3"]);
  assert.deepEqual(await charts.nth(1).locator("div > span").allTextContents(), ["Sales", "Cost"]);

  // One whose cells are too small for it goes after them, and the others stay.
  assert.deepEqual(await see([tab(["a", "b", "c"], { charts: [chart("one", "E1:H9", "B3:B4"), chart("two", "E10:H12", "B3:B4")] })], { t: sales }), []);
  assert.deepEqual([await charts.count(), await over.count()], [2, 1]);

  // It may lie over a formula with no answer, but not over a merged cell that says something.
  const under = (cells, more) => see([tab(["a", "b", "c", "d"], { charts: [chart("one", "C5:G14", "B3:B4")] })], { t: [...sales, row(cells, more)] });
  assert.deepEqual(await under({ d: blank }), []);
  assert.deepEqual(await under({ a: "Wide" }, { merged: { a: { columns: 4 } } }), ["One: the chart one lies over C5, which holds something."]);

  // From row 2 down there may be nothing yet.
  const later = [tab(["a", "b"], { conditionalFormats: [{ range: "B2:B", when: { ">": 1 }, style: { fill: "red" } }], charts: [{ id: "one", x: "A2:A", series: [{ values: "B2:B" }], at: "D1:H12" }] })];
  assert.deepEqual(await see(later, { t: [row({ a: "Day", b: "Cups" }, { head: true })] }), []);
  await close();

  // In the dark a color picked for a pale fill still has one.
  const dark = await open("sheet-charts", "dark");
  await dark.put({ "sheet.json": { tabs: [tab(["a"])] }, "rows.json": { t: [row({ a: "Late" }, { style: { fill: "red", color: "#7a1210" } })] } });
  assert.equal(await dark.box.locator('td[data-a="A1"]').evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(253, 227, 223)");
  await dark.close();
  console.log("The spec page draws what's typed into it as it says, and runs none of it");
} finally {
  await browser.close();
}

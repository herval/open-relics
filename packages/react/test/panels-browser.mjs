// What panels do under a pointer, a finger and a keyboard: every chart's marks, questions, filters, and rows that load.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const example = JSON.parse(readFileSync("../../examples/dashboard-charts/dashboard.json", "utf8"));

export async function panelsTest(browser) {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "jsx",
      contents: `
        import { useState } from "react";
        import { createRoot } from "react-dom/client";
        import { RelicView } from "@open-relics/react";
        import "@open-relics/react/styles.css";
        const root = createRoot(document.querySelector("main"));
        const asked = (window.asked = []);
        const loads = (window.loads = []);
        const files = (window.files = []);
        const queries = (window.queries = []);
        const waits = (list) => (request) => new Promise((resolve, reject) => list.push({ request, resolve, reject }));
        function App({ data, params: first, more }) {
          const [params, onParamsChange] = useState(first);
          window.params = params;
          const [, again] = useState(0);
          window.again = () => again((n) => n + 1);
          const [host] = useState(() => ({ locale: "en-US", ask: (question) => asked.push(question), loadRows: waits(loads), exportRows: waits(files), query: waits(queries), ...more }));
          return <RelicView files={{ "dashboard.json": JSON.stringify(data) }} host={{ ...host, params, onParamsChange }} />;
        }
        let n = 0;
        window.open = (data, more) => root.render(<App key={n++} data={data} params={data.params} more={more} />);
      `,
    },
    bundle: true,
    write: false,
    outdir: "out",
    jsx: "automatic",
  });
  const text = (type) => bundle.outputFiles.find((file) => file.path.endsWith(type)).text;
  const errors = [];
  async function start(options) {
    const page = await browser.newPage(options);
    page.setDefaultTimeout(4500);
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text().slice(0, 300)));
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:12px}${text(".css")}</style><main></main>`);
    await page.addScriptTag({ content: text(".js") });
    return page;
  }
  const page = await start({ viewport: { width: 1100, height: 900 } });
  const asked = (on = page) => on.evaluate(() => window.asked.splice(0));
  const panel = (title, on = page) => on.locator(".or-panel").filter({ has: on.getByRole("heading", { name: title, exact: true }) });
  try {
    await page.evaluate((data) => window.open(data), example);
    // Each mark says something wherever it's pointed at, and what it says is on the page.
    const charts = example.panels.filter((p) => p.type === "chart");
    for (const { title, data } of charts) {
      const chart = panel(title);
      await chart.scrollIntoViewIfNeeded();
      const marks = chart.locator(".or-chart-hits path");
      const count = await marks.count();
      const nav = chart.locator(".or-chart-nav button");
      if (count) assert.equal(count, await nav.count(), title);
      const last = count || (await nav.count());
      for (const i of [...new Set([0, Math.floor(last / 2), last - 1])]) {
        await nav.nth(i).focus();
        const tip = chart.locator(".or-chart-tip");
        await tip.waitFor();
        const [box, area] = [await tip.boundingBox(), await chart.boundingBox()];
        assert.ok(box.x >= area.x - 1 && box.x + box.width <= area.x + area.width + 1, `${title}: what mark ${i} says is in its panel`);
        await nav.nth(i).blur();
      }
      assert.equal(await nav.and(chart.locator('[tabindex="0"]')).count(), 1, `${title}: one stop for the keyboard`);
      void data;
    }
    assert.deepEqual(await asked(), [], "Nothing's asked by looking");

    // A click on a slice asks about that one, also where the box that it's in has more of another.
    const mix = panel("What people buy");
    await mix.scrollIntoViewIfNeeded();
    const slice = await mix.locator(".or-chart-hits path").nth(3).evaluate((path) => {
      const { x, y, width, height } = path.getBBox();
      for (let i = 1; i < 400; i++) {
        const at = new DOMPoint(x + (width * (i % 20)) / 20, y + (height * Math.floor(i / 20)) / 20);
        if (path.isPointInFill(at)) {
          const on = at.matrixTransform(path.getScreenCTM());
          return [on.x + 2, on.y + 2];
        }
      }
    });
    await page.mouse.move(...slice);
    await mix.locator(".or-chart-tip em").getByText("How did Pastry do against 2025?").waitFor();
    await page.mouse.click(...slice);
    assert.deepEqual(await asked(), [{ text: "How did Pastry do against 2025?", panelId: "mix", params: { city: null, find: null }, about: { label: "Pastry", name: "Sales", value: 143 } }]);
    // The keyboard asks about the one that it's on.
    await panel("From a visit to an order").locator(".or-chart-nav button").first().focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal((await asked())[0].text, "Why do people leave after “Looked at a coffee”?");
    // One whose panel asks nothing is quiet.
    await panel("How people pay").locator(".or-chart-hits path").first().click({ position: { x: 20, y: 20 } });
    assert.deepEqual(await asked(), []);
    await page.getByRole("button", { name: "Explain the autumn" }).click();
    assert.match((await asked())[0].text, /^Why does Market grow/);

    // Several cities, and words that are typed.
    const table = panel("Wholesale orders");
    const names = () => table.locator("tbody tr td:first-child").allInnerTexts();
    await page.getByRole("button", { name: "Lisbon", exact: true }).click();
    await page.getByRole("button", { name: "Braga", exact: true }).click();
    assert.deepEqual(await names(), ["The Corner", "Nora's", "Hotel Mar"]);
    assert.deepEqual(await page.evaluate(() => window.params.city), ["Lisbon", "Braga"]);
    const find = page.getByRole("searchbox", { name: "Find a wholesale order" });
    await find.pressSequentially("pack", { delay: 20 });
    assert.equal(await page.evaluate(() => window.params.find), null, "Not with each letter");
    await page.waitForFunction(() => window.params.find === "pack");
    assert.deepEqual(await names(), ["The Corner", "Nora's"]);
    // The next word is typed after the first has been set.
    await find.press("Space");
    await page.waitForTimeout(450);
    await find.pressSequentially("huila");
    await find.press("Enter");
    assert.equal(await page.evaluate(() => window.params.find), "pack huila");
    assert.deepEqual(await names(), ["Nora's"]);
    // A row asks, by a click anywhere on it or by its button, once.
    await table.locator("tbody td").nth(2).click();
    const [question] = await asked();
    assert.equal(question.text, "What's next for the Huila order of Nora's?");
    assert.equal(question.about.Amount, 745.25);
    await table.locator("tbody button").first().focus();
    await page.keyboard.press("Enter");
    assert.equal((await asked()).length, 1);
    await find.fill("");
    await find.press("Enter");
    await page.getByRole("button", { name: "All cities" }).click();
    assert.equal(await page.evaluate(() => JSON.stringify(window.params)), '{"city":null,"find":null}');

    // Rows that load: the first try fails, and what's loaded stays until the rows are others.
    const rows = (from) => Array.from({ length: 4 }, (_, i) => [`Row ${from + i}`, from + i]);
    const more = { title: "Rows", layout: "grid", datasets: {}, params: { q: null }, panels: [
      { id: "q", type: "filter", title: "Find", data: { kind: "search" } },
      { id: "rows", type: "table", title: "Rows", export: true, data: { columns: ["Name", "N"], rows: rows(1), more: true, total: 10, match: { q: "Name" } } },
    ] };
    await page.evaluate((data) => window.open(data), more);
    const count = () => page.locator("tbody tr").count();
    await page.getByText("The first 4 of 10 rows.").waitFor();
    await page.getByRole("button", { name: "Load more" }).click();
    assert.equal(await page.getByRole("button", { name: "Loading…" }).isDisabled(), true);
    await page.evaluate(() => window.loads.shift().reject(new Error("no")));
    await page.getByText("More rows couldn’t be loaded.").waitFor();
    await page.getByRole("button", { name: "Try again" }).click();
    assert.deepEqual(await page.evaluate(() => { const { request } = window.loads[0]; return [request.panelId, request.from, request.params]; }), ["rows", 4, { q: null }]);
    await page.evaluate((rows) => window.loads.shift().resolve({ rows, more: true }), rows(5));
    await page.getByText("The first 8 of 10 rows.").waitFor();
    assert.equal(await count(), 8);
    await page.getByRole("button", { name: "Load more" }).click();
    await page.evaluate((rows) => window.loads.shift().resolve({ rows: rows.slice(0, 2) }), rows(9));
    await page.getByText("The first").waitFor({ state: "detached" });
    assert.equal(await count(), 10);
    await page.getByRole("button", { name: "Export" }).click();
    await page.getByRole("button", { name: "Preparing the file…" }).waitFor();
    assert.deepEqual(await page.evaluate(() => { const { request } = window.files[0]; return [request.title, request.data.rows.length]; }), ["Rows", 10]);
    await page.evaluate(() => window.files.shift().reject(new Error("no")));
    await page.getByRole("alert").getByText("The file couldn’t be made.").waitFor();
    await page.getByRole("button", { name: "Export" }).click();
    await page.evaluate(() => window.files.shift().resolve());
    await page.getByRole("alert").waitFor({ state: "detached" });
    // They stay when the app draws the same again, also with a filter on, and go with another value of it.
    await page.getByRole("searchbox").fill("Row");
    await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 4);
    await page.getByRole("button", { name: "Load more" }).click();
    await page.evaluate(() => window.again());
    await page.evaluate((rows) => window.loads.shift().resolve({ rows, more: true }), rows(5));
    await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 8);
    await page.evaluate(() => window.again());
    await page.waitForTimeout(100);
    assert.equal(await count(), 8);
    await page.getByRole("searchbox").fill("Ro");
    await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 4);
    await page.getByRole("searchbox").fill("Row 2");
    await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 1);

    // A query's answer that took too long is asked for again, and one that may not be seen isn't.
    const live = { title: "Live", layout: "grid", datasets: {}, params: {}, panels: [
      { id: "slow", type: "metric", title: "Slow", query: { source: "x", lang: "sql", text: "select 1" } },
      { id: "denied", type: "metric", title: "Denied", query: { source: "x", lang: "sql", text: "select 1" } },
    ] };
    await page.evaluate((data) => window.open(data), live);
    await page.waitForFunction(() => window.queries.length === 1);
    await page.evaluate(() => window.queries.shift().resolve({ slow: { state: { status: "slow" } }, denied: { state: { status: "denied" } } }));
    assert.equal(await panel("Denied").getByRole("button").count(), 0);
    await panel("Slow").getByRole("button", { name: "Retry" }).click();
    await page.waitForFunction(() => window.queries.length === 1);
    await page.evaluate(() => window.queries.shift().resolve({ slow: { value: 7 }, denied: { state: { status: "denied" } } }));
    await panel("Slow").getByText("7", { exact: true }).waitFor();
    // With nobody to ask, there's nothing to click.
    await page.evaluate((data) => window.open(data, { ask: undefined }), example);
    await page.getByText("Explain the autumn").waitFor({ state: "detached" });
    assert.equal(await page.locator("[data-asks]").count(), 0);

    // A finger's first tap says what's there, and the second asks. Nothing is wider than a phone.
    const phone = await start({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
    await phone.evaluate((data) => window.open(data), example);
    const steps = panel("From a visit to an order", phone).locator(".or-chart-hits path");
    await steps.nth(2).tap();
    await panel("From a visit to an order", phone).locator(".or-chart-tip em").waitFor();
    assert.deepEqual(await asked(phone), []);
    await steps.nth(1).tap();
    assert.deepEqual(await asked(phone), []);
    await steps.nth(1).tap();
    assert.match((await asked(phone))[0].text, /Looked at a coffee/);
    assert.ok((await phone.evaluate(() => document.documentElement.scrollWidth)) <= 360);
    // No label goes past the side of its chart.
    const cut = await phone.locator(".or-plot-svg text").evaluateAll((all) => all.flatMap((el) => {
      const [a, b] = [el.getBoundingClientRect(), el.ownerSVGElement.getBoundingClientRect()];
      return a.left < b.left - 2 || a.right > b.right + 2 ? [`${el.closest(".or-panel").querySelector("h3").textContent}: ${el.textContent}`] : [];
    }));
    assert.deepEqual(cut, []);
    await phone.close();
    assert.deepEqual(errors, []);
    console.log("Panels: every chart, questions, filters, more rows and files passed");
  } finally {
    await page.close();
  }
}

import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { build } from "esbuild";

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
  await chartTest(browser);
  await rangeTest(browser);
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

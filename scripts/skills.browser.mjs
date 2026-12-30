// The pages the skills hand out (the quiz's, the motion's, the design system's) and the dashboard's that one shows, in
// Chrome under the policy the spec gives a page. The dashboard's preview too, from disk.
//   node scripts/skills.browser.mjs

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { example } from "./skills.mjs";

const tmp = mkdtempSync(join(tmpdir(), "open-relics-pages-"));
for (const type of ["quiz", "motion", "design-system"]) example(type, join(tmp, type));
example("dashboard", join(tmp, "dashboard"), 1);
const TYPES = { ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".vtt": "text/vtt", ".css": "text/css", ".md": "text/markdown", ".csv": "text/csv" };
const server = createServer((request, response) => {
  const path = new URL(request.url, "http://x").pathname, [, type] = path.split("/"), file = join(tmp, path);
  const own = `http://${request.headers.host}/${type}/`;
  if (!existsSync(file) || !extname(file)) return response.writeHead(404, { "access-control-allow-origin": "*" }).end();
  response.writeHead(200, {
    "content-type": TYPES[extname(file)],
    "access-control-allow-origin": "*",
    "content-security-policy": `sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' ${own}; style-src 'unsafe-inline' ${own}; font-src ${own} data:; img-src ${own} data: blob:; media-src ${own} data: blob:; connect-src ${own}; frame-src ${own}; form-action 'none'; base-uri 'none'`,
  });
  response.end(readFileSync(file));
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }), headless: true });
const errors = [];

// The page of a package. With rows, the host in it keeps them: { "answers/ana": … }. first: what a host runs before it.
async function open(type, rows, first) {
  const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
  page.on("pageerror", (e) => errors.push(`${type}: ${e.message}`));
  if (first) await page.addInitScript(first);
  if (rows)
    await page.addInitScript((given) => {
      window.rows = given;
      const doc = (path) => ({ get: async () => ({ exists: path in window.rows, data: () => window.rows[path] }), set: async (v) => void (window.rows[path] = JSON.parse(JSON.stringify(v))) });
      window.relic = { use: async (name) => ({ db: { doc }, user: { me: async () => ({ id: "ana", name: "Ana" }) } })[name] ?? null };
    }, rows);
  await page.goto(`http://127.0.0.1:${server.address().port}/${type}/index.html`);
  return { page, press: (name) => page.getByRole("button", { name, exact: true }).click(), sees: (words) => page.getByText(words, { exact: true }).waitFor({ timeout: 5000 }) };
}

try {
  {
    const { page, press, sees } = await open("quiz", {});
    await press("Start");
    await press("It slows the yeast and tightens the gluten");
    await sees("✓ Right");
    await sees("From: Class notes, page 2");
    await press("Next");
    await press("True");
    await sees("✗ The answer is: False");
    await press("Next");
    assert.ok(await page.getByRole("button", { name: "Check" }).isDisabled());
    await press("A very hot oven");
    await press("Steam in the first ten minutes");
    await press("Check");
    await sees("✓ Right");
    await press("Next");
    await page.getByRole("textbox").fill(" AUTOLYSE ");
    await page.getByRole("textbox").press("Enter");
    await sees("✓ Right");
    await press("See the score");
    await sees("3 of 4 right");
    await sees("✓ That's a pass.");
    await press("Go through the cards");
    for (const how of ["Knew it", "Not yet"]) {
      await press("Turn it over");
      await press(how);
    }
    await sees("You knew 1 of 2");
    assert.deepEqual(await page.evaluate(() => window.rows), {
      "answers/ana": {
        answers: { salt: { given: 2, right: true }, window: { given: true, right: false }, crust: { given: [0, 2], right: true }, rest: { given: "AUTOLYSE", right: true } },
        score: 3,
      },
      "cards/ana": { got: ["crumb"], missed: ["proof"] },
    });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.close();
  }
  {
    // Someone who left after the first question goes on at the second. One with no host starts, and nothing's kept.
    const back = await open("quiz", { "answers/ana": { answers: { salt: { given: 2, right: true }, gone: { given: 1, right: true } } } });
    await back.press("Go on at question 2");
    await back.sees("Question 2 of 4");
    const alone = await open("quiz");
    await alone.press("Start");
    await alone.press("It feeds the yeast");
    await alone.sees("✗ The answer is: It slows the yeast and tightens the gluten");
  }
  {
    const { page, press, sees } = await open("motion");
    const look = (scene, what, rule) => page.evaluate(([i, q, r]) => { const x = document.querySelectorAll("#scenes > div")[i]; return [x.style.visibility, getComputedStyle(x.shadowRoot.querySelector(q))[r]]; }, [scene, what, rule]);
    const to = (second) => page.evaluate((s) => { const bar = document.getElementById("at"); bar.value = s; bar.dispatchEvent(new Event("input")); }, second);
    // The still at poster, and nothing moves by itself.
    await sees("0:00 / 0:08");
    assert.deepEqual(await look(1, ".words", "opacity"), ["visible", "1"]);
    await page.waitForTimeout(400);
    await sees("0:00 / 0:08");
    await press("Play");
    await sees("Yeast eats the sugar in flour and breathes out gas.");
    await sees("0:01 / 0:08");
    await press("Pause");
    // Any moment, forward and back.
    await to(2.25);
    assert.deepEqual(await look(0, ".words", "opacity").then(([v, o]) => [v, Number(o) > 0.3 && Number(o) < 0.95]), ["visible", true]);
    await to(8);
    assert.deepEqual(await look(1, ".dough", "transform"), ["visible", "matrix(1, 0, 0, 1, 0, 0)"]);
    await to(4);
    assert.deepEqual(await look(1, ".dough", "transform"), ["visible", "matrix(0.7, 0, 0, 0.45, 0, 0)"]);
    assert.equal((await look(0, ".words", "opacity"))[0], "hidden");
    await sees("Gluten holds the gas in, so the dough grows.");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  }
  {
    const { page, press, sees } = await open("design-system");
    const swatch = page.locator(".look").first(), button = page.frameLocator('iframe[title="Button"]').getByText("Buy ticket");
    const has = async (what, rule, value) => { await what.waitFor(); for (let i = 0; i < 40 && (await what.evaluate((x, r) => getComputedStyle(x)[r], rule)) !== value; i++) await page.waitForTimeout(50); assert.equal(await what.evaluate((x, r) => getComputedStyle(x)[r], rule), value); };
    await sees("Harbor is a small ferry line. Its screens are read on a windy pier, by someone with a bag in one hand.");
    await sees("#f5f7f4");
    await sees("Behind everything.");
    // What docs are drawn in is told by the names of these values, and not as more of them.
    await sees("color.on-accent");
    await has(button, "backgroundColor", "rgb(31, 111, 92)");
    // Another theme: in the tokens, in what's said of them, and in the components' frames.
    await press("Dark");
    await sees("#e6ece9");
    await has(swatch, "backgroundColor", "rgb(20, 26, 24)");
    await has(button, "backgroundColor", "rgb(79, 179, 154)");
    // What's picked stays when the host's theme changes, and a frame is as tall as what's in it.
    await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
    await has(swatch, "backgroundColor", "rgb(20, 26, 24)");
    await page.waitForFunction(() => document.querySelector('iframe[title="Button"]').style.height === "76px", null, { timeout: 5000 });
    await sees("Name what happens: \"Buy ticket\", not \"Continue\".");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    // Until then it's the host's.
    const other = await open("design-system");
    await other.sees("#f5f7f4");
    await other.page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
    await other.sees("#e6ece9");
  }
  {
    // A host's dash that says what it's told to.
    const dash = () => {
      const draws = [], all = () => draws.forEach(([name, fn]) => document.querySelectorAll(`[data-draw="${name}"]`).forEach((x) => fn(x)));
      let params = { class: "all" }, now = { status: "loading", data: [] };
      window.dash = { data: () => now, draw: (name, fn) => { draws.push([name, fn]); all(); }, params: () => ({ ...params }), setParams: (v) => { params = { ...params, ...v }; all(); } };
      window.tell = (next) => { now = next; all(); };
    };
    const { page, sees } = await open("dashboard", null, dash), cells = () => page.locator("td").allTextContents();
    await sees("Loading…");
    await page.evaluate(() => window.tell({ status: "error", data: [], message: "The booking desk didn't answer." }));
    await sees("The booking desk didn't answer.");
    const [names, ...lines] = readFileSync(join(tmp, "dashboard/data/bookings.csv"), "utf8").trim().split("\n").map((l) => l.split(","));
    await page.evaluate((data) => window.tell({ status: "ok", data }), lines.map((l) => Object.fromEntries(names.map((n, i) => [n, l[i]]))));
    assert.deepEqual(await cells(), ["0", "0", "20", "3", "5", "14", "9", "17", "0"]);
    await page.getByLabel("Class").selectOption("Pastry");
    assert.deepEqual(await cells(), ["0", "0", "8", "0", "0", "3", "0", "5", "0"]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await (await open("dashboard")).sees("Open this in an app that opens relics to see the numbers.");
  }
  {
    // The same page with the skill's stand-in for a host.
    const made = join(tmp, "look.html"), script = fileURLToPath(new URL("../skills/open-relics-dashboard/scripts/dash-preview.mjs", import.meta.url));
    const said = spawnSync(process.execPath, [script, join(tmp, "dashboard"), made], { encoding: "utf8" }), at = said.stdout.split("\n")[0];
    assert.equal(said.status, 0, said.stderr);
    const page = await browser.newPage({ viewport: { width: 390, height: 780 } }), cells = () => page.locator("td").allTextContents();
    page.on("pageerror", (e) => errors.push(`preview: ${e.message}`));
    await page.goto(`${at}?dark&class=Bread`);
    await page.getByText("20", { exact: true }).waitFor({ state: "detached" });
    await page.locator("td").first().waitFor();
    assert.deepEqual(await cells(), ["0", "0", "12", "3", "5", "11", "9", "12", "0"]);
    assert.deepEqual(await page.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).color, document.getElementById("class").value]), ["dark", "rgb(231, 236, 243)", "Bread"]);
    await page.getByLabel("Class").selectOption("Pastry");
    await page.getByText("11", { exact: true }).waitFor({ state: "detached" });
    assert.deepEqual(await cells(), ["0", "0", "8", "0", "0", "3", "0", "5", "0"]);
    assert.equal(await page.evaluate(() => { try { return typeof localStorage; } catch (e) { return e.name; } }), "SecurityError");
    await page.goto(`${at}?error`);
    await page.getByText("Its source didn't answer.").waitFor();
    await page.goto(`${at}?loading`);
    await page.getByText("Loading…").waitFor();
  }
  assert.deepEqual(errors, []);
  console.log("The skills' pages passed");
} finally {
  await browser.close();
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}

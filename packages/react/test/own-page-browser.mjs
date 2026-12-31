// The editors that have a page of their own (editor/standalone/), as an app opens them that has a frame of its own for them, or
// no React: in that page, with what the app says of it. What's changed in one, the page keeps.
import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { alone, APP, beside, drag, LINE_END, rowsOf } from "./editor-app.mjs";

const engine = fileURLToPath(import.meta.resolve("@open-relics/formulas/engine.wasm"));
const bundled = async (kind) => {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL("./", import.meta.url)),
      contents: `
        import "@open-relics/react/editor/standalone/${kind}.css";
        import { mergeRow, openEditor, Refused } from "@open-relics/react/editor/standalone/${kind}";
        const app = (window.app = { changes: [], places: [], full: [], opened: [], pictures: [], saves: [], words: [], assets: {} });
        const merged = (rows, changes) => {
          const out = { ...rows };
          for (const [path, change] of Object.entries(changes)) {
            const row = mergeRow(out[path], change);
            if (row === undefined) delete out[path];
            else out[path] = row;
          }
          return out;
        };
        const host = () => ({ rows: app.rows, assetUrl: (path) => app.assets[path], openLink: (url) => app.opened.push(url) });
        const onChange = (files, change) => {
          app.changes.push(change);
          if (app.refuses) throw new Refused(app.refuses);
          app.files = files;
          if (!app.rows) return;
          app.rows = merged(app.rows, change.rows);
          return { files, rows: app.rows };
        };
        const says = {
          user: "Ana",
          engineUrl: "/engine.wasm",
          onPlace: (at) => app.places.push(at),
          onFull: (on) => app.full.push(on),
          onSave: async (file) => app.saves.push([file.name, await file.text()]),
          async onPicture(picture) {
            app.pictures.push([picture.type, picture.size]);
            if (app.full_) throw new Error(app.full_);
            const path = "kept/" + app.pictures.length + ".png";
            app.assets[path] = URL.createObjectURL(picture);
            return path;
          },
        };
        // \`reads\`: nobody can change it. \`names\`: where its files are, by what names them. \`people\`: who there is.
        window.start = async ({ files, rows, reads, names, people, sheet, ...props }) => {
          Object.assign(app, { files, rows });
          app.editor = await openEditor({
            ...says,
            ...props,
            files,
            host: host(),
            ...(reads ? {} : { onChange }),
            ...(names ? { url: (ref) => names[ref] } : {}),
            ...((sheet || people) && { sheet: { ...sheet, ...(people && { people: async (words) => (app.words.push(words), people.filter((p) => p.name.toLowerCase().includes(words.toLowerCase()))) }) } }),
          });
        };
        app.edits = () => app.editor.update({ onChange });
        // What somebody else changed.
        app.theirs = (more, rows) => {
          app.files = { ...app.files, ...more };
          if (rows) app.rows = merged(app.rows, rows);
          app.editor.update({ files: app.files, ...(rows && { host: host() }) });
        };`,
    },
    outdir: "out",
    bundle: true,
    write: false,
    format: "esm",
  });
  const text = (ending) => outputFiles.find(({ path }) => path.endsWith(ending)).text;
  return { script: text(".js"), css: text(".css") };
};

/** -> `open(name, kind, props, page)`: `props` as the script above has them. */
async function ownPages(browser) {
  const kinds = ["whiteboard", "slides", "sheet"];
  const pages = Object.fromEntries(await Promise.all(kinds.map(async (kind) => [kind, await bundled(kind)])));
  async function open(name, kind, props, { width = 1200, height = 800, allowed = /^$/, ...context } = {}) {
    const offline = browser.browserType().name() === "chromium";
    const page = await browser.newPage({ offline, viewport: { width, height }, ...context });
    page.setDefaultTimeout(Number(process.env.WAIT ?? 8000));
    const wrong = [];
    page.on("pageerror", (e) => wrong.push(e.stack));
    page.on("console", (m) => m.type() === "error" && !allowed.test(m.text()) && wrong.push(m.text()));
    page.on("request", (r) => /^(data|blob):|^http:\/\/relic\.test\//.test(r.url()) || wrong.push(r.url()));
    await page.route(`${APP}**`, (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/app.js") return route.fulfill({ contentType: "text/javascript", body: pages[kind].script });
      if (pathname === "/engine.wasm") return route.fulfill({ contentType: "application/wasm", path: engine });
      if (pathname !== "/") return route.fulfill({ status: 404, body: "" });
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html lang="en"><meta charset="utf-8"><link rel="icon" href="data:,">
          <meta name="viewport" content="width=device-width"><style>${pages[kind].css}</style><script type="module" src="/app.js"></script>`,
      });
    });
    open.pages.push({ name, page, wrong });
    await page.goto(APP);
    await page.waitForFunction(() => window.start);
    await page.evaluate((props) => window.start(props), props);
    const me = {
      page,
      wrong,
      now: () => page.evaluate(() => window.app.files),
      app: (of) => page.evaluate((of) => window.app[of], of),
      update: (props) => page.evaluate((props) => window.app.editor.update(props), props),
      theirs: (files, rows) => page.evaluate(([files, rows]) => window.app.theirs(files, rows), [files, rows]),
      async until(check, what) {
        const by = Date.now() + Number(process.env.WAIT ?? 5000);
        for (;;) {
          try {
            return await check(await me.now());
          } catch (e) {
            if (Date.now() > by) {
              e.message = `${name}: ${what}. ${e.message}`;
              throw e;
            }
            await page.waitForTimeout(30);
          }
        }
      },
      undo: () => page.keyboard.press("ControlOrMeta+z"),
      async done() {
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `own-${name}.png`) });
        assert.deepEqual(wrong, [], name);
        await page.close();
      },
    };
    return me;
  }
  open.pages = [];
  return open;
}

const flow = {
  "board.json": '{"v": 1, "title":"Flow",  "order": ["a", "b", "r"]}\n',
  "rows.json": `{
  "board/pages": { "pages": { "p1": { "name": "Shop", "at": 1 }, "p2": { "name": "Returns", "at": 2 } } },
  "elements/a": {"type":"shape", "x":0, "y":0, "w":220, "h":120, "text":"Cart", "later":[1,  2]},
  "elements/b": { "type": "shape", "x": 440, "y": 0, "w": 220, "h": 120, "text": "Pay" },
  "elements/r": { "type": "arrow", "from": "a", "to": "b" },
  "elements/c": { "type": "shape", "page": "p2", "x": 0, "y": 0, "w": 220, "h": 120, "text": "Back" }
}
`,
};
const dot = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

export async function ownPageTest(browser) {
  const open = await ownPages(browser);
  const boardOf = (on) => ({
    drawn: () => on.page.locator("#stage [data-id]").evaluateAll((all) => all.map((g) => g.dataset.id).sort().join()),
    isAt: (name) => on.page.getByRole("button", { name: `Page: ${name}`, exact: true }).waitFor(),
    el: (id) => on.page.locator(`[data-id="${id}"]`),
  });

  // Opened at an element, told of what the app has by then, and closed.
  async function board() {
    const on = await open("board", "whiteboard", { files: flow, at: "c" });
    const { page, until, update, theirs, app } = on;
    const { drawn, isAt, el } = boardOf(on);
    await isAt("Returns");
    assert.equal(await drawn(), "c");
    // The app sends somebody to a page, and hears of one that they go to.
    await update({ at: "p1" });
    await isAt("Shop");
    assert.equal(await drawn(), "a,b,r");
    assert.deepEqual(await app("places"), ["p2"]);
    await page.locator("#pages").click();
    await page.getByRole("menuitemradio", { name: "Returns" }).click();
    await isAt("Returns");
    await until(async () => assert.deepEqual(await app("places"), ["p2", "p2"]), "Told where they went");
    await update({ at: "p1" });

    await drag(page, el("a"), [0, 100]);
    await until((now) => {
      assert.equal(rowsOf(now)["elements/a"].y, 100);
      // The rest of it is as it was written.
      assert.match(now["rows.json"], /"elements\/a": \{"type":"shape", "x":0, "y":100, .*"later":\[1, {2}2\]\},\n/);
      assert.equal(now["board.json"], flow["board.json"]);
    }, "Moved");
    const { "rows.json": moved } = await on.now();
    await theirs({ "rows.json": moved.replace('"Pay"', '"Paid?"') });
    await page.getByText("Paid?").waitFor();
    await on.undo();
    await until((now) => assert.equal(now["rows.json"], flow["rows.json"].replace('"Pay"', '"Paid?"')), "Only ours is undone");

    await update({ theme: "dark" });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
    await page.evaluate(() => window.app.editor.say("Saved for later"));
    await page.getByText("Saved for later").waitFor();
    await on.done();
  }
  await beside(open, [board]);
}

await alone(import.meta.url, ownPageTest);

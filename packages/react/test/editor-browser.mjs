// The editors, used by hand in Chrome: a change is in the files as it's made, and what wasn't changed is as it was written.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const APP = "http://relic.test/";
const mac = process.platform === "darwin";
const LINE_END = mac ? "Meta+ArrowRight" : "End";
const styles = readFileSync(new URL("../src/readers.css", import.meta.url), "utf8");
const dot = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

// Each laid out in a way of its own, with some in them that an editor doesn't know.
const board = {
  "board.json": '{"v": 1, "title":"Flow",  "order": ["sec", "cart", "pay", "a1"], "later": {"kept":  1}}\n',
  "rows.json": `{
  "elements/sec": { "type": "container", "x": -40, "y": -60, "w": 760, "h": 300, "text": "Checkout" },
  "elements/cart": {"type":"shape", "x":0, "y":0, "w":220, "h":120, "text":"Cart", "later":[1,  2]},
  "elements/pay": { "type": "shape", "kind": "diamond", "x": 440, "y": 0, "w": 220, "h": 120, "text": "Pay?" },
  "elements/a1": { "type": "arrow", "from": "cart", "to": "pay", "label": "continue" },
  "elements/odd": { "type": "hologram", "x": 440, "y": 300, "spin":  3 },
  "other/row": { "kept":   true }
}
`,
  "readme.txt": "Kept",
};
const deck = {
  "deck.json": '{\n\t"title": "Plan",\n\t"order": ["cover", "bets"],\n\t"later": [1,  2]\n}\n',
  "deck.css": "h1, h2, p, li { font-family: Arial; margin: 20px 90px } section { counter-increment: page }",
  "slides/cover.html": `<section id='cover' data-later="1">
  <H1 class=big>Q3   plan</H1>
  <x-embed title="Clock"><style>h1 { display: none }</style><aside>Not said</aside></x-embed>
  <p>Three bets, <em>one</em> quarter &amp; a bit.
  <p>By Ana&nbsp;B
  <!-- kept --><aside>Say it   slowly.</aside>
</section>
`,
  "slides/bets.html": `<section id="bets">
  <h2>The bets</h2>
  <ul><li>One</li><li class="fragment">Two</li></ul>
  <aside>Each click shows one.</aside>
</section>
`,
  "slides/z10.html": '<section id="z10"><h2>Ten</h2></section>\n',
  "slides/z9.html": '<section id="z9"><h2>Nine</h2></section>\n',
};
// What it would take for a slide to run something, load something, or take the frame somewhere.
const run = "window.ran=1;parent.ran=1";
const gone = "http://gone.test/";
const hostile = {
  "deck.json": JSON.stringify({ title: "x", faces: { f: { family: "F", files: [{ src: `${gone}f.woff2` }] } } }),
  "deck.css": `@import url(${gone}a.css); section { background: url(${gone}b.png) } :host { display: none !important }
    </style><script>${run}</script>`,
  "slides/a.html": `<section id="a" onclick="${run}" onfocus="${run}" tabindex="0" autofocus>
    <meta http-equiv="refresh" content="0;url=${gone}"><base href="${gone}"><link rel="stylesheet" href="${gone}c.css">
    <h1 onpointerdown="${run}">Press <img src="x" onerror="${run}"> here</h1>
    <img src="${gone}d.png" srcset="${gone}e.png 2x"><script>${run}</script><script src="${gone}s.js"></script>
    <iframe srcdoc="<script>${run}</script>"></iframe><video src="${gone}v.mp4" autoplay></video>
    <svg width="400" height="90"><a href="${gone}"><text y="40" font-size="40">Drawn</text></a><script>${run}</script>
      <image href="${gone}g.png"/><use href="${gone}u.svg#a"/><animate onbegin="${run}" attributeName="x" dur="1s"/></svg>
    <p><a href="javascript:${run}">Script</a> <a href="${gone}" target="_top">Away</a></p>
    <form action="${gone}"><button>Send</button></form>
    <details open ontoggle="${run}"><summary>More</summary></details>
    <x-embed title="Live"><script>${run}</script><style>* { display: none }</style></x-embed>
    <x-icon name="</svg><img src=x onerror=${run}>"></x-icon>
    <style>h1 { background: url(${gone}h.png) } :host { opacity: 0 }</style></section>`,
};

const coded = (files) =>
  Object.fromEntries(Object.entries(files).map(([path, value]) => [path, Buffer.from(value).toString("base64")]));
const rowsOf = (files) => JSON.parse(files["rows.json"]);
/** The lines of `now` that `was` doesn't have, and the other way. */
function lines(was = "", now = "") {
  const [a, b] = [was.split("\n"), now.split("\n")];
  return { out: a.filter((line) => !b.includes(line)), in: b.filter((line) => !a.includes(line)) };
}
function validate(files) {
  const dir = mkdtempSync(join(tmpdir(), "open-relics-edited-"));
  try {
    for (const [path, value] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      const data = /^data:[^,]*;base64,(.*)$/s.exec(value);
      writeFileSync(join(dir, path), data ? Buffer.from(data[1], "base64") : value);
    }
    const script = fileURLToPath(new URL("../../../scripts/validate.mjs", import.meta.url));
    execFileSync(process.execPath, [script, dir], { stdio: "pipe" });
  } catch (e) {
    assert.fail(`The files it made aren't valid: ${e.stdout}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function editorTest(browser) {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL("./", import.meta.url)),
      loader: "jsx",
      contents: `
        import { StrictMode, useState } from "react";
        import { createRoot } from "react-dom/client";
        import { decodeFiles, encodeFiles, RelicView } from "@open-relics/react";
        import { RelicEditor } from "@open-relics/react/editor";
        // One that keeps rows in a database merges changes in, as the spec has it.
        function merged(row, set) {
          const out = { ...row };
          for (const [key, value] of Object.entries(set)) {
            if (value?.__delete__) delete out[key];
            else out[key] = value && typeof value === "object" && !Array.isArray(value) ? merged(out[key], value) : value;
          }
          return out;
        }
        const kept = (rows, changes) => {
          const out = { ...rows };
          for (const [path, change] of Object.entries(changes)) {
            if (!change) delete out[path];
            else out[path] = "put" in change ? change.put : merged(out[path], change.set);
          }
          return out;
        };
        function App({ given, assetUrl, props }) {
          const [files, set] = useState(given);
          const [rows, setRows] = useState(props.rows);
          const [reading, read] = useState(false);
          Object.assign(app, { files, set, rows, setRows, read, encodeFiles });
          const host = { assetUrl, rows, openLink: (url) => app.opened.push(url) };
          if (reading) return <RelicView files={files} host={host} />;
          return <RelicEditor files={files} host={host} user="Ana" theme={props.theme}
            frameUrl={props.framed ? (name) => "/" + name : undefined}
            onChange={(files, change) => {
              app.changes.push(change);
              if (rows) setRows((rows) => kept(rows, change.rows));
              if (props.late) setTimeout(set, props.late, files);
              else set(files);
            }} />;
        }
        // One that saves to a server, as the README has it: what it shows is what's saved.
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const server = {
          version: 1,
          async save(files, version) {
            await wait(100);
            if (version !== server.version) return { saved: false };
            app.saves++;
            server.now(files);
            return { saved: true, version: server.version };
          },
          async load() {
            await wait(30);
            return { files: app.files, version: server.version };
          },
          now(files) {
            app.files = files;
            server.version++;
          },
        };
        function Saved({ loaded }) {
          const [relic, setRelic] = useState(loaded);
          return <RelicEditor files={relic.files} onChange={async (files) => {
            const answer = await server.save(files, relic.version);
            setRelic(answer.saved ? { files, version: answer.version } : await server.load());
          }} />;
        }
        let root;
        window.app = { changes: [], opened: [], saves: 0 };
        window.show = (all, props = {}) => {
          const { files, assetUrl } = decodeFiles(all);
          root = createRoot(document.getElementById("app"));
          if (props.server) Object.assign(app, { files, set: server.now });
          root.render(<StrictMode>{props.server
            ? <Saved loaded={{ files, version: 1 }} />
            : <App given={files} assetUrl={assetUrl} props={props} />}</StrictMode>);
        };
        window.hide = () => root.unmount();`,
    },
    outdir: "out",
    bundle: true,
    write: false,
    jsx: "automatic",
    format: "esm",
    define: { "process.env.NODE_ENV": '"development"' },
  });
  const script = outputFiles[0].text;
  const editors = Object.fromEntries(
    await Promise.all(
      ["whiteboard", "slides"].map(async (name) => [
        `/${name}`,
        (await import(`@open-relics/react/editor/${name}`)).default,
      ]),
    ),
  );

  // `allowed`: errors that it's right for the console to have.
  async function open(name, files, props = {}, { width = 1200, height = 700, csp, allowed = /^$/, ...context } = {}) {
    const page = await browser.newPage({ offline: true, viewport: { width, height }, ...context });
    page.setDefaultTimeout(8000);
    const wrong = [];
    page.on("pageerror", (e) => wrong.push(e.stack));
    page.on("console", (m) => m.type() === "error" && !allowed.test(m.text()) && wrong.push(m.text()));
    page.on("request", (r) => /^(data|blob):|^http:\/\/relic\.test\//.test(r.url()) || wrong.push(r.url()));
    page.on("dialog", (d) => wrong.push(`A dialog: ${d.message()}`) && void d.dismiss());
    page.on("popup", (p) => wrong.push(`A window: ${p.url()}`));
    // A page of its own address, as an app has: at about:blank, Chrome 159 quits on a frame that has no origin.
    await page.route(`${APP}**`, (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/app.js") return route.fulfill({ contentType: "text/javascript", body: script });
      if (editors[pathname]) return route.fulfill({ contentType: "text/html", body: editors[pathname] });
      if (pathname !== "/") return route.fulfill({ status: 404, body: "" });
      return route.fulfill({
        contentType: "text/html",
        headers: csp ? { "content-security-policy": csp } : {},
        body: `<!doctype html><html lang="en"><meta charset="utf-8"><link rel="icon" href="data:,">
          <meta name="viewport" content="width=device-width"><style>body { margin: 0; --rule: #ccc } .or-editor { height: 100vh }
          ${styles}</style><div id="app"></div><script type="module" src="/app.js"></script>`,
      });
    });
    await page.goto(APP);
    await page.waitForFunction(() => window.show);
    await page.evaluate(([files, props]) => window.show(files, props), [coded(files), props]);
    const me = {
      page,
      frame: page.frameLocator(".or-editor iframe"),
      now: () => page.evaluate(() => ({ ...window.app.files })),
      // What it changes is right, once it's had a moment for that.
      async until(check, what) {
        const by = Date.now() + 5000;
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
      undo: async (times = 1) => {
        for (let i = 0; i < times; i++) await page.keyboard.press("ControlOrMeta+z");
      },
      async done() {
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `editor-${name}.png`) });
        assert.deepEqual(wrong, [], name);
        await page.close();
      },
    };
    return me;
  }
  const first = async (on) => {
    await on.frame.locator('[data-id="cart"], #strip .th').first().waitFor();
    return on.now();
  };
  async function drag(page, what, [dx, dy]) {
    const box = await what.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await what.hover();
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
    await page.mouse.move(x + dx, y + dy, { steps: 4 });
    await page.mouse.up();
  }

  async function boards() {
    const on = await open("board", board);
    const { page, frame, until, undo } = on;
    const was = await first(on);
    const cart = frame.locator('[data-id="cart"]');

    // One that's moved is one line of the file, with what wasn't changed in it as it was written.
    await drag(page, cart, [0, 120]);
    await until((now) => {
      const { out, in: new_ } = lines(was["rows.json"], now["rows.json"]);
      assert.equal(out.length, 1);
      assert.match(new_[0], /^ {2}"elements\/cart": \{"type":"shape", "x":0, "y":\d+, .*"later":\[1, {2}2\]\},$/);
      assert.equal(now["board.json"], was["board.json"]);
    }, "Moved");
    await undo();
    await until((now) => assert.deepEqual(now, was), "Undone");

    await frame.locator('[data-id="pay"]').dblclick();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Paid?");
    await page.keyboard.press("Escape");
    await until((now) => assert.equal(rowsOf(now)["elements/pay"].text, "Paid?"), "Typed");

    await page.keyboard.press("Escape");
    await page.keyboard.press("n");
    // Chrome 159 doesn't give a frame of its own the pointer in the last 90 pixels of a page that Playwright sized.
    await frame.locator("#board").click({ position: { x: 300, y: 540 } });
    await page.keyboard.type("Ask <b>Bo</b>");
    await page.keyboard.press("Escape");
    const made = await until((now) => {
      const [path, note] = Object.entries(rowsOf(now)).find(([, row]) => row.type === "note");
      assert.deepEqual([note.text, note.author], ["Ask <b>Bo</b>", "Ana"]);
      // It's named in the order, and those that weren't stay out of it.
      assert.deepEqual(JSON.parse(now["board.json"]).order, ["sec", "cart", "pay", "a1", path.slice(9)]);
      assert.match(now["board.json"], /"later": \{"kept": {2}1\}\}\n$/);
      return now;
    }, "A note");
    validate(made);
    assert.equal(await frame.locator("b", { hasText: "Bo" }).count(), 0, "What's typed is words, not HTML");
    // The app hears which files and rows changed.
    const [change] = await page.evaluate(() => window.app.changes.slice(-1));
    assert.deepEqual([change.paths, Object.keys(change.rows).length], [["rows.json"], 1]);

    // What somebody else changes shows, and is kept with what's changed here, whichever is undone.
    await page.evaluate(() => {
      const { files } = window.app;
      window.app.set({ ...files, "rows.json": files["rows.json"].replace('"continue"', '"go on"') });
    });
    await frame.getByText("go on").waitFor();
    await undo(9);
    await until(
      (now) => assert.deepEqual(now, { ...was, "rows.json": was["rows.json"].replace("continue", "go on") }),
      "Both",
    );
    await on.done();
  }

  async function pictures() {
    const on = await open("picture", board);
    const { page, frame, until, undo } = on;
    const was = await first(on);
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      frame.getByRole("button", { name: "Picture" }).click(),
    ]);
    await chooser.setFiles({ name: "dot.png", mimeType: "image/png", buffer: dot });
    const now = await until((now) => {
      assert.ok(Object.values(rowsOf(now)).some((row) => row.type === "image"));
      return now;
    }, "A picture");
    const path = Object.keys(now).find((path) => /^_blob\/[0-9a-f]{32}\.png$/.test(path));
    validate(now);
    // As an app writes it to a disk.
    const bytes = await page.evaluate((path) => [...window.app.encodeFiles(window.app.files, [path])[path]], path);
    assert.ok(Buffer.from(bytes).equals(dot));
    await frame.locator('image[href^="data:image/png"]').first().waitFor({ state: "attached" });
    await undo();
    await until((now) => assert.deepEqual(now, was), "The picture's file goes with it");
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await until((again) => assert.deepEqual(again, now), "And comes back");
    // The reader shows it too.
    await page.evaluate(() => window.app.read(true));
    await page
      .locator('image[href^="data:image/png"], img[src^="data:image/png"]')
      .first()
      .waitFor({ state: "attached" });
    await on.done();
  }

  // An app that keeps rows in a database gives them itself, and the files stay as they are.
  async function hosted() {
    const rows = rowsOf(board);
    const on = await open("rows", { "board.json": board["board.json"] }, { rows });
    const { page, frame, until, undo } = on;
    const was = await first(on);
    const kept = () => page.evaluate(() => window.app.rows);
    await frame.locator('[data-id="cart"]').click();
    await page.keyboard.press("ArrowDown");
    await until(async () => assert.ok((await kept())["elements/cart"].y > 0), "Moved");
    const [change] = await page.evaluate(() => window.app.changes);
    assert.deepEqual([change.paths, Object.keys(change.rows)], [[], ["elements/cart"]]);
    assert.deepEqual(Object.keys(change.rows["elements/cart"].set), ["y"]);
    await page.keyboard.press("Delete");
    await until(
      async () =>
        assert.deepEqual(
          Object.keys(await kept()),
          Object.keys(rows).filter((path) => !/cart|a1/.test(path)),
        ),
      "Deleted",
    );
    await undo(2);
    await until(async (now) => assert.deepEqual([now, await kept()], [was, rows]), "Undone");
    await on.done();
  }

  async function slides() {
    const on = await open("slides", deck);
    const { page, frame, until, undo } = on;
    const was = await first(on);
    const words = (text) => frame.locator("#stage .sl").getByText(text).first();
    const cover = "slides/cover.html";

    // The rest of the slide's file stays as it was written: quotes, tags without an end, and what isn't shown.
    await words("Q3 plan").click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.type(" & more");
    await page.keyboard.press("Escape");
    const typed = was[cover].replace("plan</H1>", "plan &amp; more</H1>");
    await until((now) => assert.deepEqual(now, { ...was, [cover]: typed }), "A heading");
    await words("By Ana").click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.type(".");
    await page.keyboard.press("Escape");
    await until(
      (now) =>
        assert.match(
          now[cover],
          /<p>Three bets, <em>one<\/em> quarter &amp; a bit\.\n {2}<p>By Ana&nbsp;B\.\s*<!-- kept --><aside>/,
        ),
      "Tags left open",
    );
    await frame.getByLabel("Speaker notes").fill("Say it <fast>.");
    await until((now) => assert.match(now[cover], /<aside>Say it &lt;fast&gt;\.<\/aside>\n<\/section>\n$/), "Notes");
    await frame.locator("#at").click();
    await undo(9);
    await until((now) => assert.deepEqual(now, was), "Undone");

    // Another item of the list, and the slides themselves.
    await page.keyboard.press("ArrowDown");
    await words("Two").click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.press("Enter");
    await page.keyboard.type("Three");
    await page.keyboard.press("Escape");
    await until(
      (now) =>
        assert.match(now["slides/bets.html"], /<li class="fragment">Two<\/li><li class="fragment">Three<\/li><\/ul>/),
      "A list",
    );
    await frame.getByRole("button", { name: "Add slide" }).click();
    const more = async (name) => {
      await frame.getByRole("button", { name: "Slide", exact: true }).click();
      await frame.getByRole("menuitem", { name }).click();
    };
    await more("Duplicate");
    await more("Move earlier");
    await more("Move earlier");
    const now = await until((now) => {
      const { order } = JSON.parse(now["deck.json"]);
      // Those that weren't named are now, where they were: after the others, 9 before 10.
      assert.equal(order.length, 6);
      assert.deepEqual([order[0], order[2], ...order.slice(4)], ["cover", "bets", "z9", "z10"]);
      assert.match(now["deck.json"], /^\{\n\t"title": "Plan",\n\t"order": \[.*,\n\t"later": \[1, {2}2\]\n\}\n$/s);
      return now;
    }, "Slides");
    validate(now);
    await more("Delete");
    await undo(12);
    await until((now) => assert.deepEqual(now, was), "All of it undone");
    await on.done();
  }

  // Two people in one slide: each one's words are kept, and nobody's typing is cut short.
  async function together(name, props) {
    const on = await open(name, deck, props);
    const { page, frame, until } = on;
    await first(on);
    const change = (from, to) =>
      page.evaluate(
        ([from, to]) => {
          const { files } = window.app;
          window.app.set({ ...files, "slides/cover.html": files["slides/cover.html"].replace(from, to) });
        },
        [from, to],
      );
    await frame.locator("#stage .sl").getByText("Q3 plan").click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.type(", and ", { delay: 30 });
    await change("Three bets", "Four bets");
    await page.keyboard.type("what's next", { delay: 30 });
    await until((now) => {
      assert.match(now["slides/cover.html"], /plan, and what's next<\/H1>/);
      assert.match(now["slides/cover.html"], /<p>Four bets, <em>/);
    }, "Both");
    await page.keyboard.press("Escape");
    await frame.locator("#stage .sl").getByText("Four bets").waitFor();
    if (props.server) {
      // One save at a time, with all that was typed in the meantime.
      const saves = await page.evaluate(() => window.app.saves);
      assert.ok(saves > 1 && saves < 15, `${saves} saves`);
    }
    await on.done();
  }

  async function presented() {
    const on = await open("presented", deck);
    const { page, frame } = on;
    await first(on);
    await frame.getByRole("button", { name: "Present" }).click();
    const at = frame.locator(".show-n");
    await at.getByText("1 / 4").waitFor();
    await page.keyboard.press("ArrowRight");
    await at.getByText("2 / 4").waitFor();
    // A step waits for its click.
    const step = frame.locator(".show-s section .fragment").last();
    assert.equal(await step.evaluate((el) => el.classList.contains("visible")), false);
    await page.keyboard.press("ArrowRight");
    await frame.locator(".show-s section .fragment.visible").last().waitFor();
    await page.keyboard.press("ArrowRight");
    await at.getByText("3 / 4").waitFor();
    await page.keyboard.press("Escape");
    await frame.locator("#at").getByText("3 / 4").waitFor();
    assert.equal(await frame.locator(".show").count(), 0);
    assert.deepEqual(await page.evaluate(() => window.app.changes), []);
    await on.done();
  }

  async function untrusted() {
    // Chrome says so where it stops something.
    const on = await open("untrusted", hostile, {}, { allowed: /violates the following Content Security Policy/ });
    const { page, frame, until } = on;
    await first(on);
    const slide = frame.locator("#stage .sl");
    for (const text of ["Press", "Drawn", "Script", "More", "Live"])
      await slide.getByText(text).first().click({ force: true });
    await slide.getByText("Press").first().click();
    await page.keyboard.type("x");
    await page.keyboard.press("Escape");
    await until(
      (now) => assert.ok(now["slides/a.html"].includes(`onpointerdown="${run}"`)),
      "Its file keeps what it had",
    );
    await page.keyboard.down("ControlOrMeta");
    for (const text of ["Script", "Away"]) await slide.getByText(text).first().click();
    await page.keyboard.up("ControlOrMeta");
    // Only a link to a page is the app's to open.
    assert.deepEqual(await page.evaluate(() => window.app.opened), [gone]);
    await frame.getByRole("button", { name: "Present" }).click();
    await frame.locator(".show section").waitFor();
    await page.mouse.click(300, 200);
    for (const at of page.frames()) assert.equal(await at.evaluate(() => window.ran), undefined, "Something in it ran");
    await on.done();
  }

  async function around() {
    // A marker that isn't one says so, until there's one that is.
    const on = await open("broken", { ...board, "board.json": '{"v": 1,' });
    await on.page.getByRole("alert").getByText("Cannot open board.json.").waitFor();
    await on.page.evaluate((text) => window.app.set({ ...window.app.files, "board.json": text }), board["board.json"]);
    await on.frame.locator('[data-id="cart"]').waitFor();
    // A type that has no editor is shown as it's read.
    await on.page.evaluate(() => window.app.set({ "doc.md": "# Only read" }));
    await on.page.getByRole("heading", { name: "Only read" }).waitFor();
    await on.done();

    // An app whose own policy lets nothing run but its script.
    const csp = `default-src 'none'; script-src ${APP}app.js; style-src 'unsafe-inline'; img-src data:; frame-src ${APP}`;
    const strict = await open("strict", deck, { framed: true }, { csp });
    await first(strict);
    await strict.frame.locator("#stage .sl").getByText("Q3 plan").click();
    await strict.page.keyboard.type("x");
    await strict.until((now) => assert.match(now["slides/cover.html"], /x.*<\/H1>/), "In a frame with an address");
    // The last letters are on their way when it's taken off the page.
    await strict.page.keyboard.type("yz");
    await strict.page.evaluate(() => window.hide());
    await strict.page.waitForFunction(() => {
      const [last] = window.app.changes.slice(-1);
      return last && window.app.changes.length === 3;
    });
    await strict.done();
  }

  async function phone() {
    const small = { width: 390, height: 700, hasTouch: true };
    const on = await open("phone-slides", deck, { theme: "dark" }, small);
    await first(on);
    const inside = async (on) => {
      const over = await on.frame.locator("html").evaluate((el) => [el.scrollWidth, innerWidth]);
      assert.ok(over[0] <= over[1], `Wider than the phone: ${over}`);
      for (const button of await on.frame.locator("#bar button").all()) {
        const { x, width } = await button.boundingBox();
        assert.ok(x >= 0 && x + width <= 390, "A button that's out of sight");
      }
    };
    await inside(on);
    await on.frame.locator("#stage .sl").getByText("Q3 plan").tap();
    await on.page.keyboard.type("x");
    await on.until((now) => assert.match(now["slides/cover.html"], /x.*<\/H1>/), "Typed on a phone");
    await on.done();

    const other = await open("phone-board", board, { theme: "dark" }, small);
    await first(other);
    await inside(other);
    await other.frame.locator('[data-id="cart"]').tap();
    await other.frame.getByRole("toolbar", { name: "Selected" }).waitFor();
    await other.done();
  }

  await Promise.all([boards(), pictures(), hosted(), slides()]);
  await Promise.all([
    together("together", { late: 250 }),
    together("saved", { server: true }),
    presented(),
    untrusted(),
    around(),
    phone(),
  ]);
}

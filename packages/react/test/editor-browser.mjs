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
  // All of it is a link, down the side too.
  "slides/b.html": `<section id="b" style="position: relative"><style>a { position: absolute; inset: 0; font-size: 90px }</style>
    <a href="${gone}">All of it</a><svg viewBox="0 0 9 9" style="position: absolute; inset: 0"><a href="${gone}"><rect width="9" height="9"/></a></svg>
    <map name="m"><area href="${gone}" coords="0,0,999,999"></map></section>`,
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
        import { Activity, StrictMode, useRef, useState } from "react";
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
          const [hidden, setHidden] = useState(false);
          Object.assign(app, { files, set, rows, setRows, read, setHidden, encodeFiles });
          const host = { assetUrl, rows, openLink: (url) => app.opened.push(url) };
          if (reading) return <RelicView files={files} host={host} />;
          return <Activity mode={hidden ? "hidden" : "visible"}><RelicEditor files={files} host={host} user="Ana" theme={props.theme}
            frameUrl={props.framed ? (name) => "/" + name : undefined}
            onChange={(files, change) => {
              app.changes.push(change);
              if (rows) setRows((rows) => kept(rows, change.rows));
              if (props.late) setTimeout(set, props.late, files);
              else set(files);
            }} /></Activity>;
        }
        // One that saves to a server, as the README has it: what it shows is what's saved.
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const server = {
          version: 1,
          bytes: {},
          async save(id, version, paths, written) {
            await wait(100);
            if (version !== server.version) return { saved: false };
            app.saves++;
            const bytes = { ...server.bytes, ...written };
            for (const path of paths) if (!(path in written)) delete bytes[path];
            server.now(bytes);
            return { saved: true, version: server.version };
          },
          async load() {
            await wait(30);
            return { files: app.files, version: server.version };
          },
          now(bytes) {
            server.bytes = bytes;
            app.files = decodeFiles(bytes).files;
            server.version++;
          },
        };
        function Saved({ id, loaded }) {
          const [relic, setRelic] = useState(loaded);
          const version = useRef(loaded.version);
          return <RelicEditor key={id} files={relic.files} host={{ scope: relic.version }} onChange={async (files, change) => {
            const written = encodeFiles(files, change.paths);
            const answer = await server.save(id, version.current, change.paths, written);
            const newest = answer.saved ? { files, version: answer.version } : await server.load(id);
            version.current = newest.version;
            setRelic(newest);
            return newest.files;
          }} />;
        }
        let root;
        window.app = { changes: [], opened: [], saves: 0 };
        window.show = (all, props = {}) => {
          const { files, assetUrl } = decodeFiles(all);
          root = createRoot(document.getElementById("app"));
          if (props.server) {
            server.bytes = encodeFiles(files);
            Object.assign(app, { files, set: (files) => server.now(encodeFiles(files)) });
          }
          root.render(<StrictMode>{props.server
            ? <Saved id="plan" loaded={{ files, version: 1 }} />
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
  async function open(name, files, props = {}, { width = 1200, height = 800, csp, allowed = /^$/, ...context } = {}) {
    const page = await browser.newPage({ offline: true, viewport: { width, height }, ...context });
    page.setDefaultTimeout(8000);
    const wrong = [];
    page.on("pageerror", (e) => wrong.push(e.stack));
    page.on("console", (m) => m.type() === "error" && !allowed.test(m.text()) && wrong.push(m.text()));
    page.on("request", (r) => /^(data|blob):|^http:\/\/relic\.test\//.test(r.url()) || wrong.push(r.url()));
    page.on("dialog", (d) => wrong.push(`A dialog: ${d.message()}`) && void d.dismiss());
    page.on("popup", (p) => wrong.push(`A window: ${p.url()}`));
    // A page of its own address, as an app has: at about:blank, Chrome 159 quits on a frame that has no origin. And it gives
    // one no pointer in the last 90 pixels of a window that Playwright sized, so the editor ends above those.
    await page.route(`${APP}**`, (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/app.js") return route.fulfill({ contentType: "text/javascript", body: script });
      if (editors[pathname]) return route.fulfill({ contentType: "text/html", body: editors[pathname] });
      if (pathname !== "/") return route.fulfill({ status: 404, body: "" });
      return route.fulfill({
        contentType: "text/html",
        headers: csp ? { "content-security-policy": csp } : {},
        body: `<!doctype html><html lang="en"><meta charset="utf-8"><link rel="icon" href="data:,">
          <meta name="viewport" content="width=device-width"><style>body { margin: 0; --rule: #ccc; font: 16px/1.4 system-ui }
          .or-editor { height: calc(100vh - 100px) }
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

  // A drag that's called off, keys of another alphabet, and pages.
  async function hands() {
    const rows = {
      "board/pages": { pages: { p1: { name: "One" }, p2: { name: "Two", at: 1 } } },
      "elements/a": { type: "shape", x: 0, y: 300, w: 200, h: 100, text: "A" },
      "elements/b": { type: "shape", x: 500, y: 300, w: 200, h: 100, text: "B" },
      "elements/r": { type: "arrow", from: "a", to: "b" },
      "elements/odd": { type: "timer", seconds: 9 },
      "elements/c": { type: "shape", x: 0, y: 0, w: 200, h: 100, text: "C", page: "p2" },
    };
    const files = { "board.json": '{ "v": 1, "title": "Two pages" }\n', "rows.json": JSON.stringify(rows, null, 2) };
    const on = await open("hands", files);
    const { page, frame, until, undo } = on;
    // The page that a reader opens on too.
    await frame.locator('[data-id="a"]').waitFor();
    const was = await on.now();
    const a = await frame.locator('[data-id="a"]').boundingBox();
    const [x, y] = [a.x + 30, a.y + 30];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 90, { steps: 4 });
    await page.keyboard.press("Escape");
    await page.mouse.move(x + 160, y + 90, { steps: 4 });
    await page.mouse.up();
    assert.deepEqual(await frame.locator('[data-id="a"]').boundingBox(), a, "Where it was");
    // Dragged out and back to where it began, no arrow is made.
    await page.keyboard.press("a");
    await page.mouse.move(x, y + 200);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 260, { steps: 4 });
    await page.mouse.move(x, y + 200, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.press("Escape");
    assert.deepEqual(await on.now(), was);

    // A key that's held is one step, and Ctrl+Z is where it is on any keyboard.
    await frame.locator('[data-id="a"]').click();
    for (let i = 0; i < 5; i++) await page.keyboard.down("ArrowDown");
    await page.keyboard.up("ArrowDown");
    await until((now) => assert.equal(rowsOf(now)["elements/a"].y, 305), "Moved by 5");
    const key = { key: "я", code: "KeyZ", [mac ? "metaKey" : "ctrlKey"]: true, bubbles: true, cancelable: true };
    await frame.locator("#board").dispatchEvent("keydown", key);
    await until((now) => assert.deepEqual(now, was), "Undone on a Russian keyboard");

    // One that says no place of its own goes from where it's drawn.
    await drag(page, frame.locator('[data-id="odd"]'), [0, 90]);
    await until((now) => {
      const { x, y } = rowsOf(now)["elements/odd"];
      assert.ok(x === 0 && y > 0, `${x}, ${y}`);
    }, "One with no place");
    await undo();
    await until((now) => assert.deepEqual(now, was), "Undone");

    // An arrow that's pasted on another page without what it joins isn't left behind.
    await frame.locator("#board").click({ position: { x: 20, y: 500 } });
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Shift+ArrowDown");
    await until((now) => assert.equal(rowsOf(now)["elements/b"].y, 324), "All of the page");
    await undo();
    await frame.locator('[data-id="a"]').click();
    await frame.locator('[data-id="r"]').click({ modifiers: ["Shift"] });
    await page.keyboard.press("ControlOrMeta+c");
    await frame.locator("#pages").click();
    await frame
      .getByRole("menuitemradio", { name: "Two" })
      .or(frame.getByRole("menuitem", { name: "Two" }))
      .click();
    await frame.locator('[data-id="c"]').waitFor();
    await page.keyboard.press("ControlOrMeta+v");
    const pasted = await until((now) => {
      const made = Object.entries(rowsOf(now)).filter(([path]) => !(path in rows));
      assert.deepEqual(
        made.map(([, { type, text, page }]) => [type, text, page]),
        [["shape", "A", "p2"]],
      );
      return now;
    }, "Pasted on the other page");
    validate(pasted);
    await on.done();
  }

  // What the editor draws is what a reader does: words as large and in the same lines, and arrows from the same edges.
  async function alike() {
    const long = "Payment provider";
    const shape = (x, y, text, more) => ({ type: "shape", x, y, w: 220, h: 160, text, ...more });
    const rows = {
      "elements/table": {
        ...{ type: "table", x: 0, y: 0, color: "#1f2937", cols: { a: { w: 160 }, b: { w: 160 } } },
        rows: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`r${i}`, { a: long, b: long }])),
      },
      "elements/wide": { type: "text", x: 420, y: 0, text: "WWWWWWWW MMMMMMMM", size: 28 },
      "elements/under": shape(0, 460, "这个季度我们要把结账流程缩短到两步并且不需要注册账户"),
      "elements/beside": shape(1000, 0, "การชำระเงินต้องใช้เวลาเพียงสองขั้นตอนเท่านั้น"),
      "elements/note": { type: "note", x: 420, y: 200, w: 180, h: 180, text: "Make the checkout two steps long" },
      "elements/hebrew": shape(700, 200, "אחת **שתיים** שלוש ארבע", { w: 280 }),
      "elements/x1": { type: "arrow", from: "table", to: "under" },
      "elements/x2": { type: "arrow", from: "wide", to: "beside" },
      // One that goes nowhere takes nothing else down.
      "elements/x3": { type: "arrow", from: [700, 500], to: [700, 500] },
    };
    const files = { "board.json": '{ "v": 1, "title": "Drawn" }', "rows.json": JSON.stringify(rows) };
    validate(files);
    const on = await open("alike", files, {}, { width: 1500, height: 1000 });
    const { page, frame } = on;
    await frame.locator('[data-id="hebrew"]').waitFor();
    const ids = ["under", "beside", "note", "hebrew"];
    const inEditor = await frame.locator("#stage").evaluate((stage, ids) => {
      const of = (id) => stage.querySelector(`[data-id="${id}"]`);
      const words = (id) => [...of(id).querySelectorAll("text")];
      const parts = [...of("hebrew").querySelectorAll("tspan")].map((x) => x.getBoundingClientRect().x);
      return {
        lines: ids.map((id) => words(id).length),
        sizes: ids.map((id) => getComputedStyle(words(id)[0].querySelector("tspan") ?? words(id)[0]).fontSize),
        ink: getComputedStyle(words("table")[0]).fill,
        paths: ["x1", "x2"].map((id) => of(id).querySelector("path").getAttribute("d")),
        leftwards: parts.every((x, i) => !i || x < parts[i - 1]),
      };
    }, ids);
    await page.evaluate(() => window.app.read(true));
    await page.locator(".or-element").first().waitFor();
    const inReader = await page.evaluate(
      (words) => {
        const all = [...document.querySelectorAll(".or-element")];
        const scale = new DOMMatrix(getComputedStyle(document.querySelector(".or-plane")).transform).a;
        const of = (text) => all.find((el) => el.textContent.includes(text));
        const lines = (el) => {
          const range = document.createRange();
          range.selectNodeContents(el.querySelector("p"));
          return new Set([...range.getClientRects()].map((r) => Math.round(r.bottom / scale / 8))).size;
        };
        const note = of(words[2]).getBoundingClientRect();
        return {
          lines: words.map((text) => lines(of(text))),
          sizes: words.map((text) => getComputedStyle(of(text)).fontSize),
          ink: getComputedStyle(document.querySelector("th")).color,
          paths: [...document.querySelectorAll('.or-ink path[fill="none"]')].map((path) => path.getAttribute("d")),
          note: [note.width / scale, note.height / scale].map(Math.round),
        };
      },
      ["这个季度", "การชำระ", "Make the", "שלוש"],
    );
    assert.deepEqual([inEditor.lines, inEditor.sizes], [inReader.lines, inReader.sizes]);
    assert.deepEqual([inEditor.ink, inReader.ink], Array(2).fill("rgb(255, 255, 255)"));
    assert.ok(inEditor.leftwards, "Hebrew goes from the right");
    assert.deepEqual(inReader.note, [180, 180]);
    for (const [i, path] of inEditor.paths.entries()) {
      const [one, other] = [path, inReader.paths[i]].map((d) => d.match(/-?[\d.]+/g).map(Number));
      assert.ok(
        one.length === other.length && one.every((n, i) => Math.abs(n - other[i]) < 2),
        `${path} isn't ${inReader.paths[i]}`,
      );
    }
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
    const signed = (now) =>
      assert.match(
        now[cover],
        /<p>Three bets, <em>one<\/em> quarter &amp; a bit\.\n {2}<p>By Ana&nbsp;B\.\n {2}<!-- kept --><aside>/,
      );
    await until(signed, "Tags left open");
    // In a line that nothing has been typed in, it's what was done before that's undone.
    await words("Q3 plan").click();
    await page.keyboard.press("ControlOrMeta+z");
    await until((now) => assert.equal(now[cover], typed), "Undone from another line");
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await until(signed, "And done again");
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

  // What's typed is all that's written, in a list as in a line: the rest of it stays as it was, byte for byte.
  async function bytes() {
    const slide = `<section id="a">
  <ul class=big>
    <li class=one>Ana&rsquo;s point<br/>in two lines
    <LI DATA-B='1' data-a="2">Second &copy; one
    <li>Third</ul>
  <x-embed title="Live"><template><p>inside</p></template></x-embed>
  <p>&nbsp;&nbsp;&nbsp;Indented&#8212;so</p><pre>
one
  two</pre>
</section>
`;
    const on = await open("bytes", { "deck.json": '{ "title": "Bytes" }', "slides/a.html": slide });
    const { page, frame, until } = on;
    await first(on);
    let was = slide;
    const type = async (words, text, from, to) => {
      // At its last line.
      const line = frame.locator("#stage .sl").getByText(words).last();
      const { height } = await line.boundingBox();
      await line.click({ position: { x: 8, y: height - 4 } });
      await page.keyboard.press(LINE_END);
      for (const one of [].concat(text)) {
        if (one === "Enter") await page.keyboard.press(one);
        else await page.keyboard.type(one);
      }
      await page.keyboard.press("Escape");
      was = was.replace(from, to);
      await until((now) => assert.equal(now["slides/a.html"], was), words);
    };
    await type("Second", "!", "copy; one", "copy; one!");
    await type("in two lines", " & more", "in two lines", "in two lines &amp; more");
    await type("Third", ["Enter", "Fourth"], "Third", "Third<li>Fourth</li>");
    await type("Indented", ".", "so</p>", "so.</p>");
    await type("two", ["Enter", "three"], "  two", "  two\nthree");
    // The spaces it was indented by are there still.
    const indent = await frame.locator("#stage .sl p").evaluate((p) => p.textContent);
    assert.equal(indent, "\u00a0\u00a0\u00a0Indented—so.");
    await page.keyboard.press("ControlOrMeta+z");
    // Enter that ends a word made of several keys isn't a new line: Safari says so by its number alone.
    await frame.locator("#stage .sl").getByText("Indented").click();
    await frame.locator("#stage .sl p").evaluate((p) => {
      const key = { key: "Enter", keyCode: 229, bubbles: true, composed: true, cancelable: true };
      p.dispatchEvent(new KeyboardEvent("keydown", key));
    });
    await page.keyboard.type("x");
    await until((now) => assert.match(now["slides/a.html"], /<p>[^<]*x[^<]*<\/p>/), "One line");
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
    // Straight on from there into the words that somebody else has just changed: the slide is still drawn as it was.
    const said = (text) => frame.locator("#strip").getByText(text).first().waitFor({ state: "attached" });
    await change("By Ana", "By Ana and Bo");
    await page.keyboard.type("?");
    await said("By Ana and Bo");
    await frame.locator("#stage .sl").getByText("By Ana").click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.type("!");
    await until((now) => assert.match(now["slides/cover.html"], /By Ana and Bo&nbsp;B!\s/), "Typed in theirs");
    // And into the notes.
    await change("Four bets", "Five bets");
    await page.keyboard.type("!");
    await said("Five bets");
    await frame.getByLabel("Speaker notes").click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Say");
    await until((now) => {
      assert.match(now["slides/cover.html"], /what's next\?<\/H1>[^]*Five bets[^]*Bo&nbsp;B!![^]*<aside>Say<\/aside>/);
    }, "All of it");
    await frame.locator("#stage .sl").getByText("Five bets").waitFor();
    if (props.server) {
      // One save at a time, with all that was typed in the meantime.
      const saves = await page.evaluate(() => window.app.saves);
      assert.ok(saves > 1 && saves < 25, `${saves} saves`);
      // What's typed last, as it's taken off the page and somebody else saves something.
      await frame.locator("#stage .sl").getByText("Q3 plan").click();
      await page.keyboard.press(LINE_END);
      await page.keyboard.type("!");
      await page.evaluate(() => {
        const { files } = window.app;
        const text = files["slides/bets.html"].replace("The bets", "Their bets");
        window.app.set({ ...files, "slides/bets.html": text });
        window.hide();
      });
      await until((now) => {
        assert.match(now["slides/cover.html"], /what's next\?!<\/H1>/);
        assert.match(now["slides/bets.html"], /Their bets/);
      }, "As it's closed");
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

  async function stepped() {
    const on = await open("stepped", {
      "deck.json": '{ "title": "Steps", "order": ["slide-2", "a", "slide-1"] }',
      // It says something about steps, but not how they come in.
      "deck.css": "/* .fragment */ .fragment { color: #555 } h1 { font-size: 5rem }",
      "slides/slide-2.html":
        '<section id="slide-2"><h1>Steps</h1><p class="fragment">One</p><p class="fragment">Two</p></section>',
      "slides/a.html": `<section id="a" data-transition="none"><h1>Builds</h1><p data-build-in="fade 1">A</p>
        <p data-build-in="fade 2 auto">B</p><p data-build-out="fade 3">C</p></section>`,
      "slides/slide-1.html":
        '<section id="slide-1"><h1>Last</h1><p><a href="#slide-2">To its name</a> <a href="#slide-3">To its place</a></p></section>',
    });
    const { page, frame } = on;
    await first(on);
    const size = (el) => getComputedStyle(el).fontSize;
    assert.equal(await frame.locator("#stage .sl h1").evaluate(size), "80px");
    await frame.getByRole("button", { name: "Present" }).click();
    const slide = frame.locator(".show-s .sl").last();
    const seen = () =>
      slide.locator("p").evaluateAll((all) =>
        all.flatMap((p) => {
          const { visibility, opacity } = getComputedStyle(p);
          return visibility === "visible" && Number(opacity) > 0.9 ? [p.textContent] : [];
        }),
      );
    const shows = async (want) => {
      const by = Date.now() + 5000;
      while (String(await seen()) !== String(want) && Date.now() < by) await page.waitForTimeout(30);
      assert.deepEqual(await seen(), want);
    };
    await slide.getByText("Steps").waitFor();
    assert.equal(await slide.locator("h1").evaluate(size), "80px");
    await shows([]);
    await page.keyboard.press("ArrowRight");
    await shows(["One"]);
    await page.keyboard.press("ArrowRight");
    await shows(["One", "Two"]);
    // On, and back before what goes by itself has come.
    await page.keyboard.press("ArrowRight");
    await slide.getByText("Builds").waitFor();
    assert.equal(await frame.locator(".show-s .sl").count(), 1, "None is a cut");
    await shows(["C"]);
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(100);
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(1200);
    assert.deepEqual(await seen(), ["C"]);
    await page.keyboard.press("ArrowRight");
    await shows(["A", "B", "C"]);
    await page.keyboard.press("ArrowRight");
    await shows(["A", "B"]);
    // A link goes to a slide of that name, and else to the one at that place.
    await page.keyboard.press("ArrowRight");
    await slide.getByText("To its place").click();
    await slide.getByText("Last").waitFor();
    await slide.getByText("To its name").click();
    await slide.getByText("Steps").waitFor();
    await page.keyboard.press("Escape");
    await on.done();
  }

  // Out of sight for a while, by React's Activity: it's the same editor after, and what's typed is kept.
  async function hidden() {
    const on = await open("hidden", deck);
    const { page, frame, until } = on;
    await first(on);
    const type = async (text, what) => {
      await frame.locator("#stage .sl").getByText("Q3 plan").click();
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(text);
      await until((now) => assert.match(now["slides/cover.html"], what), text);
    };
    await type("x", /planx<\/H1>/);
    await page.evaluate(() => window.app.setHidden(true));
    await frame.locator("#stage").waitFor({ state: "hidden" });
    await page.waitForTimeout(1300);
    await page.evaluate(() => window.app.setHidden(false));
    await frame.locator("#stage").waitFor();
    await type("y", /planxy<\/H1>/);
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
    // Down the side it's a picture of a slide: its links take neither a press nor the keyboard.
    const row = frame.locator('#strip .th[data-id="b"] button');
    await row.click();
    await frame.locator("#at").getByText("2 / 2").waitFor();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
    }
    await row.click({ button: "middle" });
    await page.keyboard.press("Escape");
    await frame.locator("#at").getByText("2 / 2").waitFor();
    assert.deepEqual(await page.evaluate(() => window.app.opened), [gone]);
    await frame.locator("#strip .th").first().click();
    await frame.getByRole("button", { name: "Present" }).click();
    await frame.locator(".show section").waitFor();
    const nothing = async () => {
      for (const at of page.frames()) {
        // A frame of the last slide's may be gone by now.
        const ran = await at.evaluate(() => window.ran).catch((e) => assert.ok(at.isDetached(), e));
        assert.equal(ran, undefined, "Something in it ran");
      }
    };
    await nothing();
    await page.mouse.click(300, 200);
    await nothing();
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
    const small = { width: 390, height: 800, hasTouch: true };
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

    // Its words are at the top of a sticky note, away from the finger.
    const note = { "elements/cart": { type: "note", x: 0, y: 0, w: 180, h: 180, text: "Tea" } };
    const other = await open("phone-board", { ...board, "rows.json": JSON.stringify(note) }, { theme: "dark" }, small);
    await first(other);
    await inside(other);
    // An iPhone gives what's in a frame the keyboard only in the click that a tap ends with. Chrome's `select` gives it too.
    await other.frame.locator("body").evaluate(() => {
      const { focus } = HTMLElement.prototype;
      let clicked = false;
      addEventListener("click", () => ((clicked = true), setTimeout(() => (clicked = false))), true);
      HTMLElement.prototype.focus = function (...how) {
        if (clicked) focus.apply(this, how);
      };
      HTMLTextAreaElement.prototype.select = function () {
        this.setSelectionRange(0, this.value.length);
      };
    });
    const cart = other.frame.locator('[data-id="cart"]');
    await cart.tap();
    await other.frame.getByRole("toolbar", { name: "Selected" }).waitFor();
    // Twice types in it, and what a browser makes of the second tap doesn't end that. On a slow machine the two may come too
    // far from each other.
    const { x, y, width, height } = await cart.boundingBox();
    for (let i = 0; i < 6 && !(await other.frame.locator("#words").isVisible()); i++) {
      await other.page.waitForTimeout(450);
      for (const _ of "12") await other.page.touchscreen.tap(x + width / 2, y + height / 2);
    }
    await other.page.keyboard.type("Coffee");
    // A tap in them puts the cursor there.
    await other.frame.locator("#words").tap({ position: { x: 1, y: 4 } });
    await other.page.keyboard.type("Iced ");
    await other.until((now) => assert.match(now["rows.json"], /"text":\s*"Iced Coffee"/), "Typed on a phone, on a whiteboard");
    await other.done();
  }

  await Promise.all([boards(), hands(), alike(), pictures(), hosted()]);
  await Promise.all([slides(), bytes(), stepped(), presented(), hidden()]);
  await Promise.all([
    together("together", { late: 250 }),
    together("saved", { server: true }),
    untrusted(),
    around(),
    phone(),
  ]);
  console.log("Whiteboards and slides edited, by two people too, and presented, with nothing in them run, passed");
}

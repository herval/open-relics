// An app with an editor in it, for the editors' browser tests: what's changed there, it keeps.
import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

export const APP = "http://relic.test/";
export const mac = process.platform === "darwin";
export const LINE_END = mac ? "Meta+ArrowRight" : "End";
export const LINE_START = mac ? "Meta+ArrowLeft" : "Home";
const engine = fileURLToPath(import.meta.resolve("@open-relics/formulas/engine.wasm"));
const css = await build({
  entryPoints: [fileURLToPath(import.meta.resolve("@open-relics/react/styles.css"))],
  bundle: true,
  write: false,
});
const styles = css.outputFiles[0].text;

export const coded = (files) =>
  Object.fromEntries(Object.entries(files).map(([path, value]) => [path, Buffer.from(value).toString("base64")]));
export const rowsOf = (files) => JSON.parse(files["rows.json"]);
/** The lines of `now` that `was` doesn't have, and the other way. */
export function lines(was = "", now = "") {
  const [a, b] = [was.split("\n"), now.split("\n")];
  return { out: a.filter((line) => !b.includes(line)), in: b.filter((line) => !a.includes(line)) };
}

/** A design system that a package follows, light or dark. */
export const harbor = {
  "relic.json": JSON.stringify({ spec: "1.0", title: "Plan", design: { files: "ds/harbor", title: "Harbor" } }),
  "ds/harbor/tokens.css": `:root { --relic-action: #ffb81c; --relic-on-action: #101010; --relic-radius: 5px; --relic-code: "Courier New", monospace; --relic-series-1: #aa00aa }
    :root, [data-theme="light"] { --relic-ground: #e8efe9; --relic-text: #0f2a2e; --relic-card: #ffffff; --relic-accent: #8a1f5c }
    [data-theme="dark"] { --relic-ground: #0c1a1c; --relic-text: #e6f0ec; --relic-card: #152a2d; --relic-accent: #f3a6cf }
    .relic-title { font-size: 41px; font-weight: 500 } .relic-heading { font-family: "Courier New", monospace; font-size: 29px }
    .relic-body { font-family: Georgia, serif; font-size: 17px; line-height: 1.9 }`,
};
/** What that comes to in each theme, and what an editor's bar is in, which is the app's. */
export const HARBOR = {
  light: { words: "rgb(15, 42, 46)", ground: "rgb(232, 239, 233)", card: "rgb(255, 255, 255)", bar: "rgb(255, 255, 255)" },
  dark: { words: "rgb(230, 240, 236)", ground: "rgb(12, 26, 28)", card: "rgb(21, 42, 45)", bar: "rgb(22, 25, 29)" },
};
/** How things look, by where they are. */
export const looksOf = (page, parts) =>
  page.evaluate((parts) => {
    const says = ["color", "backgroundColor", "fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "borderRadius", "fill"];
    const of = (el) => el && Object.fromEntries(says.map((name) => [name, getComputedStyle(el)[name]]));
    return Object.fromEntries(parts.map((part) => [part, of(document.querySelector(part))]));
  }, parts);

export async function drag(page, what, [dx, dy]) {
  const box = await what.boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await what.hover();
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}

/** -> `open(name, files, props, page)`, for one that's open in a page of its own. */
export async function editorApp(browser) {
  const app = {
    stdin: {
      resolveDir: fileURLToPath(new URL("./", import.meta.url)),
      loader: "jsx",
      contents: `
        import { Activity, StrictMode, useMemo, useRef, useState } from "react";
        import { flushSync } from "react-dom";
        import { createRoot } from "react-dom/client";
        import { decodeFiles, encodeFiles, RelicView } from "@open-relics/react";
        import { mergeRows, RelicEditor } from "@open-relics/react/editor";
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
        // What an app draws of a package by itself. The files that a page names aren't at the app's address.
        const alone = (html) => html.replace(/ (?:src|srcset|href)="(?!https?:|data:|#)[^"]*"/g, "");
        const drawn = {
          renderBlock: (kind, source) => <b data-drawn={kind}>{source}</b>,
          renderFrame: ({ kind, path, html, title, files }) => <iframe data-drawn={kind} title={title} sandbox="allow-scripts" srcDoc={html ?? alone(files[path])} style={{ height: 60, border: 0 }} />,
          draftMessage: (text) => app.drafts.push(text),
        };
        // What it has for queries: \`answers\`, by panel.
        const query = async ({ signal: _, ...asked }) => {
          app.asked.push(asked);
          return app.answers;
        };
        // What it adds to a doc: marks on words, by what they say, or by their Markdown, and names after an @.
        const el = (name, own, says) => Object.assign(document.createElement(name), own, { textContent: says });
        const namesOf = (names) => ({
          like: /@(?:note:[a-z0-9][a-z0-9-]*|[a-z0-9][\\w-]*(?:\\/[\\w.-]*\\w)?)(?![\\w/-])/i,
          has: (name) => names.some((one) => one.name === name),
          find(typed, { cell }) {
            app.typed = [typed, cell];
            const words = typed.toLowerCase().split(" ").filter(Boolean);
            return names.filter(({ name, label }) => words.every((word) => (name + " " + label).toLowerCase().includes(word)));
          },
          label: "Who and what",
          picked: ({ name }, { cell }) => app.picked.push([name, cell]),
        });
        const cardOf = (href, says) =>
          /^(?:files|#\\/notes)\\//.test(href) && <a className="app-card" href="#card" onClick={(e) => (e.preventDefault(), app.opened.push(href))}>{says}</a>;
        const waysOf = ({ marks = [], names, shows, bare, cards, captions, lists, under, tools, menu, adds, keys, links }) => ({
          bare,
          captions,
          lists,
          open: ({ says }, on) => app.opened.push(says + " " + on.localName),
          ...(links && { link: (href) => (href.startsWith(links) ? () => app.opened.push("to " + href) : undefined) }),
          ...(cards && { card: cardOf }),
          ...(under && {
            under: ({ kind, lang, markdown }) =>
              markdown.includes(under) && <button type="button" className="app-under" onClick={() => app.did.push([kind, lang, markdown])}>Under it</button>,
          }),
          ...(tools && { tools: ({ parts, markdown }) => tools.map((tool) => ({ ...tool, run: () => app.did.push([tool.label, parts, markdown]) })) }),
          ...(menu && { menu: ({ kind, markdown }) => menu.map((label) => ({ label, run: () => app.did.push([label, kind, markdown]) })) }),
          ...(adds && {
            adds: adds.map(({ label, md, late }) => ({
              label,
              also: "other",
              put: () => (late ? new Promise((done, fail) => setTimeout(() => (md ? done(md) : fail(new Error("There's none today."))), late)) : md),
            })),
          }),
          ...(keys && {
            onKey(e, { parts }) {
              if (!keys.includes(e.key)) return false;
              app.did.push([e.key, parts]);
              return true;
            },
          }),
          ...(names && { names: namesOf(names) }),
          ...(shows && {
            show({ kind, says }) {
              const one = kind === "name" ? names.find(({ name }) => name === says) : undefined;
              if (one) return el("b", { className: "app-name", title: one.says ?? "" }, one.label);
              if (kind === "chip" && says.includes(": ")) return el("i", { className: "app-choice" }, says.split(": ")[1]);
            },
          }),
          marks(lines, source) {
            app.lines = lines;
            return marks.flatMap(({ says, md, after, ...mark }) => {
              const line = lines.find(({ text }) => says && text.includes(says));
              const at = md ? source.text.indexOf(md) : -1;
              const from = line?.text.indexOf(says);
              const parts = line ? [{ id: line.id, cell: line.cell, from, to: from + says.length }] : at < 0 ? [] : source.letters(at, at + md.length);
              const ins = after && (() => el("ins", {}, after));
              return parts.map((part, i) => ({ ...mark, ...part, ...(ins && i === parts.length - 1 && { after: ins }) }));
            });
          },
        });
        function App({ given, assetUrl, props }) {
          const [added, add] = useState(props.ways);
          const ways = useMemo(() => added && waysOf(added), [added]);
          const [files, setFiles] = useState(given);
          // Somebody else's change, which the tests make with this, is drawn at once. In an app that's late, what the editor
          // handed over before that may go in a millisecond later, and React would draw no more than that.
          const set = (files) => flushSync(() => setFiles(files));
          const [rows, setRows] = useState(props.rows);
          const [reading, read] = useState(false);
          const [hidden, setHidden] = useState(false);
          const [unseen, see] = useState(props.unseen);
          const [reads, setReads] = useState(props.reads);
          const [engineUrl, setEngine] = useState("engineUrl" in props ? props.engineUrl : "/engine.wasm");
          // What somebody else did is there at once: one that's late would take its place before it's drawn.
          const theirs = (files) => flushSync(() => set(files));
          Object.assign(app, { files, set: theirs, rows, setRows, read, setHidden, setEngine, encodeFiles, see: () => see(false), reads: (on) => flushSync(() => setReads(on)), add: (more) => flushSync(() => add({ ...added, ...more })) });
          const host = { assetUrl: props.at ? (path) => assetUrl(path) && "/at/" + path : assetUrl, rows, openLink: (url) => app.opened.push(url), ...(props.draws && drawn), ...(props.answers && { query }) };
          if (reading) return <RelicView files={files} host={{ ...host, theme: props.theme }} />;
          // What it hears of what's pressed.
          const key = (e) => (e.metaKey || e.ctrlKey) && !/^(Meta|Control)$/.test(e.key) && app.keys.push(e.key);
          const preview = props.preview && ((files, at) => <p data-seen={at}>{Object.keys(files).length} files</p>);
          return <div style={{ display: unseen && "none" }} onKeyDown={key}><Activity mode={hidden ? "hidden" : "visible"}><RelicEditor files={files} host={host} user="Ana" theme={props.theme}
            as={props.as} at={props.where} preview={preview} doc={ways} panels={props.panels} onHeld={(held) => (app.held = held)}
            frameUrl={props.framed ? (name) => "/" + name : undefined} engineUrl={engineUrl}
            onChange={reads ? undefined : (files, change) => {
              app.changes.push(change);
              app.handed = files;
              if (rows) setRows((rows) => kept(rows, change.rows));
              if (props.late) setTimeout(setFiles, props.late, files);
              else setFiles(files);
            }} /></Activity></div>;
        }
        // One that saves to a server, as the README has it. Files and rows go in together, over the version that the editor has,
        // or not at all.
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const server = {
          bytes: {},
          rows: undefined,
          version: 1,
          async save(id, version, change, written) {
            await wait(100);
            if (version !== server.version) {
              app.refused++;
              return { saved: false };
            }
            app.saves++;
            const bytes = { ...server.bytes, ...written };
            for (const path of change.paths) if (!(path in written)) delete bytes[path];
            server.now(bytes, server.rows && mergeRows(server.rows, change.rows));
            return { saved: true, version: server.version };
          },
          async load() {
            await wait(30);
            return server.newest();
          },
          newest: () => ({ ...decodeFiles(server.bytes), rows: server.rows, version: server.version }),
          now(bytes, rows) {
            Object.assign(server, { bytes, rows, version: server.version + 1 });
            Object.assign(app, { files: decodeFiles(bytes).files, rows, kept: bytes });
          },
        };
        function Saved({ id, loaded }) {
          const [relic, setRelic] = useState(loaded);
          const newest = useRef(loaded);
          const version = useRef(loaded.version);
          function show(saved) {
            if (saved.version > newest.current.version) setRelic(newest.current = saved);
            return newest.current;
          }
          app.see = () => show(server.newest());
          return <RelicEditor key={id} files={relic.files} host={{ rows: relic.rows, assetUrl: relic.assetUrl }}
            engineUrl="/engine.wasm"
            onChange={async (files, change) => {
              app.changes.push(change);
              const written = encodeFiles(files, change.paths);
              const answer = await server.save(id, version.current, change, written);
              const rows = newest.current.rows && mergeRows(newest.current.rows, change.rows);
              const saved = show(answer.saved
                ? { ...newest.current, files, rows, version: answer.version }
                : await server.load(id));
              version.current = saved.version;
              return saved;
            }} />;
        }
        let root;
        window.app = { changes: [], opened: [], drafts: [], asked: [], keys: [], held: {}, picked: [], did: [], saves: 0, refused: 0 };
        window.show = (all, props = {}) => {
          const { files, assetUrl } = decodeFiles(all);
          const { rows } = props;
          root = createRoot(document.getElementById("app"));
          app.answers = props.answers;
          if (props.server) {
            Object.assign(server, { bytes: encodeFiles(files), rows });
            // With the bytes of what isn't text, which isn't in its files.
            app.set = (files, rows, kept) => server.now({ ...kept, ...encodeFiles(files) }, rows);
            Object.assign(app, { files, rows });
          }
          root.render(<StrictMode>{props.server
            ? <Saved id="plan" loaded={server.newest()} />
            : <App given={files} assetUrl={assetUrl} props={props} />}</StrictMode>);
        };
        window.hide = () => root.unmount();`,
    },
    outdir: "out",
    bundle: true,
    write: false,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"development"' },
  };
  const [script, old] = await Promise.all(
    ["esm", "iife"].map(async (format) => (await build({ ...app, format })).outputFiles[0].text),
  );
  const editors = Object.fromEntries(
    await Promise.all(
      ["whiteboard", "slides", "sheet"].map(async (name) => [
        `/${name}`,
        (await import(`@open-relics/react/editor/${name}`)).default,
      ]),
    ),
  );

  // `allowed`: errors that it's right for the console to have. `without`: a file that isn't there. `other`: what's there in
  // place of the engine. `plain`: a page that says nothing of its charset, with a script of the kind there was before
  // modules. `soon`: seconds that are counted go by quickly. `patient`: an edit waits for what its formulas come to, however
  // long that takes. It goes without them after a quarter of a second (VALUES in session.ts), and on a slow machine that
  // makes two changes of one.
  async function open(
    name,
    files,
    props = {},
    { width = 1200, height = 800, csp, allowed = /^$/, without, other, plain, soon, patient, ...context } = {},
  ) {
    // Only Chrome opens a page that's served here without a network.
    const offline = browser.browserType().name() === "chromium";
    const page = await browser.newPage({ offline, viewport: { width, height }, ...context });
    page.setDefaultTimeout(Number(process.env.WAIT ?? 8000));
    if (soon)
      await page.addInitScript(() => {
        const each = window.setInterval;
        window.setInterval = (run, ms, ...rest) => each(run, ms / 20, ...rest);
      });
    if (patient)
      await page.addInitScript(() => {
        const once = window.setTimeout;
        window.setTimeout = (run, ms, ...rest) => once(run, ms === 250 ? 60_000 : ms, ...rest);
      });
    const [wrong, said, asked] = [[], [], []];
    page.on("pageerror", (e) => wrong.push(e.stack));
    page.on("console", (m) => m.type() === "error" && (allowed.test(m.text()) ? said : wrong).push(m.text()));
    page.on("request", (r) => /^(data|blob):|^http:\/\/relic\.test\//.test(r.url()) || wrong.push(r.url()));
    page.on("dialog", (d) => wrong.push(`A dialog: ${d.message()}`) && void d.dismiss());
    page.on("popup", (p) => wrong.push(`A window: ${p.url()}`));
    // A page of its own address, as an app has: at about:blank, Chrome 159 quits on a frame that has no origin. And it gives
    // one no pointer in the last 90 pixels of a window that Playwright sized, so the editor ends above those.
    await page.route(`${APP}**`, (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/app.js") return route.fulfill({ contentType: "text/javascript", body: plain ? old : script });
      if (pathname === "/engine.wasm" && pathname !== without)
        return route.fulfill({ contentType: "application/wasm", ...(other ? { body: other } : { path: engine }) });
      // A picture, for an app that has those at addresses of its own.
      const picture = pathname.startsWith("/at/") && files[pathname.slice(4)];
      if (picture) return route.fulfill({ contentType: "image/svg+xml", body: picture });
      if (editors[pathname]) return route.fulfill({ contentType: "text/html", body: editors[pathname] });
      if (pathname !== "/") {
        asked.push(pathname);
        return route.fulfill({ status: 404, body: "" });
      }
      return route.fulfill({
        contentType: "text/html",
        headers: csp ? { "content-security-policy": csp } : {},
        body: `<!doctype html><html lang="en">${plain ? "" : '<meta charset="utf-8">'}<link rel="icon" href="data:,">
          <meta name="viewport" content="width=device-width"><style>body { margin: 0; --rule: #ccc; font: 16px/1.4 system-ui }
          .or-editor { height: calc(100vh - 100px) }
          ${styles}${font}</style><div id="app"></div><script ${plain ? "defer" : 'type="module"'} src="/app.js"></script>`,
      });
    });
    open.pages.push({ name, page, wrong });
    await page.goto(APP);
    await page.waitForFunction(() => window.show);
    await page.evaluate(([files, props]) => window.show(files, props), [coded(files), props]);
    const me = {
      page,
      said,
      wrong,
      // Of the app's server, for what it doesn't have.
      asked,
      frame: page.frameLocator(".or-editor iframe"),
      now: () => page.evaluate(() => ({ ...window.app.files })),
      // An editor of its own for another package, in the same page.
      again: (files, props = {}) => page.evaluate(([files, props]) => (window.hide(), window.show(files, props)), [coded(files), props]),
      // What it changes is right, once it's had a moment for that.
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
  open.pages = [];
  return open;
}

const font = process.env.FONT ? `body, body * { font-family: ${process.env.FONT} !important }` : "";
// What apps have for all of their own buttons and fields: a reset, a plugin for forms, and rules of their own.
const LOUD = `*, ::before, ::after { box-sizing: border-box; border: 0 solid }
  button, input, select, textarea { font-family: inherit; font-size: 100%; line-height: inherit; color: inherit; margin: 0; padding: 0 }
  button { text-transform: uppercase; letter-spacing: 0.05em; box-shadow: 0 1px 2px #0003 }
  [type="text"], select, textarea { appearance: none; background: #fff; border: 1px solid gray; padding: 8px 12px; font-size: 1rem; line-height: 1.5rem }
  textarea:focus { box-shadow: 0 0 0 2px blue; border-color: blue }
  body textarea { min-height: 90px; padding: 12px; border: 1px solid gray; margin-bottom: 1rem }`;
/** None of that is for an editor's: each looks, and is where, it was without it. What a reader has too is as the app wants. */
export async function itsOwn(page, what) {
  const looks = () =>
    page.locator(".or-editor").evaluate((root) =>
      [...root.querySelectorAll("button, input, select, textarea, .or-words > *")].flatMap((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        const reader = el.closest(".or-reader:not(.or-paper)");
        const read = (reader && !reader.contains(root)) || (el.type === "checkbox" && !el.closest(".or-form, .or-ui-pop"));
        if (!width || read) return [];
        const by = getComputedStyle(el);
        const says = ["fontFamily", "fontSize", "lineHeight", "letterSpacing", "textTransform", "color", "backgroundColor", "boxShadow", "borderTopWidth"];
        return [[el.localName, el.getAttribute("aria-label") ?? el.textContent.slice(0, 20), [x, y, width, height].map(Math.round).join(), ...says.map((name) => `${name}: ${by[name]}`)].join("; ")];
      }),
    );
  const were = await looks();
  assert.ok(were.length > 2, `${what}: nothing to look at`);
  const style = await page.addStyleTag({ content: LOUD });
  const now = await looks();
  await style.evaluate((el) => el.remove());
  assert.deepEqual(now, were, `In an app that has a look of its own for these: ${what}`);
}

/**
 * Tests that have pages of their own, side by side. `ONLY=a,b` runs those by name, and `SHOTS=folder` keeps pictures of the
 * pages that are open still when one fails. With `FONT=Verdana` the app's letters are about as wide as those of a Linux
 * that has no other fonts (`alike` can't be right then: the frames keep theirs).
 */
export async function beside(open, tests) {
  const { ONLY, SHOTS } = process.env;
  const failed = [];
  const run = async (test) => {
    try {
      await test();
      if (ONLY) console.log(`${test.name} passed`);
    } catch (e) {
      failed.push(`${test.name}: ${e.stack}`);
    }
  };
  await Promise.all(tests.filter(({ name }) => !ONLY || ONLY.split(",").includes(name)).map(run));
  if (!failed.length) return;
  for (const { name, page, wrong } of open.pages) {
    if (wrong.length) failed.push(`In the page of ${name}: ${wrong.join("\n")}`);
    if (SHOTS && !page.isClosed()) await page.screenshot({ path: join(SHOTS, `failed-${name}.png`) });
  }
  throw new Error(failed.join("\n\n"));
}
/** One of these files by itself: `node test/doc-browser.mjs`, with `ENGINE=webkit` or `firefox` for those. */
export async function alone(url, test) {
  if (process.argv[1] !== fileURLToPath(url)) return;
  const engines = await import("playwright-core");
  const { CHROME_PATH, ENGINE } = process.env;
  const browser = await engines[ENGINE ?? "chromium"].launch(
    ENGINE ? {} : CHROME_PATH ? { executablePath: CHROME_PATH } : { channel: "chrome" },
  );
  try {
    await test(browser);
  } finally {
    await browser.close();
  }
}

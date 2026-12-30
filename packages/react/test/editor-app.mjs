// An app with an editor in it, for the editors' browser tests: what's changed there, it keeps.
import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

export const APP = "http://relic.test/";
export const mac = process.platform === "darwin";
export const LINE_END = mac ? "Meta+ArrowRight" : "End";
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
        import { Activity, StrictMode, useRef, useState } from "react";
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
        function App({ given, assetUrl, props }) {
          const [files, setFiles] = useState(given);
          // Somebody else's change, which the tests make with this, is drawn at once. In an app that's late, what the editor
          // handed over before that may go in a millisecond later, and React would draw no more than that.
          const set = (files) => flushSync(() => setFiles(files));
          const [rows, setRows] = useState(props.rows);
          const [reading, read] = useState(false);
          const [hidden, setHidden] = useState(false);
          const [unseen, see] = useState(props.unseen);
          const [engineUrl, setEngine] = useState("engineUrl" in props ? props.engineUrl : "/engine.wasm");
          Object.assign(app, { files, set, rows, setRows, read, setHidden, setEngine, encodeFiles, see: () => see(false) });
          const host = { assetUrl, rows, openLink: (url) => app.opened.push(url) };
          if (reading) return <RelicView files={files} host={host} />;
          return <div style={{ display: unseen && "none" }}><Activity mode={hidden ? "hidden" : "visible"}><RelicEditor files={files} host={host} user="Ana" theme={props.theme}
            frameUrl={props.framed ? (name) => "/" + name : undefined} engineUrl={engineUrl}
            onChange={(files, change) => {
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
        window.app = { changes: [], opened: [], saves: 0, refused: 0 };
        window.show = (all, props = {}) => {
          const { files, assetUrl } = decodeFiles(all);
          const { rows } = props;
          root = createRoot(document.getElementById("app"));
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
    const page = await browser.newPage({ offline: true, viewport: { width, height }, ...context });
    page.setDefaultTimeout(8000);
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
    const [wrong, said] = [[], []];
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
      if (editors[pathname]) return route.fulfill({ contentType: "text/html", body: editors[pathname] });
      if (pathname !== "/") return route.fulfill({ status: 404, body: "" });
      return route.fulfill({
        contentType: "text/html",
        headers: csp ? { "content-security-policy": csp } : {},
        body: `<!doctype html><html lang="en">${plain ? "" : '<meta charset="utf-8">'}<link rel="icon" href="data:,">
          <meta name="viewport" content="width=device-width"><style>body { margin: 0; --rule: #ccc; font: 16px/1.4 system-ui }
          .or-editor { height: calc(100vh - 100px) }
          ${styles}</style><div id="app"></div><script ${plain ? "defer" : 'type="module"'} src="/app.js"></script>`,
      });
    });
    await page.goto(APP);
    await page.waitForFunction(() => window.show);
    await page.evaluate(([files, props]) => window.show(files, props), [coded(files), props]);
    const me = {
      page,
      said,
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
  return open;
}

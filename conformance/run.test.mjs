// The hosts here pass. And the test finds what's wrong: hosts with one fault each, and all that it has to say of each.
//   npm run test:conformance

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { cases, check, filesOf, folderOf } from "./check.mjs";
import react from "./hosts/react.mjs";
import scripts from "./hosts/scripts.mjs";

const { chromium } = createRequire(new URL("../packages/react/package.json", import.meta.url))("playwright-core");
const { CHROME_PATH: executablePath } = process.env;
const browser = chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
after(async () => (await browser).close());
const all = Object.fromEntries((await cases()).map((one) => [one.name, one]));

describe("the test passes", { concurrency: 3 }, () => {
  for (const host of ["react", "react-no-frames", "scripts"])
    test(host, async (t) => {
      const args = ["run.mjs", `hosts/${host}.mjs`].map((path) => fileURLToPath(new URL(path, import.meta.url)));
      const [failed, said] = await new Promise((done) => execFile(process.execPath, args, (e, out, err) => done([e, out + err])));
      t.diagnostic(said);
      assert.ok(!failed, said);
    });
});

// A host that reads a package wrong, is given other files than are there, or draws or writes something else.
const reads = (wrong) => ({ ...react, read: (folder) => ({ ...react.read(folder), ...wrong(react.read(folder)) }) });
const given = (wrong) => ({
  ...react,
  open(folder, theme) {
    const files = filesOf(folder);
    wrong(files);
    return react.open(folderOf(files), theme);
  },
});
const draws = (from, to) => ({
  ...react,
  open(folder, theme) {
    const { html } = react.open(folder, theme);
    assert.ok(html.includes(from), `the host has no ${from}`);
    return { html: html.replaceAll(from, () => to) };
  },
});
const adds = (more) => ({ ...react, open: (folder, theme) => ({ html: react.open(folder, theme).html + more(filesOf(folder)) }) });
const readsOnly = (host) => ({ ...host, levels: { "design-system": ["Reader"] } });
const writes = (wrong) => ({
  ...scripts,
  levels: { "design-system": ["Reader", "Editor", "Host"] },
  write(folder, change) {
    const files = scripts.write(folder, change);
    wrong(files, filesOf(folder), change);
    return files;
  },
});
const edit = (path, from, to) => (files) => {
  const was = String(files[path]);
  assert.ok(was.includes(from), `${path} has no ${from}`);
  files[path] = was.replaceAll(from, to);
};
const inBoth = (...names) => names.flatMap((name) => [`${name} in dark`, `${name} in light`]);

const faults = [
  ["names nothing that can't be used", reads(() => ({ problems: [] })), { unusable: ["problems"], "tokens-css": ["problems"] }],
  ["finds a fault where there's none", reads(() => ({ problems: ["color.ink is odd"] })), { "every-type": ["problems"] }],
  ["puts the parts in order by name", reads(({ components }) => ({ components: components.sort((a, b) => (a.name < b.name ? -1 : 1)) })), { parts: ["components"] }],
  ["puts the themes in order by name", reads(({ themes }) => ({ themes: themes.sort() })), { themes: ["themes"] }],
  ["draws with the tokens where tokens.css differs", given((files) => delete files["tokens.css"]), { "tokens-css": ["looks in light"] }],
  ["has a color one step off", given(edit("design.tokens.json", "0.1098", "0.1137")), { "every-type": ["looks in light"] }],
  ["doesn't say an alias again in each theme", given(edit("tokens.css", "--color-link: var(--color-text);", "")), { themes: ["looks in contrast", "looks in dark", "looks in light"] }],
  ["leaves out the fonts", given((files) => Object.keys(files).filter((path) => /^fonts\//.test(path)).forEach((path) => delete files[path])), { fonts: ["looks in light"] }],
  ["draws a deck in the system over the deck's own", given(edit("deck.css", "#ff7a45", "#1c2321")), { deck: ["looks in light"] }],
  ["takes a copy from outside ds/", given(edit("deck.css", "section {", ":root { --color-ink: #ff0000 } section {")), { "deck-with-no-copy": ["looks in light"] }],
  ["is always light", { ...react, open: (folder) => react.open(folder, "light") }, { previews: ["looks in dark"] }],
  ["leaves out bundle.css", given((files) => delete files["components/bundle.css"]), { previews: inBoth("asked-styles", "given-styles", "looks") }],
  ["runs the libraries in another order", given(edit("design-system.json", "lib/first.js", "lib/second.js")), { previews: inBoth("given-bundle", "given-libraries") }],
  ["lets a preview ask the web", draws('http-equiv="Content-Security-Policy" content="${', 'data-was="${'), { sealed: ["fetch", "font", "picture", "script", "socket", "style"].map((name) => `no-${name} in light`) }],
  ["gives a preview the app's own origin", draws('sandbox:"allow-scripts"', 'sandbox:"allow-scripts allow-same-origin"'), { sealed: ["cookies", "origin", "parent", "storage"].map((name) => `no-${name} in light`) }],
  ["runs previews with no sandbox, as a Reader", readsOnly(draws('sandbox:"allow-scripts"', 'sandbox:"allow-scripts allow-same-origin"')), { sealed: ["sandbox"] }],
  ["puts the README in as it is", adds((files) => files["README.md"]), { sealed: ["sandbox"] }],
  ["shows no type styles", adds(() => "<style>.or-ds-type { display: none }</style>"), { harbor: ["names"] }],
  ["keeps to itself what can't be used", adds(() => "<style>.or-ds-problems { display: none }</style>"), { unusable: ["names"] }],
  ["drops a file it doesn't know", writes((files) => delete files["notes.txt"]), { "taken-in": ["other files"] }],
  ["keeps somebody else's AGENTS.md", writes((files, was) => (files["AGENTS.md"] = was["AGENTS.md"])), { "taken-in": ["AGENTS.md"] }],
  ["leaves tokens.css as it was", writes((files, was) => (files["tokens.css"] = was["tokens.css"])), { "a-change": ["a valid package", "tokens.css in light"] }],
  ["forgets a field it doesn't know", writes((files) => (files["design-system.json"] = '{ "title": "Changed" }')), { "a-change": ["other values"] }],
  ["changes the first theme for a change to another", writes((files, was, change) => Object.assign(files, scripts.write(folderOf(was), { ...change, theme: "light" }))), { "a-change-in-dark": ["tokens.css in dark", "tokens.css in light"] }],
];
// The checks that the host doesn't pass without a fault either.
const missed = (name, what) => Object.keys(react.misses).some((miss) => `${name}: ${what}`.startsWith(miss));

describe("it finds a host that", { concurrency: 7 }, () => {
  for (const [what, host, due] of faults)
    test(what, async () => {
      for (const name of Object.keys(due)) {
        const results = await check(host, all[name], await browser);
        const wrong = results.filter((one) => one.wrong && !missed(name, one.what)).map((one) => one.what);
        assert.deepEqual(wrong.sort(), due[name], name);
      }
    });
});

#!/usr/bin/env node
// Validates Open Relics packages: the marker file against its schema, the manifest, rows.json, comments.json,
// and what a schema alone can't say (the files a marker names are there, a deck's slides are one <section> each, a
// query's $names have rules, a design system's tokens.css says what its tokens do and its AGENTS.md what it has, a 3D model's formulas come to numbers
// and its meshes open, its scene's file has the names model.json uses and needs nothing a reader lacks, the package's paths and size).
//
//   node scripts/validate.mjs                 every folder under examples/
//   node scripts/validate.mjs path/to/pkg …   those packages
//
// Needs Ajv 8 (JSON Schema 2020-12): from this folder's node_modules, or AJV_PATH pointing at ajv/dist/2020.js.
//
// What a package has that 1.0 doesn't know (a file, a field, an element, a widget or a question of another type) is no
// problem: a reader keeps it, so it's named (`kept`), not refused.

import { createRequire } from "node:module";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { agentsMdOf, isWritten } from "./agents-md.mjs";
import { cssSays, tokensCss } from "./tokens-css.mjs";
import { buildPart, dryKernel, readStl, vec } from "./model-viewer/shape.js";
import { NEEDS, factsOf, pictureOf, readGlb } from "./model-viewer/glb.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const ajvAt = [process.env.AJV_PATH, "ajv/dist/2020"].filter(Boolean);
let Ajv2020;
for (const p of ajvAt) {
  try {
    Ajv2020 = require(p);
    break;
  } catch {}
}
if (!Ajv2020) {
  console.error("Ajv 8 not found: run npm install, or set AJV_PATH to ajv/dist/2020.js.");
  process.exit(2);
}
Ajv2020 = Ajv2020.default || Ajv2020;

const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, strictTypes: false, strictTuples: false, allowUnionTypes: true });
ajv.addFormat("uri", /^[a-z][a-z0-9+.-]*:\S+$/i);
ajv.addFormat("date-time", (s) => /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(s) && !Number.isNaN(Date.parse(s)));
const schemaDir = join(root, "schemas");
for (const f of readdirSync(schemaDir).filter((f) => f.endsWith(".schema.json"))) ajv.addSchema(JSON.parse(readFileSync(join(schemaDir, f), "utf8")));
const check = (id, value) => {
  const v = ajv.getSchema(id);
  if (!v) throw new Error(`no schema ${id}`);
  return v(value) ? [] : v.errors.map((e) => `${e.instancePath || "/"} ${e.message}${e.params?.allowedValues ? ` (${e.params.allowedValues.join(", ")})` : ""}`);
};

const MARKERS = [
  ["canvas.json", "canvas"],
  ["deck.json", "slides"],
  ["sheet.json", "sheet"],
  ["board.json", "whiteboard"],
  ["dashboard.json", "dashboard"],
  ["doc.md", "doc"],
  // Drafts, after the six of 1.0.
  ["quiz.json", "quiz"],
  ["motion.json", "motion"],
  ["design-system.json", "design-system"],
  ["model.json", "model"],
];
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
// Draft: these have no CSS of their own, and are drawn with what a design system's group of tokens `relic` gives.
const DESIGNED = ["sheet", "whiteboard", "dashboard", "doc"];
const COLORS = ["ground", "text", "card", "muted", "line", "accent", "action", "on-action", "positive", "negative", "warning", "series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "series-7", "series-8"];
const GIVEN = { ...Object.fromEntries(COLORS.map((name) => [name, "color"])), title: "typography", heading: "typography", body: "typography", code: "fontFamily", radius: "dimension" };
const FILES_MAX = 512;
const BYTES_MAX = 48 * 1024 * 1024;

// The types a schema says more about, from its own if/then list: any other is one it doesn't know.
const typesIn = (id, key, at = (s) => s) => {
  const all = at(JSON.parse(readFileSync(join(schemaDir, id), "utf8"))).allOf || [];
  return new Set(all.flatMap((x) => [x.if?.properties?.[key]?.const ?? x.if?.properties?.[key]?.enum ?? []].flat()));
};
const WIDGETS = typesIn("widget.schema.json", "type");
const ELEMENTS = typesIn("board-element.schema.json", "type");
const QUESTIONS = typesIn("quiz.schema.json", "kind", (s) => s.$defs.question);

// What the kinds of chart that have no series have their marks in.
const MARKS = { box: "boxes", treemap: "parts", sunburst: "parts", sankey: "flows", gantt: "spans", states: "spans" };
// What a question about a mark can have in it.
const OF_MARK = { scatter: ["x", "y"], bubble: ["x", "y", "size"], sankey: ["from", "to"], gantt: ["start", "end"], states: ["start", "end"] };
/** A name that leads back to itself, by way of those that `next` has for each. */
function loopIn(next) {
  const done = new Set();
  for (const first of next.keys()) {
    const way = [[first, 0]], on = new Set([first]);
    while (way.length) {
      const at = way[way.length - 1];
      const to = (next.get(at[0]) || [])[at[1]++];
      if (to === undefined) {
        done.add(at[0]);
        on.delete(at[0]);
        way.pop();
      } else if (on.has(to)) return to;
      else if (!done.has(to)) {
        on.add(to);
        way.push([to, 0]);
      }
    }
  }
}
const twoOf = (list) => list.find((x, i) => list.indexOf(x) !== i);
// A moment without a time zone is in the same one as the others.
const momentAt = (s, end) => Date.parse(/T| /.test(s) ? s.replace(" ", "T").replace(/([+-]\d\d)(\d\d)$/, "$1:$2").replace(/(T[\d:.]+)$/, "$1Z") : `${s}T${end ? "23:59:59.999" : "00:00"}Z`);
/** What a widget's schema can't say: what in it goes by something else in it, or by the dashboard's filters. */
function widgetProblems(p, filters) {
  const out = [], data = isObj(p.data) ? p.data : {}, shape = isObj(p.shape) ? p.shape : {};
  const list = (x) => (Array.isArray(x) ? x.filter(isObj) : []);
  const kind = data.kind || shape.kind || "line";
  const filled = p.dataset || p.query;
  if (p.type === "chart") {
    const marks = MARKS[kind];
    if (marks && !filled && !Array.isArray(data[marks])) out.push(`a ${kind} has its ${marks}`);
    if (kind === "histogram" && Array.isArray(data.edges)) {
      if (data.edges.some((n, i) => i && n <= data.edges[i - 1])) out.push("a histogram's edges rise");
      for (const s of list(data.series)) if (Array.isArray(s.values) && s.values.length !== data.edges.length - 1) out.push(`${data.edges.length} edges are of ${data.edges.length - 1} bars, and ${s.name || "a series"} has ${s.values.length}`);
    }
    for (const b of kind === "box" ? list(data.boxes) : []) {
      const five = [b.min, b.q1, b.median, b.q3, b.max];
      if (five.some((n, i) => i && n < five[i - 1])) out.push(`the box ${b.name}: min, q1, median, q3 and max go up`);
    }
    if (marks === "parts") {
      const parts = list(data.parts), id = (x) => x.id || String(x.name);
      const twice = twoOf(parts.map(id));
      const ids = new Set(parts.map(id));
      if (twice !== undefined && parts.some((x) => x.in === twice)) out.push(`two parts are called ${twice}, so give each an id for what's in it`);
      for (const x of parts) if (x.in !== undefined && !ids.has(x.in)) out.push(`the part ${x.name} is in ${x.in}, which isn't one of the parts`);
      const loop = loopIn(new Map(parts.map((x) => [id(x), x.in === undefined ? [] : [x.in]])));
      if (loop !== undefined) out.push(`the part ${loop} is in itself, by way of others`);
    }
    if (kind === "sankey") {
      const next = new Map();
      for (const f of list(data.flows)) next.set(String(f.from), [...(next.get(String(f.from)) || []), String(f.to)]);
      const loop = loopIn(next);
      if (loop !== undefined) out.push(`the flows lead from ${loop} back to ${loop}, and all of them go one way`);
    }
    if (marks === "spans") {
      const spans = list(data.spans), names = new Set(spans.map((s) => String(s.name)));
      for (const s of spans) if (typeof s.start === "string" && typeof s.end === "string" && momentAt(s.end, true) < momentAt(s.start)) out.push(`${s.name} ends before it starts`);
      if (kind === "gantt") {
        for (const s of spans) for (const a of Array.isArray(s.after) ? s.after : []) if (!names.has(String(a))) out.push(`${s.name} comes after ${a}, which isn't in the plan`);
        const loop = loopIn(new Map(spans.map((s) => [String(s.name), (Array.isArray(s.after) ? s.after : []).map(String)])));
        if (loop !== undefined) out.push(`${loop} comes after itself, by way of others`);
      }
    }
  }
  const columns = p.type === "table" && !filled && Array.isArray(data.columns) ? data.columns.map(String) : undefined;
  if (columns) for (const name of Object.keys(isObj(data.formats) ? data.formats : {})) if (!columns.includes(name)) out.push(`formats has ${name}, which isn't one of its columns`);
  for (const id of Object.keys(isObj(data.per) ? data.per : {})) if (filters.get(id)?.multiple === true) out.push(`per has numbers for one ${id} at a time, and that filter takes several`);
  for (const id of Object.keys(isObj(data.per) ? data.per : {})) if (filters.get(id)?.kind === "search") out.push(`per has what to show for each ${id}, and that filter is a search`);
  if (p.ask && !["table", "chart"].includes(p.type) && WIDGETS.has(p.type)) out.push(`ask is for a click on a row or a mark, and a ${p.type} has none: give it buttons`);
  if (p.export && p.type !== "table" && WIDGETS.has(p.type)) out.push("export is for a table's rows");
  const known = (names, text, what) => {
    for (const [, name] of typeof text === "string" ? text.matchAll(/\{([^{}]{1,120})\}/g) : []) if (!names.includes(name) && !filters.has(name)) out.push(`${what} has {${name}}, which is neither a filter nor something that was clicked`);
  };
  if (p.type === "chart") known(["label", "name", "value", ...(OF_MARK[kind] || [])], p.ask, "ask");
  // What a query's answer has for columns, nobody knows here.
  if (columns) known(columns, p.ask, "ask");
  for (const b of list(p.buttons)) known([], b.ask, `the button ${b.label}`);
  return out;
}

function filesOf(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p).split("\\").join("/"));
    }
  };
  walk(dir);
  return out.sort();
}

function validate(dir, kept, notes) {
  const problems = [];
  const files = filesOf(dir);
  const has = (p) => files.includes(p);
  const text = (p) => readFileSync(join(dir, p), "utf8");
  const json = (p) => {
    try {
      return JSON.parse(text(p));
    } catch (e) {
      problems.push(`${p}: not JSON (${e.message})`);
      return undefined;
    }
  };
  const against = (p, id, value = json(p)) => {
    if (value !== undefined) for (const e of check(id, value)) problems.push(`${p}${e.startsWith("/") ? e : ` ${e}`}`);
    return value;
  };

  // The package: its paths and size.
  let bytes = 0;
  for (const p of files) {
    bytes += statSync(join(dir, p)).size;
    if (p.split("/").some((s) => s.startsWith(".") || s === "node_modules")) problems.push(`${p}: no dotfiles, dot-folders or node_modules in a package`);
  }
  if (files.length > FILES_MAX) problems.push(`${files.length} files: ${FILES_MAX} at most`);
  if (bytes > BYTES_MAX) problems.push(`${bytes} bytes: 48 MB at most`);

  const type = MARKERS.find(([m]) => has(m))?.[1] ?? "page";
  let manifest;
  for (const m of ["relic.json", "agentbook.json"]) if (has(m)) manifest ??= against(m, "relic.schema.json");

  // Draft: AGENTS.md, for a design system and for what follows one. One that a script wrote says what the package has now.
  const agentsIn = () => {
    if (!has("AGENTS.md") || problems.length) return;
    const due = agentsMdOf(files, (p) => (has(p) ? json(p) : undefined)), at = manifest?.design?.files;
    if (isWritten(text("AGENTS.md"))) { if (due !== null && text("AGENTS.md") !== due) problems.push("AGENTS.md is out of step with the package: node scripts/agents-md.mjs writes it again"); }
    else if (type !== "design-system" && at && !text("AGENTS.md").includes(at)) problems.push(`AGENTS.md doesn't name ${at}, which the package follows`);
  };
  // Draft: what a design system gives a doc, a sheet, a whiteboard and a dashboard's grid, in its group of tokens `relic`.
  const givenIn = (at, tokens) => {
    const given = new Map(tokens.filter((t) => t.name?.startsWith("relic-")).map((t) => [t.name.slice(6), t]));
    for (const [name, t] of given) {
      if (!Object.hasOwn(GIVEN, name)) kept.push(`${at}design.tokens.json: ${t.id}, which nothing is drawn with`);
      else if (t.type !== GIVEN[name]) problems.push(`${at}${t.id} is a ${t.type}, where a ${GIVEN[name]} goes`);
    }
    const colors = COLORS.filter((name) => given.has(name)), lacks = ["ground", "text"].filter((name) => !given.has(name));
    if (colors.length && lacks.length) problems.push(`${at}design.tokens.json: relic has ${colors.slice(0, 3).join(", ")} and no ${lacks.join(" or ")}. A reader takes no color without both`);
    for (let n = 2; n <= 8; n++) if (given.has(`series-${n}`) && !given.has(`series-${n - 1}`)) problems.push(`${at}design.tokens.json: relic.series.${n} has no ${n - 1} before it, so a chart ends there`);
  };
  // Draft: a design system's tokens, at the package's top or in the copy a relic follows. tokens.css says what they do.
  const tokensIn = (at, marker) => {
    const from = (p) => `${at}${p}`, css = from("tokens.css");
    if (has(css) && /@import\b|url\(\s*["']?\s*(https?:)?\/\//i.test(text(css))) problems.push(`${css} loads from the web: take those files in`);
    for (const f of marker?.fonts || []) if (typeof f?.file === "string" && !has(from(f.file))) problems.push(`design-system.json names the font ${f.file}, which isn't in the package`);
    if (!has(from("design.tokens.json"))) {
      if (has(from("design.resolver.json"))) problems.push(`${from("design.resolver.json")} has no design.tokens.json beside it`);
      return;
    }
    const before = problems.length, tokens = json(from("design.tokens.json")), resolver = has(from("design.resolver.json")) ? json(from("design.resolver.json")) : null;
    if (problems.length > before) return;
    const made = tokensCss({ tokens, resolver, read: (p) => (has(from(p)) ? json(from(p)) : undefined), fonts: marker?.fonts });
    for (const w of [...made.problems, ...made.hints]) problems.push(`${at}${w}`);
    if (made.problems.length) return;
    givenIn(at, made.tokens);
    if (!has(css)) return problems.push(`${from("design.tokens.json")} has no tokens.css beside it: node scripts/tokens-css.mjs writes one`);
    const said = cssSays(text(css)), due = cssSays(made.css);
    const off = Object.keys(due).filter((k) => said[k] !== due[k] && !(at && k.startsWith("@font-face")));
    for (const k of off.slice(0, 5)) problems.push(`${css} ${said[k] === undefined ? `lacks ${k}` : `says ${k} is ${said[k]}`}; the tokens say ${due[k]}`);
    if (off.length > 5) problems.push(`${css}: ${off.length - 5} more differ from the tokens`);
  };
  if (typeof manifest?.design?.files === "string" && /^ds\/[A-Za-z0-9_-]{1,64}$/.test(manifest.design.files)) {
    const at = manifest.design.files;
    if (type === "design-system") problems.push("relic.json's design is for a relic that follows a design system, and this is one");
    if (!files.some((f) => f.startsWith(`${at}/`))) problems.push(`relic.json's design names ${at}, which isn't in the package`);
    else {
      if (!has(`${at}/tokens.css`)) problems.push(`relic.json's design names ${at}, with no ${at}/tokens.css`);
      tokensIn(`${at}/`);
      const css = has(`${at}/tokens.css`) ? text(`${at}/tokens.css`) : "", { theme } = manifest.design;
      const themes = [...new Set([...css.matchAll(/\[data-theme=["']?([\w-]+)/g)].map(([, name]) => name))];
      if (!DESIGNED.includes(type) || (type === "dashboard" && json("dashboard.json")?.layout === "html")) {
        if (theme !== undefined) notes.push("relic.json's design.theme is for a doc, a sheet, a whiteboard and a dashboard's grid. A page, a canvas and a deck say it with data-theme");
      } else if (css) {
        if (!/--relic-|\.relic-/.test(css)) notes.push(`${at} has no tokens called relic, so this ${type} is drawn as one that follows no system`);
        if (theme !== undefined && !themes.includes(theme)) problems.push(`relic.json's design.theme is ${JSON.stringify(theme)}, and ${at} has ${themes.join(", ") || "one theme, with no name"}`);
      }
    }
  }
  if (has("comments.json")) against("comments.json", "comments.schema.json");

  if (type === "page") {
    if (!has("index.html")) problems.push("a page has an index.html");
    if (has("rows.json")) against("rows.json", "rows.schema.json");
    // Draft: a screen kept from a chat, a page with mcp-app.json beside its index.html.
    if (has("mcp-app.json") || has("mcp-app.html")) {
      if (!has("mcp-app.json")) problems.push("mcp-app.html is a screen kept from a chat, and needs its mcp-app.json");
      else against("mcp-app.json", "mcp-app.schema.json");
      if (!has("mcp-app.html")) problems.push("mcp-app.json has no screen: mcp-app.html isn't in the package");
      else if (/<(?:script|img|iframe|source|video|audio)\b[^>]*\ssrc=["']?(?:https?:)?\/\/|<link\b[^>]*\shref=["']?(?:https?:)?\/\//i.test(text("mcp-app.html"))) problems.push("mcp-app.html loads from the web: take those files in under _web/");
      if (has("index.html") && !text("index.html").includes("mcp-app.html")) problems.push("index.html doesn't play mcp-app.html");
    }
  }

  if (type === "canvas") {
    const c = against("canvas.json", "canvas.schema.json");
    const boards = c ? (Array.isArray(c.artboards) ? c.artboards.map((b) => b.file) : Object.keys(c.boards || {})) : [];
    for (const f of boards) if (!has(f)) problems.push(`canvas.json names ${f}, which isn't in the package`);
    for (const f of c?.order || []) if (!boards.includes(f)) problems.push(`canvas.json's order names ${f}, which isn't a board`);
  }

  if (type === "slides") {
    const d = against("deck.json", "deck.schema.json");
    const ids = files.map((p) => /^slides\/([A-Za-z0-9_-]{1,64})\.html$/.exec(p)?.[1]).filter(Boolean);
    for (const p of files) if (/^slides\/.*\.html?$/.test(p) && !/^slides\/[A-Za-z0-9_-]{1,64}\.html$/.test(p)) problems.push(`${p}: a slide is slides/<id>.html, the id letters, digits, _ and -`);
    for (const id of d?.order || []) if (!ids.includes(id)) problems.push(`deck.json's order names ${id}, with no slides/${id}.html`);
    if (!ids.length) problems.push("a deck needs a slide");
    if (ids.length > 500) problems.push(`${ids.length} slides: 500 at most`);
    for (const id of ids) {
      const html = text(`slides/${id}.html`).replace(/<x-embed\b[\s\S]*?<\/x-embed>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
      const sections = [...html.matchAll(/<section\b([^>]*)>/gi)];
      if (sections.length !== 1) problems.push(`slides/${id}.html has ${sections.length} <section>s: one, and nothing around it`);
      else if (!new RegExp(`\\bid=["']${id}["']`).test(sections[0][1])) problems.push(`slides/${id}.html: its <section> has id="${id}"`);
      if (/<script\b/i.test(html)) problems.push(`slides/${id}.html: a slide runs no script`);
    }
  }

  if (type === "sheet") {
    const s = against("sheet.json", "sheet.schema.json");
    const design = manifest?.design?.files, follows = (p) => typeof design === "string" && (p === "AGENTS.md" || p.startsWith(`${design}/`));
    const other = files.filter((p) => !["sheet.json", "rows.json", "index.html", "relic.json", "agentbook.json", "comments.json"].includes(p) && !follows(p));
    for (const p of other) kept.push(`${p}, a file a Sheet has no use for`);
    let rows = null;
    if (s && has("rows.json")) {
      rows = against("rows.json", "sheet-row.schema.json#/$defs/rowsFile");
      const names = new Set();
      for (const t of s.tabs || []) {
        if (names.has(String(t.name).toLowerCase())) problems.push(`sheet.json: two tabs are called "${t.name}"`);
        names.add(String(t.name).toLowerCase());
      }
      let n = 0;
      for (const [tab, list] of Object.entries(rows || {})) {
        const t = s.tabs.find((x) => x.id === tab);
        if (!t) {
          problems.push(`rows.json has rows for "${tab}", which is no tab of sheet.json`);
          continue;
        }
        const cols = new Set(t.columns.map((c) => c.id));
        list.forEach((r, i) => {
          n++;
          for (const [c, v] of Object.entries(r.cells || {})) {
            if (!cols.has(c)) problems.push(`rows.json, ${t.name}, row ${i + 1}: no column "${c}"`);
            else if (isObj(v) && "formula" in v && !("value" in v)) problems.push(`rows.json, ${t.name}, row ${i + 1}: the formula in "${c}" has no value, which is what a reader shows`);
          }
        });
      }
      if (n > 25000) problems.push(`${n} rows: 25,000 at most`);
    }
    if (s && !problems.length) looksIn(s, rows);
  }

  // Draft: a sheet's charts, conditional formats, merged cells and colors, once their fields are the schemas'.
  function looksIn(s, rows) {
    const letters = (i) => { let t = ""; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) t = String.fromCharCode(65 + ((n - 1) % 26)) + t; return t; };
    const name = (r, c) => `${letters(c)}${r + 1}`;
    const columnAt = (t) => [...t].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
    // An id may be a word every object knows, such as "constructor".
    const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);
    const rowsOf = (t) => own(rows, t.id) || [];
    const holds = (c) => c !== undefined && !(isObj(c) && "formula" in c && c.value == null);
    // B2:D9 counted from 0, open below (B2:D) down to the last row, which may leave none; or what's wrong with it.
    const area = (range, t) => {
      const [, a, b, c, d] = /([A-Z]+)(\d+)(?::([A-Z]+)(\d*))?$/.exec(range), open = !!c && !d;
      const x = { top: b - 1, left: columnAt(a), bottom: open ? Math.max(b - 1, rowsOf(t).length) - 1 : (d || b) - 1, right: columnAt(c || a), open };
      if ((x.bottom < x.top && !open) || x.right < x.left) return `${range} goes from its top left to its bottom right`;
      return x.right >= t.columns.length ? `${range} is past ${t.name}'s last column, ${letters(t.columns.length - 1)}` : x;
    };
    const apart = (a, b) => a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top;
    const TESTS = ["column", "=", "<>", "<", "<=", ">", ">=", "contains", "starts", "ends", "empty"];
    for (const t of s.tabs) {
      const list = rowsOf(t), ids = new Map(t.columns.map((c, i) => [c.id, i]));
      const say = (what) => problems.push(`sheet.json, ${t.name}: ${what}`), sayRow = (r, what) => problems.push(`rows.json, ${t.name}, row ${r + 1}: ${what}`);

      for (const f of t.conditionalFormats || []) {
        const at = area(f.range, t);
        if (typeof at === "string") say(`a conditional format's ${at}`);
        if (!f.when && !f.scale) kept.push(`sheet.json, ${t.name}: a conditional format on ${f.range} of a kind that isn't known`);
        for (const w of [].concat(f.when ?? [])) {
          for (const k of Object.keys(w)) if (!TESTS.includes(k)) kept.push(`sheet.json, ${t.name}: a conditional format on ${f.range} with the test "${k}"`);
          for (const c of [w.column, ...Object.values(w).map((v) => (isObj(v) ? v.column : undefined))]) if (c !== undefined && !ids.has(c)) say(`a conditional format on ${f.range} looks at the column "${c}", which isn't there`);
        }
        const stops = (f.scale || []).map((x) => x.at).filter((n) => n !== undefined);
        if (stops.some((n, i) => i && n <= stops[i - 1])) say(`the scale on ${f.range} has its numbers rise from one color to the next`);
      }

      const merged = [];
      list.forEach((r, i) => {
        for (const c of Object.keys(r.styles || {})) if (!ids.has(c)) sayRow(i, `colors for the column "${c}", which isn't there`);
        for (const [c, size] of Object.entries(r.merged || {})) {
          if (!ids.has(c)) { sayRow(i, `a merged cell in the column "${c}", which isn't there`); continue; }
          const m = { top: i, left: ids.get(c), bottom: i + (size.rows ?? 1) - 1, right: ids.get(c) + (size.columns ?? 1) - 1 }, at = name(m.top, m.left);
          if (m.right >= t.columns.length) sayRow(i, `the merged cell at ${at} is past the last column, ${letters(t.columns.length - 1)}`);
          else if (m.bottom >= list.length) sayRow(i, `the merged cell at ${at} is past the last row, ${list.length}`);
          else merged.push(m);
        }
      });
      // In order of their first rows, so each is held against those that still reach its own.
      let open = [];
      for (const m of merged) {
        open = open.filter((o) => o.bottom >= m.top);
        const over = open.find((o) => !apart(o, m));
        if (over) sayRow(m.top, `the merged cell at ${name(m.top, m.left)} overlaps the one at ${name(over.top, over.left)}`);
        open.push(m);
        for (let r = m.top; r <= m.bottom; r++) for (const c of Object.keys(list[r].cells)) {
          const x = ids.get(c);
          if (x >= m.left && x <= m.right && !(r === m.top && x === m.left)) sayRow(r, `${name(r, x)} holds something that the merged cell at ${name(m.top, m.left)} hides`);
        }
      }

      const places = [], seen = new Set();
      for (const c of t.charts || []) {
        const chart = (what) => say(`the chart ${c.id} ${what}`);
        if (seen.has(c.id)) say(`two charts have the id ${c.id}`);
        seen.add(c.id);
        const [, a, b, d, e] = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(c.at), at = { id: c.id, top: b - 1, left: columnAt(a), bottom: e - 1, right: columnAt(d) };
        if (at.bottom < at.top || at.right < at.left) chart(`lies over ${c.at}, which goes from its top left to its bottom right`);
        const under = list.slice(at.top, at.bottom + 1).flatMap((r, i) => Object.entries(r.cells).filter(([k, v]) => holds(v) && ids.get(k) >= at.left && ids.get(k) <= at.right).map(([k]) => name(at.top + i, ids.get(k))));
        const over = merged.find((m) => !apart(m, at) && holds(own(list[m.top].cells, t.columns[m.left].id)));
        if (under.length) chart(`lies over ${under[0]}, which holds something`);
        else if (over) chart(`lies over part of the merged cell at ${name(over.top, over.left)}, which holds something`);
        for (const o of places) if (!apart(o, at)) chart(`lies over the chart ${o.id}`);
        places.push(at);

        // How many cells a line of them has, once it's one the sheet has.
        const line = (ref, what) => {
          const cut = ref.lastIndexOf("!"), said = cut < 0 ? t.name : ref.slice(0, cut).replace(/^'(.*)'$/, "$1").replace(/''/g, "'");
          const of = s.tabs.find((x) => x.name.toLowerCase() === said.toLowerCase());
          if (!of) return void chart(`takes ${what} from ${ref}, and no tab is called ${said}`);
          const x = area(ref.slice(cut + 1), of);
          if (typeof x === "string") return void chart(`takes ${what} from ${x}`);
          if ((x.open || x.top !== x.bottom) && x.left !== x.right) return void chart(`takes ${what} from ${ref}, which isn't one row or one column`);
          if (rows && !x.open && x.bottom >= rowsOf(of).length) return void chart(`takes ${what} from ${ref}, past ${of.name}'s last row, ${rowsOf(of).length}`);
          const across = x.top === x.bottom && x.left !== x.right, cells = [];
          for (let r = x.top; r <= x.bottom; r++) for (let k = x.left; k <= x.right; k++) cells.push(own(rowsOf(of)[r]?.cells, of.columns[k].id));
          const head = !x.open && x.top === x.bottom ? -1 : rowsOf(of).slice(x.top, x.bottom + 1).findIndex((r) => r.head);
          if (head >= 0) chart(`takes ${what} from ${ref}, which has the header row ${x.top + head + 1} in it`);
          if (cells.length > 1000) chart(`takes ${what} from ${cells.length} cells: 1,000 at most`);
          const number = (v) => typeof (isObj(v) && ("formula" in v || "spill" in v) ? (v = v.value) : v) === "number" || typeof v?.number === "number";
          if ((what === "values" || c.kind === "scatter") && cells.some(holds) && !cells.some(number)) chart(`takes ${what} from ${ref}, which holds no numbers`);
          return cells.length;
        };
        const labels = c.x && line(c.x, "labels");
        for (const x of c.series) {
          const n = line(x.values, "values");
          if (labels && n && n !== labels) chart(`has ${labels} labels in ${c.x} and ${n} values in ${x.values}`);
        }
      }
    }
  }

  if (type === "whiteboard") {
    const b = against("board.json", "board.schema.json");
    const rows = has("rows.json") ? against("rows.json", "rows.schema.json") : {};
    const elements = Object.entries(rows || {}).filter(([p]) => p.startsWith("elements/"));
    if (elements.length > 3000) problems.push(`${elements.length} elements: 3,000 at most`);
    const ids = new Set(elements.map(([p]) => p.slice("elements/".length)));
    for (const [p, el] of elements) {
      for (const e of check("board-element.schema.json", el)) problems.push(`rows.json ${p}${e.startsWith("/") ? e : ` ${e}`}`);
      if (typeof el?.type === "string" && !ELEMENTS.has(el.type)) kept.push(`rows.json ${p}, an element of type "${el.type}"`);
      if (el.type === "arrow") for (const end of [el.from, el.to]) if (typeof end === "string" && !ids.has(end)) problems.push(`rows.json ${p}: joins ${end}, which isn't an element`);
      if (el.type === "image" && /^\/?_blob\//.test(el.src) && !files.some((f) => f.startsWith(el.src.replace(/^\//, "")))) problems.push(`rows.json ${p}: ${el.src} isn't among the package's files`);
    }
    if (rows?.["board/pages"]) for (const e of check("board.schema.json#/$defs/pages", rows["board/pages"])) problems.push(`rows.json board/pages${e}`);
    for (const id of b?.order || []) if (!ids.has(id)) problems.push(`board.json's order names ${id}, which isn't an element`);
    const size = Buffer.byteLength(JSON.stringify(rows || {}));
    if (size > 3.5 * 1024 * 1024) problems.push(`rows of ${size} bytes: 3.5 MB at most`);
  }

  if (type === "dashboard") {
    const d = against("dashboard.json", "dashboard.schema.json");
    if (d) {
      const layout = d.layout || (d.panels ? "grid" : "html");
      if (layout === "html" && !has("index.html")) problems.push("an html dashboard has an index.html, its page");
      if (layout === "grid" && !Array.isArray(d.panels)) problems.push("a grid dashboard has panels");
      const params = d.params || {};
      for (const [id, ds] of Object.entries(d.datasets || {})) {
        const s = ds.source || {};
        const path = s.kind === "file" ? s.path : ds.saved?.path;
        if (path && !has(path)) problems.push(`dashboard.json: datasets.${id} names ${path}, which isn't in the package`);
        if (s.kind === "query") {
          const said = [s.text, s.formula, ...Object.values(s.queries || {})].filter(Boolean).join(" ");
          const used = [...new Set([...said.matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]))].filter((n) => !["from", "to", "interval"].includes(n));
          for (const n of used) {
            const r = s.rules?.[n];
            const pins = (x) => (x?.items ? pins(x.items) : !!(x && (x.enum || x.pattern || ["number", "integer", "boolean"].includes(x.type))));
            if (!pins(r)) problems.push(`datasets.${id}: its query uses $${n}, so source.rules.${n} pins what it may be (enum, pattern, or a number's type)`);
            if (!(n in params)) problems.push(`datasets.${id}: its query uses $${n}, so params.${n} gives its first value`);
            else if (r?.items && !Array.isArray(params[n])) problems.push(`params.${n} begins as ${JSON.stringify(params[n])}, and datasets.${id}'s rule is for a list: [] for none`);
            else if (r?.items?.enum && params[n].some((v) => !r.items.enum.includes(v))) problems.push(`params.${n} begins as ${JSON.stringify(params[n])}, which datasets.${id}'s rule doesn't allow`);
            else if (r?.enum && !r.enum.includes(params[n])) problems.push(`params.${n} begins as ${JSON.stringify(params[n])}, which datasets.${id}'s rule doesn't allow`);
          }
        }
      }
      if (params.range != null && !/^(15m|1h|4h|12h|24h|2d|7d|30d|90d)$/.test(params.range) && !/^[\dTZ:.+-]+\/[\dTZ:.+-]+$/.test(params.range)) problems.push(`params.range is a time range: 7d, or two dates with / between`);
      const panelIds = new Set();
      const filters = new Map((d.panels || []).filter((p) => p.type === "filter").map((p) => [p.id, isObj(p.data) ? p.data : {}]));
      for (const id of Object.keys(params)) if (!filters.has(id)) filters.set(id, {});
      for (const p of d.panels || []) {
        if (panelIds.has(p.id)) problems.push(`panels: two have the id ${p.id}`);
        panelIds.add(p.id);
        if (typeof p.type === "string" && !WIDGETS.has(p.type)) kept.push(`dashboard.json panels.${p.id}, a widget of type "${p.type}"`);
        if (p.dataset && !d.datasets?.[p.dataset]) problems.push(`panels.${p.id}: no dataset ${p.dataset}`);
        for (const why of widgetProblems(p, filters)) problems.push(`panels.${p.id}: ${why}`);
      }
    }
  }

  if (type === "doc") {
    const d = has("doc.json") ? against("doc.json", "doc.schema.json") : null;
    for (const t of d?.tabs || []) if (!has(t.file)) problems.push(`doc.json's tab ${t.id} names ${t.file}, which isn't in the package`);
    for (const m of text("doc.md").matchAll(/\]\((files\/[^)\s]+)\)/g)) if (!has(decodeURIComponent(m[1]))) problems.push(`doc.md names ${m[1]}, which isn't in the package`);
  }

  if (type === "quiz") {
    const q = against("quiz.json", "quiz.schema.json");
    for (const list of ["questions", "cards"]) {
      const ids = new Set();
      for (const x of q?.[list] || []) {
        if (ids.has(x.id)) problems.push(`quiz.json: two ${list} have the id ${x.id}`);
        ids.add(x.id);
      }
    }
    for (const x of q?.questions || []) {
      if (typeof x.kind === "string" && !QUESTIONS.has(x.kind)) kept.push(`quiz.json: ${x.id}, a question of kind "${x.kind}"`);
      if (!["choice", "multi"].includes(x.kind)) continue;
      for (const k of [].concat(x.answer)) if (Number.isInteger(k) && k >= (x.choices || []).length) problems.push(`quiz.json: ${x.id}'s answer is ${k}, with choices 0 to ${(x.choices || []).length - 1}`);
    }
    if (q?.pass > (q?.questions || []).length) problems.push(`quiz.json: pass is ${q.pass}, of ${(q.questions || []).length} questions`);
  }

  // Draft: a 3D model, once its fields are the schema's.
  function modelIn(m) {
    const say = (s) => problems.push(`model.json: ${s}`), idsOf = {};
    for (const list of ["params", "parts", "places", "joints", "tests", "tabs"]) {
      const ids = (idsOf[list] = new Set());
      for (const x of m[list] || []) { if (ids.has(x.id)) say(`two ${list} have the id ${x.id}`); ids.add(x.id); }
    }
    const between = (x, what) => { if (x.min > x.max) say(`${what} goes from ${x.min} to ${x.max}`); else if ((x.value ?? 0) < x.min || (x.value ?? 0) > x.max) say(`${what} is ${x.value ?? 0}, outside ${x.min} to ${x.max}`); };
    for (const x of m.params || []) between(x, `the param ${x.id}`);
    for (const x of m.joints || []) between(x, `the joint ${x.id}`);
    const triangles = {};
    const mesh = (p) => {
      if (p in triangles) return triangles[p];
      if (!has(p)) { problems.push(`model.json names ${p}, which isn't in the package`); return (triangles[p] = null); }
      const b = readFileSync(join(dir, p));
      try { return (triangles[p] = readStl(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).triangles.length / 3); } catch { problems.push(`${p} isn't an STL file`); return (triangles[p] = null); }
    };
    const there = (p) => { if (p && !has(p)) problems.push(`model.json names ${p}, which isn't in the package`); };
    // Every formula, with each param as it is, at its least and at its most.
    const now = Object.fromEntries((m.params || []).map((p) => [p.id, p.value]));
    const sets = [now, ...["min", "max"].map((k) => Object.fromEntries((m.params || []).map((p) => [p.id, p[k] ?? p.value])))];
    const works = (what, f) => { for (const v of sets) try { f(v); } catch (e) { say(`${what}: ${e.message}`); return; } };
    for (const p of m.parts || []) {
      mesh(p.mesh); there(p.source?.file); Object.values(p.files || {}).forEach(there);
      if (p.material && !Object.hasOwn(m.materials || {}, p.material)) say(`${p.id}'s material is ${p.material}, which materials doesn't have`);
      const odd = (p.recipe || []).filter((s) => !["add", "cut", "keep"].includes(s.do ?? "add"));
      for (const s of odd) kept.push(`model.json: a "${s.do}" step in ${p.id}'s recipe`);
      if (p.recipe && !odd.length) works(`${p.id}'s recipe`, (v) => buildPart({ recipe: p.recipe }, v, dryKernel()));
    }
    for (const x of m.places || []) {
      if (!idsOf.parts.has(x.part)) say(`the place ${x.id} is for the part ${x.part}, which parts doesn't have`);
      works(`the place ${x.id}`, (v) => [x.at, x.turn, x.apart].forEach((p) => vec(p, v)));
    }
    for (const x of m.joints || []) {
      works(`the joint ${x.id}`, (v) => vec(x.at, v));
      for (const id of x.moves) if (!idsOf.places.has(id)) say(`the joint ${x.id} moves ${id}, which places doesn't have`);
    }
    for (const x of m.tests || []) {
      if (x.part && !idsOf.parts.has(x.part)) say(`the test ${x.id} is of the part ${x.part}, which parts doesn't have`);
      works(`the test ${x.id}`, (v) => [...(x.hold || []), ...(x.push || [])].forEach((s) => [s.at, s.reach, s.force].forEach((p) => vec(p, v))));
      for (const k of Object.keys(x.with || {})) if (!idsOf.params.has(k)) say(`the test ${x.id} was worked out with ${k}, which params doesn't have`);
      if (!x.field) continue;
      const n = mesh(x.field.mesh);
      there(x.field.values);
      if (n !== null && has(x.field.values)) { const size = statSync(join(dir, x.field.values)).size; if (size !== n * 4) problems.push(`${x.field.values} has ${size} bytes: ${x.field.mesh}'s ${n} triangles take ${n * 4}`); }
    }
    for (const x of m.tabs || []) there(x.file);
    const filled = new Set();
    for (const s of m.build?.steps || []) {
      for (const id of s.parts || []) if (!idsOf.parts.has(id)) say(`the step "${s.title}" names the part ${id}, which parts doesn't have`);
      for (const id of s.places || []) { if (!idsOf.places.has(id)) say(`the step "${s.title}" fills ${id}, which places doesn't have`); if (filled.has(id)) say(`two steps fill ${id}`); filled.add(id); }
    }
    if (filled.size) for (const id of idsOf.places) if (!filled.has(id)) say(`no step fills ${id}`);
    const all = Object.values(triangles).reduce((s, n) => s + (n || 0), 0);
    if (all > 1_000_000) problems.push(`${all} triangles in its parts: 1,000,000 at most`);
    there(m.source?.file);
    const pixels = m.scene ? sceneIn(m.scene) : 0;
    if (m.poster && has(m.poster)) { const p = pictureOf(readFileSync(join(dir, m.poster))); if (!p || /radiance/.test(p.type)) problems.push(`${m.poster} isn't a PNG, a JPEG or a WebP picture`); } else there(m.poster);
    if (pixels > 100_000_000) problems.push(`${pixels} pixels of pictures: 100 million at most`);
  }

  // Its scene. Gives the pixels of all its pictures.
  function sceneIn(s) {
    const say = (x) => problems.push(`model.json: ${x}`), idsOf = {};
    for (const list of ["lights", "looks", "variants", "views", "notes"]) {
      const ids = (idsOf[list] = new Set());
      for (const x of s[list] || []) { if (ids.has(x.id)) say(`two ${list} have the id ${x.id}`); ids.add(x.id); }
    }
    const there = (p) => { if (p && !has(p)) { problems.push(`model.json names ${p}, which isn't in the package`); return false; } return !!p; };
    let pixels = 0;
    const picture = (what, p) => {
      if (!p) return problems.push(`${what} isn't a PNG, a JPEG, a WebP or an HDR picture`);
      if (p.width > 4096 || p.height > 4096) problems.push(`${what} is ${p.width} × ${p.height}: 4,096 a side at most`);
      pixels += p.width * p.height;
      return p;
    };
    if (!there(s.file)) return 0;
    let f;
    try { f = factsOf(readGlb(readFileSync(join(dir, s.file)))); } catch (e) { problems.push(`${s.file}: ${e.message}`); return 0; }
    for (const u of f.outside) problems.push(`${s.file} loads ${u}: a .glb has its pictures and buffers inside`);
    for (const x of f.needed) if (!NEEDS.includes(x)) problems.push(`${s.file} needs ${x}, which a reader may not have: export it without, or with a fallback`);
    for (const x of f.used) if (!NEEDS.includes(x)) kept.push(`${s.file}: ${x}, with the file's own fallback in its place`);
    f.pictures.forEach((p, i) => { if (!p.uri) picture(`${s.file}'s picture ${p.name || i}`, p.broken || /radiance/.test(p.type) ? null : p); });
    if (f.triangles > 5_000_000) problems.push(`${s.file} draws ${Math.round(f.triangles)} triangles: 5,000,000 at most`);
    // A name the scene uses is one of the file's, and only one thing's.
    const named = (name, among, what) => { const n = among.filter((x) => x === name).length; if (!n) say(`${what} ${name}, which ${s.file} doesn't have`); else if (n > 1) say(`${what} ${name}, which ${n} things in ${s.file} are called`); };
    for (const x of s.lights || []) if (x.node) named(x.node, f.lights.map((l) => l.name), `the light ${x.id} is the light`);
    const seen = new Set();
    const textures = (c) => Object.entries(c).filter(([k]) => k.endsWith("Map")).map(([, t]) => (typeof t === "string" ? t : t.file));
    const materials = (list, whose) => { for (const [name, c] of Object.entries(list || {})) { named(name, [...new Set(f.materials)], `${whose} the material`); for (const t of textures(c)) if (!seen.has(t)) { seen.add(t); if (there(t)) picture(t, pictureOf(readFileSync(join(dir, t)))); } } };
    const surround = (e) => { if (!e?.file || seen.has(e.file)) return; seen.add(e.file); if (!there(e.file)) return; const p = picture(e.file, pictureOf(readFileSync(join(dir, e.file)))); if (p && p.width !== p.height * 2) problems.push(`${e.file} is ${p.width} × ${p.height}: the surroundings are twice as wide as high`); };
    materials(s.materials, "the scene changes"); surround(s.environment);
    for (const l of s.looks || []) { materials(l.materials, `the look ${l.id} changes`); surround(l.environment); for (const id of Object.keys(l.lights || {})) if (!idsOf.lights.has(id)) say(`the look ${l.id} changes the light ${id}, which lights doesn't have`); }
    for (const v of s.variants || []) { materials(v.materials, `the variant ${v.id} changes`); if (v.variant) named(v.variant, f.variants, `the variant ${v.id} is the file's`); }
    for (const p of s.play || []) named(p.clip, f.clips, "play has the animation");
    for (const n of s.notes || []) if (n.on) named(n.on, f.nodes, `the note ${n.id} is on`);
    const o = s.orbit || {}, turn = (a, b) => ((((a - b) % 360) + 540) % 360) - 180;
    for (const k of ["round", "up"]) if (o[k] && o[k][0] > o[k][1]) say(`orbit.${k} goes from ${o[k][0]} to ${o[k][1]}`);
    if (o.near > o.far) say(`orbit goes from ${o.near} m to ${o.far} m`);
    for (const v of s.views || []) {
      if (v.camera) named(v.camera, f.cameras, `the view ${v.id} is from the camera`);
      if (v.look && !idsOf.looks.has(v.look)) say(`the view ${v.id} goes with the look ${v.look}, which looks doesn't have`);
      for (const c of Object.keys(v.at || {})) named(c, f.clips, `the view ${v.id} goes with the animation`);
      if (!v.from) continue;
      const d = v.from.map((x, i) => x - v.to[i]), far = Math.hypot(...d);
      if (!far) { say(`the view ${v.id} looks from where it looks to`); continue; }
      const up = (Math.asin(d[1] / far) * 180) / Math.PI, round = (Math.atan2(d[0], d[2]) * 180) / Math.PI, mid = o.round && (o.round[0] + o.round[1]) / 2;
      if (far < (o.near ?? 0) - 0.001 || far > (o.far ?? Infinity) + 0.001 || (o.up && (up < o.up[0] - 0.1 || up > o.up[1] + 0.1)) || (o.round && Math.abs(turn(round, mid)) > (o.round[1] - o.round[0]) / 2 + 0.1)) say(`the view ${v.id} is outside orbit: ${far.toFixed(2)} m away, ${up.toFixed(0)}° up, ${round.toFixed(0)}° round`);
    }
    return pixels;
  }

  if (type === "motion") {
    const m = against("motion.json", "motion.schema.json");
    const ids = new Set();
    for (const x of m?.scenes || []) {
      if (ids.has(x.id)) problems.push(`motion.json: two scenes have the id ${x.id}`);
      ids.add(x.id);
      const file = [`scenes/${x.id}.svg`, `scenes/${x.id}.html`].find(has);
      if (!file) problems.push(`motion.json names the scene ${x.id}, with no scenes/${x.id}.svg or .html`);
      else if (/\b(setTimeout|setInterval|requestAnimationFrame|Math\.random|Date\.now)\b/.test(text(file))) problems.push(`${file} keeps a time of its own: a scene draws from the time alone`);
      if (x.at + x.for > m.duration + 0.001) problems.push(`motion.json: ${x.id} runs past the duration of ${m.duration} s`);
    }
    if (m?.poster > m?.duration) problems.push(`motion.json: poster is past the duration of ${m.duration} s`);
    for (const k of ["captions", "audio"]) if (m?.[k] && !has(m[k])) problems.push(`motion.json names ${m[k]}, which isn't in the package`);
    if (m?.captions && has(m.captions) && !/^\uFEFF?WEBVTT/.test(text(m.captions))) problems.push(`${m.captions} starts with the line WEBVTT`);
  }

  if (type === "design-system") {
    const d = against("design-system.json", "design-system.schema.json");
    if (!has("design.tokens.json") && !has("README.md")) problems.push("a design system has a design.tokens.json, a README.md or both");
    if (!has("design.tokens.json") && has("tokens.json")) problems.push("tokens.json is claude.ai's own layout: node scripts/claude-tokens.mjs writes design.tokens.json from it");
    tokensIn("", d);
    const made = [...new Set(files.map((p) => /^components\/([^/]+)\/(?:preview\.html|README\.md)$/.exec(p)?.[1]).filter(Boolean))];
    for (const c of made) if (check("design-system.schema.json#/$defs/component", c).length) problems.push(`components/${c}: a component's name starts with a letter, then letters, digits and _`);
    for (const c of d?.components || []) if (!made.includes(c)) problems.push(`design-system.json names the component ${c}, with no components/${c}/preview.html or README.md`);
    for (const c of made.filter((c) => has(`components/${c}/preview.html`))) {
      const p = `components/${c}/preview.html`, html = text(p);
      if (/<(?:script|img|iframe|source|video|audio)\b[^>]*\ssrc=["']?(?:https?:)?\/\/|<link\b[^>]*\shref=["']?(?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\//i.test(html)) problems.push(`${p} loads from the web: take those files in`);
      for (const [, to] of html.matchAll(/<(?:link|script|img)\b[^>]*\s(?:href|src)=["']([^"'#?]+)/gi)) {
        if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(to)) continue;
        const file = join(dirname(p), decodeURIComponent(to)).split("\\").join("/");
        if (!has(file)) problems.push(`${p} loads ${file}, which isn't in the package`);
      }
    }
    for (const l of d?.libraries || []) if (l.file && !has(l.file)) problems.push(`design-system.json: the library ${l.name} is ${l.file}, which isn't in the package`);
    const folders = new Set(files.map((p) => /^assets\/([^/]+)\/./.exec(p)?.[1]).filter(Boolean));
    for (const [g, group] of Object.entries(d?.assetGroups || {})) {
      const uploads = Object.values(isObj(group?.files) ? group.files : {});
      for (const f of uploads) if (typeof f?.blob === "string" && !files.some((p) => p.startsWith(`_blob/${f.blob}.`) || p === `_blob/${f.blob}`)) problems.push(`design-system.json: ${g}'s ${f.name} is the upload ${f.blob}, which isn't in the package`);
      if (uploads.length) folders.add(g);
      for (const name of group?.order || []) if (!has(`assets/${g}/${name}`) && !uploads.some((f) => f?.name === name)) problems.push(`design-system.json's order for ${g} names ${name}, which isn't in assets/${g}/`);
    }
    for (const g of d?.groups || []) if (!folders.has(g)) problems.push(`design-system.json names the group ${g}, with nothing in assets/${g}/`);
  }

  if (type === "model") {
    const m = against("model.json", "model.schema.json");
    if (m && !problems.length) modelIn(m);
  }

  agentsIn();
  return { type, files: files.length, problems };
}

const dirs = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(join(root, "examples")).map((d) => join(root, "examples", d)).filter((d) => statSync(d).isDirectory());
let failed = 0;
for (const dir of dirs) {
  if (!existsSync(dir)) {
    console.log(`✗ ${dir}: not there`);
    failed++;
    continue;
  }
  const [kept, notes] = [[], []];
  const { type, files, problems } = validate(dir, kept, notes);
  const name = relative(process.cwd(), dir) || dir;
  console.log(`${problems.length ? "✗" : "✓"} ${name} — ${type}, ${files} file${files === 1 ? "" : "s"}`);
  for (const p of problems) console.log(`    ${p}`);
  for (const k of kept) console.log(`    kept, unknown: ${k}`);
  for (const n of notes) console.log(`    note: ${n}`);
  if (problems.length) failed++;
}
console.log(failed ? `\n${failed} of ${dirs.length} packages have problems.` : `\nAll ${dirs.length} packages are valid.`);
process.exit(failed ? 1 : 0);

#!/usr/bin/env node
// Writes a page to look at a dashboard's own page with, where no host is at hand: its index.html, with the rows of its
// files and a stand-in for the host's `dash`. A browser opens it from disk. Nothing in the package changes.
//
//   node scripts/dash-preview.mjs path/to/package look.html [dataset=rows.csv …]
//
// A query has no rows here, so give it a file of them by the dataset's name. In the page's address, ?dark draws the dark
// theme, ?loading (or connect, declined, error) is what every dataset says, and ?class=Bread sets a filter.

import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

/** A CSV as a host gives it: { columns, rows }, each row an object by column, its cells text and an empty one null. */
export function rowsOf(text, by) {
  const plain = text.replace(/^\uFEFF/, ""), first = plain.split(/[\r\n]/, 1)[0];
  const cut = by || [",", ";", "\t"].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  const lines = [[]];
  // In quotes, a cell may hold what separates cells, a line's end, and "" for a quote.
  for (const [, quoted, bare, end] of plain.matchAll(new RegExp(`(?:"([^"]*(?:""[^"]*)*)"|([^${cut}\\r\\n]*))(${cut}|\\r\\n?|\\n|$)`, "g"))) {
    lines.at(-1).push(quoted === undefined ? bare : quoted.replaceAll('""', '"'));
    if (!end) break;
    if (end !== cut) lines.push([]);
  }
  while (lines.length && !lines.at(-1).some(Boolean)) lines.pop();
  const [names = [], ...rest] = lines.filter((line) => line.length > 1 || line[0]);
  const columns = names.map((name, i) => name.trim() || `column ${i + 1}`);
  return { columns, rows: rest.map((line) => Object.fromEntries(columns.map((c, i) => [c, line[i] || null]))) };
}

// What a dataset's file says: rows, or a value that isn't any.
function read(path, format = /\.(csv|tsv|json)$/i.exec(path)?.[1].toLowerCase()) {
  const text = readFileSync(path, "utf8");
  if (format === "csv" || format === "tsv") return rowsOf(text, format === "tsv" ? "\t" : "");
  if (format !== "json") return { value: text };
  const said = JSON.parse(text), rows = Array.isArray(said) ? said : said?.rows;
  if (!Array.isArray(rows) || !rows.every((r) => r && typeof r === "object" && !Array.isArray(r))) return { value: said };
  return { columns: [...new Set([...(Array.isArray(said.columns) ? said.columns : []), ...rows.flatMap(Object.keys)])], rows };
}

// Runs in the page, before its own scripts. It goes there as text, so it knows only what it's given.
function standIn(given) {
  const root = document.documentElement, draws = new Map(), widths = new Map();
  const says = { loading: undefined, connect: "Its source isn't connected.", declined: "Its source won't answer this.", error: "Its source didn't answer." };
  // The address has bare words for the preview (?dark&error), and filters by name.
  const asked = [...new URLSearchParams(location.search)], ours = asked.filter(([word, value]) => !value && (word in says || word === "dark" || word === "light")).map(([word]) => word);
  const told = ours.find((word) => word in says);
  const data = Object.fromEntries(Object.entries(given.data).map(([id, d]) => [id, d?.rows ? Object.defineProperty(d.rows, "columns", { value: d.columns }) : d?.value]));
  const width = (el) => Math.round(el.getBoundingClientRect().width);
  const sizes = new ResizeObserver((list) => list.forEach(({ target }) => widths.get(target) !== width(target) && draw(target)));
  let due, params = { ...given.params, ...Object.fromEntries(asked.filter(([name]) => !ours.includes(name))) };
  function draw(el) {
    const fn = draws.get(el.dataset.draw);
    if (!fn || !el.isConnected || el.closest("[hidden]") || el.parentElement?.closest("[data-draw]")) return;
    fn(el);
    widths.set(el, width(el));
    sizes.observe(el);
  }
  const again = () => {
    clearTimeout(due);
    due = setTimeout(() => document.querySelectorAll("[data-draw]").forEach(draw));
  };
  root.dataset.theme = ours.find((word) => !(word in says)) || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  given.colors.forEach((color, i) => root.style.setProperty(`--dash-color-${i + 1}`, color));
  addEventListener("DOMContentLoaded", again);
  // A host's sandbox: nothing's stored, and nothing's asked in a dialog.
  for (const name of ["localStorage", "sessionStorage"]) Object.defineProperty(window, name, { get() { throw new DOMException(`A host's sandbox has no ${name}`, "SecurityError"); } });
  Object.assign(window, { alert() {}, confirm: () => false, prompt: () => null, open: () => null });
  window.dash = Object.freeze({
    data(id) {
      const status = !Object.hasOwn(data, id) ? "missing" : told || (data[id] === undefined ? "connect" : "ok");
      return { status, data: status === "ok" ? data[id] : [], message: status === "missing" ? `There's no dataset "${id}".` : says[status], refreshing: false, truncated: false };
    },
    draw: (name, fn) => { if (fn) draws.set(name, fn); again(); },
    params: () => ({ ...params }),
    setParams: (some) => { params = { ...params, ...some }; again(); },
    resetParams: () => { params = { ...given.params }; again(); },
    refresh: again,
    setLink: () => {},
    colors: Object.freeze(given.colors.map((_, i) => `var(--dash-color-${i + 1})`)),
  });
}

/** The page, as text, and the datasets with nothing to show: { page, bare }. rows: files to take some from, by dataset. */
export function preview(dir, rows = {}) {
  const inside = (path) => {
    const at = realpathSync(join(dir, path));
    if (!at.startsWith(realpathSync(dir) + sep)) throw new Error(`${path} isn't in the package`);
    return at;
  };
  const { params = {}, datasets = {} } = JSON.parse(readFileSync(inside("dashboard.json"), "utf8"));
  if (!existsSync(join(dir, "index.html"))) throw new Error("It has no index.html: a grid's panels are drawn by the host");
  const html = readFileSync(inside("index.html"), "utf8");
  for (const id of Object.keys(rows)) if (!Object.hasOwn(datasets, id)) throw new Error(`dashboard.json has no dataset "${id}"`);
  const data = Object.fromEntries(Object.entries(datasets).map(([id, { source, saved }]) => {
    if (rows[id]) return [id, read(rows[id])];
    return [id, source?.kind === "file" ? read(inside(source.path), source.format) : saved?.path ? read(inside(saved.path)) : null];
  }));
  const colors = ["#2a78d6", "#d9730d", "#2e9e6b", "#c2407e", "#7a5bd0", "#a8890c", "#1a93a8", "#8a6552"];
  const script = `(${standIn})(${JSON.stringify({ params, data, colors })})`.replace(/<(?=[!/]|script)/gi, "\\u003c");
  // Its own files, and nothing from the web, as in a host.
  const own = "file: data: blob:", only = `default-src 'none'; script-src 'unsafe-inline' ${own}; style-src 'unsafe-inline' ${own}; img-src ${own}; font-src ${own}; media-src ${own}; form-action 'none'`;
  const first = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${only}"><base href="${pathToFileURL(realpathSync(dir) + sep).href}"><script>${script}</script>`;
  const at = [/<head\b[^>]*>/i, /<html\b[^>]*>/i, /<!doctype\b[^>]*>/i].map((r) => r.exec(html)).find(Boolean), cut = at ? at.index + at[0].length : 0;
  return { page: html.slice(0, cut) + first + html.slice(cut), bare: Object.keys(data).filter((id) => !data[id]) };
}

if (existsSync(process.argv[1] || "") && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [dir, out, ...more] = process.argv.slice(2);
  if (!dir || !out || more.some((m) => !m.includes("="))) {
    console.error("Which package, and where to? node scripts/dash-preview.mjs path/to/package look.html [dataset=rows.csv …]");
    process.exit(2);
  }
  try {
    const at = join(realpathSync(dirname(resolve(out))), basename(out));
    if (at.startsWith(realpathSync(dir) + sep)) throw new Error("Put it outside the package, which it's no part of");
    const { page, bare } = preview(dir, Object.fromEntries(more.map((m) => [m.slice(0, m.indexOf("=")), m.slice(m.indexOf("=") + 1)])));
    writeFileSync(at, page);
    console.log(`${pathToFileURL(at).href}\n  After it: ?dark or ?light, ?loading, ?connect, ?declined or ?error, a filter as ?class=Bread, and & between two`);
    for (const id of bare) console.log(`  "${id}" has no rows here. To see it with some: ${id}=rows.csv`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

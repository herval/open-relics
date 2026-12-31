// What panels can do besides showing: ask, follow several values or words, and say what's wrong with their data.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DashboardPanel, MultiFilter, RelicView, savedData, SearchFilter, Table } from "@open-relics/react";
import { askOf, fillQuestion } from "../dist/asks.js";
import { choicesOf } from "../dist/filters.js";
import { columnFormats } from "../dist/formats.js";

const render = (type, props) => renderToStaticMarkup(h(type, props));
const orders = {
  columns: ["Customer", "City", "Amount", "Day", "State"],
  rows: [
    ["Café Lindero", "Porto", 1840.5, "2026-12-03", { status: "ok", text: "Sent" }],
    ["Pier 9", "Lisbon", 960, "2026-12-04", { status: "warn", text: "Packing" }],
    ["Nora's", "Braga", 745.25, "2026-12-09", { status: "ok", text: "Sent" }],
  ],
};

test("a question has what was clicked in it, and else what the filters are on", () => {
  const about = { label: "Mar", name: "Porto", value: 12, city: "Faro" };
  const params = { city: "Braga", shops: ["Quay", "Hill"], none: null, no: [], constructor: "x" };
  assert.equal(fillQuestion("Why {label}, {name}: {value}?", about, params), "Why Mar, Porto: 12?");
  assert.equal(fillQuestion("In {city} and {shops}", about, params), "In Faro and Quay, Hill");
  assert.equal(fillQuestion("In {city}", {}, params), "In Braga");
  assert.equal(fillQuestion("Of {none}, of {no}", about, params), "Of all, of all");
  assert.equal(fillQuestion("Of {toString} and {other}", about, params), "Of toString and other");
  // What's put in isn't looked through again, and all of it stays one line.
  assert.equal(fillQuestion("On {label}", { label: "{city}\n\nnow" }, params), "On {city} now");
  assert.equal(fillQuestion("{label}", { label: "x".repeat(9000) }, params).length, 1000);
});

test("a panel asks only where the app takes questions", () => {
  const panel = { id: "p", type: "chart", ask: "Why {label}?" };
  assert.equal(askOf(panel.ask, panel, {}, {}), undefined);
  assert.equal(askOf(undefined, panel, {}, { ask() {} }), undefined);
  assert.equal(askOf({}, panel, {}, { ask() {} }), undefined);
  const asked = [];
  askOf(panel.ask, panel, { city: "Faro" }, { ask: (question) => asked.push(question) }).send({ label: 3 }, { label: "3 k" });
  assert.deepEqual(asked, [{ text: "Why 3 k?", panelId: "p", params: { city: "Faro" }, about: { label: 3 } }]);
  const drafts = [];
  askOf(panel.ask, panel, {}, { draftMessage: (text) => drafts.push(text) }).send({ label: "Mar" });
  assert.deepEqual(drafts, ["Why Mar?"]);
  const table = { id: "t", type: "table", title: "Orders", data: orders, ask: "What about {Customer}?", buttons: [{ label: "Sum up", ask: "Sum up the orders." }, { label: "", ask: "x" }, "no", { label: "Nothing" }] };
  const quiet = render(DashboardPanel, { panel: table });
  assert.doesNotMatch(quiet, /data-asks|or-row-ask|Sum up/);
  const asks = render(DashboardPanel, { panel: table, host: { ask() {} } });
  assert.match(asks, /<tr data-asks="" title="What about Café Lindero\?"/);
  assert.match(asks, /<button type="button" class="or-row-ask">Café Lindero<\/button>/);
  assert.match(asks, /<button type="button" title="Sum up the orders\.">Sum up<\/button>/);
  assert.equal(asks.match(/<div class="or-actions or-asks">.*?<\/div>/)[0].match(/<button/g).length, 1);
});

test("saved data keeps the rows of any value that's picked", () => {
  const panel = { id: "t", type: "table", data: { ...orders, total: 40, match: { city: "City" } } };
  const names = (params, searches) => savedData(panel, params, searches).rows.map(([name]) => name);
  assert.deepEqual(names({ city: ["Porto", "Braga"] }), ["Café Lindero", "Nora's"]);
  assert.deepEqual(names({ city: ["Porto"] }), names({ city: "Porto" }));
  for (const all of [null, [], undefined]) assert.equal(names({ city: all }).length, 3);
  // How many there are in all isn't so of some of them.
  assert.equal(savedData(panel, { city: [] }).total, 40);
  assert.equal(savedData(panel, { city: ["Porto"] }).total, undefined);
});

test("a search finds words in any order, with accents or without", () => {
  const find = (words, column = "*") => savedData({ id: "t", type: "table", data: { ...orders, match: { find: column } } }, { find: words }, new Set(["find"])).rows.map(([name]) => name);
  assert.deepEqual(find("cafe"), ["Café Lindero"]);
  assert.deepEqual(find("  SENT porto "), ["Café Lindero"]);
  assert.deepEqual(find("sent"), ["Café Lindero", "Nora's"]);
  assert.deepEqual(find("sent", "Customer"), []);
  assert.equal(find("   ").length, 3);
  assert.equal(find("").length, 3);
  const objects = savedData({ id: "t", type: "table", data: { columns: ["Name"], rows: [{ Name: "One" }, { Name: "Two" }], match: { find: "*" } } }, { find: "tw" }, new Set(["find"]));
  assert.deepEqual(objects.rows, [{ Name: "Two" }]);
});

test("numbers for one choice at a time say so when several are picked", () => {
  const panel = { id: "m", type: "metric", data: { value: 10, per: { city: { Porto: { value: 4 } } } } };
  assert.equal(savedData(panel, { city: ["Porto"] }).value, 4);
  const several = savedData(panel, { city: ["Porto", "Faro"] });
  assert.equal(several.value, 10);
  assert.equal(several.state.status, "partial");
  assert.equal(savedData(panel, { city: [] }).state, undefined);
});

test("a filter takes several where every query that has it does", () => {
  const panel = { id: "city", type: "filter", data: { values: ["Porto", "Faro"], multiple: true } };
  const of = (...rules) => choicesOf(panel, { datasets: Object.fromEntries(rules.map((city, i) => [i, { source: { kind: "query", rules: { city } } }])), panels: [] });
  assert.equal(of().multiple, true);
  assert.equal(of().none, null);
  const lists = of({ items: { enum: ["Porto"] } });
  assert.deepEqual([lists.multiple, lists.none, lists.values, lists.all], [true, [], ["Porto"], "All"]);
  assert.equal(of({ items: { enum: ["Porto"] }, minItems: 1 }).all, undefined);
  assert.equal(of({ items: { enum: ["Porto"] } }, { enum: ["Porto", null] }).multiple, false);
  assert.equal(choicesOf({ id: "q", type: "filter", data: { kind: "search" } }, { datasets: { a: { source: { rules: { q: { pattern: "[a-z ]*" } } } } }, panels: [] }).none, "");
  const html = render(MultiFilter, { label: "City", values: ["Porto", "Faro"], picked: ["Faro"], all: "All", onChange() {} });
  assert.match(html, /aria-pressed="false">All.*aria-pressed="false">Porto.*aria-pressed="true">Faro/);
  // Where one has to be picked, the last can't be taken away.
  assert.match(render(MultiFilter, { label: "City", values: ["Porto", "Faro"], picked: ["Faro"], onChange() {} }), /aria-pressed="true" disabled="">Faro/);
  assert.match(render(SearchFilter, { label: "Find", value: "tea", hint: "A name", onChange() {} }), /role="search".*type="search".*placeholder="A name".*value="tea"/);
});

test("columns show money, shares and days, and are still sorted by what they are", () => {
  const formats = { Amount: { kind: "currency", currency: "EUR" }, Day: { kind: "date" }, Share: { kind: "percent" }, N: { kind: "number", decimals: 1 }, At: { kind: "datetime" }, Bad: { kind: "currency", currency: "euro" } };
  const [amount, day, share, n, at, bad, none] = columnFormats(formats, ["Amount", "Day", "Share", "N", "At", "Bad", "constructor"], "en-US");
  assert.equal(amount(1840.5), "€1,840.50");
  assert.equal(amount("12"), "€12.00");
  assert.equal(amount("n/a"), undefined);
  assert.equal(day("2026-12-03"), "Dec 3, 2026");
  assert.equal(day("2026-12-03T23:30:00-03:00"), "Dec 3, 2026");
  assert.equal(day("soon"), undefined);
  assert.equal(share(0.125), "12.5%");
  assert.equal(n(1234), "1,234.0");
  assert.match(at("2026-12-03T09:30"), /Dec 3, 2026, 9:30/);
  assert.equal(bad, undefined);
  assert.equal(none, undefined);
  const html = render(Table, { data: { ...orders, sort: "-Amount", formats }, locale: "pt-BR" });
  assert.match(html.replaceAll("\u00a0", " "), /€ 1\.840,50.*€ 960,00.*€ 745,25/);
});

test("a panel says why it has no data, or that some of it is missing", () => {
  const panel = (state) => ({ id: "m", type: "metric", data: { value: 10, state }, buttons: [{ label: "Ask", ask: "Why?" }] });
  const host = { ask() {} };
  const denied = render(DashboardPanel, { panel: panel({ status: "denied" }), host, retry() {} });
  assert.match(denied, /role="status".*You don’t have access to this data\./);
  assert.doesNotMatch(denied, /<button|>10</);
  assert.match(render(DashboardPanel, { panel: panel({ status: "slow" }), host, retry() {} }), /too long.*<button type="button">Retry/);
  assert.doesNotMatch(render(DashboardPanel, { panel: panel({ status: "slow" }), host }), /<button/);
  const partial = render(DashboardPanel, { panel: panel({ status: "partial", text: "Hill is missing." }), host });
  assert.match(partial, />10.*role="note"[^>]*>Hill is missing\..*Ask/s);
  // One that nobody knows is no reason to hide what there is.
  assert.match(render(DashboardPanel, { panel: panel({ status: "tired", text: "x" }), host }), />10/);
});

test("more rows and a file are the app's to give", () => {
  const panel = { id: "t", type: "table", export: true, data: { ...orders, more: true, total: 40 } };
  const alone = render(DashboardPanel, { panel });
  assert.match(alone, /The first 3 of 40 rows\./);
  assert.doesNotMatch(alone, /Load more|Export/);
  const full = render(DashboardPanel, { panel, host: { loadRows: async () => ({ rows: [] }), exportRows() {} } });
  assert.match(full, /Load more.*Export/);
  assert.doesNotMatch(render(DashboardPanel, { panel: { ...panel, export: undefined, data: orders }, host: { loadRows: async () => ({ rows: [] }), exportRows() {} } }), /Load more|Export|The first/);
});

test("a dashboard's search and its several choices reach its panels", () => {
  const files = (params) => ({
    "dashboard.json": JSON.stringify({ title: "Orders", layout: "grid", datasets: {}, params, panels: [
      { id: "city", type: "filter", data: { values: ["Porto", "Lisbon", "Braga"], multiple: true } },
      { id: "find", type: "filter", title: "Find", data: { kind: "search" } },
      { id: "orders", type: "table", data: { ...orders, match: { city: "City", find: "*" } } },
    ] }),
  });
  const html = render(RelicView, { files: files({ city: ["Porto", "Lisbon"], find: "pack" }) });
  assert.match(html, /Pier 9/);
  assert.doesNotMatch(html, /Lindero|Nora/);
});

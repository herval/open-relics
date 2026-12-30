import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RelicView } from "@open-relics/react";

const draw = (sheet, rows) =>
  renderToStaticMarkup(
    createElement(RelicView, { files: { "sheet.json": JSON.stringify(sheet), "rows.json": JSON.stringify(rows) } }),
  );
// One tab, with the columns a, b, c … as wide as most. `rows` are lists of cells, or whole rows.
function tab(rows, more = {}, columns = {}) {
  const wide = Math.max(...rows.map((row) => (Array.isArray(row) ? row.length : 0)), 3);
  const ids = Array.from({ length: wide }, (_, i) => String.fromCharCode(97 + i));
  const list = rows.map((row) =>
    Array.isArray(row) ? { cells: Object.fromEntries(row.flatMap((v, i) => (v === null ? [] : [[ids[i], v]]))) } : row,
  );
  const sheet = { tabs: [{ id: "t", name: "One", columns: ids.map((id) => ({ id, ...columns[id] })), ...more }] };
  return draw(sheet, { t: list });
}
// The opening tag of the cell that says `words`, and the colors in it.
function cell(html, words) {
  const found = html.match(new RegExp(`<t[dh]([^>]*)><div title="${words.replace(/[$*+?.()]/g, "\\$&")}"`));
  assert.ok(found, `a cell says ${words}`);
  return found[1];
}
function look(html, words) {
  const style = cell(html, words).match(/style="([^"]*)"/)?.[1] ?? "";
  const read = (name) => style.match(new RegExp(`(?:^|;)${name}:([^;]+)`))?.[1];
  return [read("background"), read("color")];
}
const RED = ["#ffd5ce", "#a02f2c"];

test("a cell takes its column's colors, then its row's, then its own, then a conditional format's", () => {
  const html = tab(
    [
      { head: true, cells: { a: "Header" } },
      { cells: { a: "column", b: "plain" } },
      { cells: { a: "row", b: "row too" }, style: { fill: "#eeeeee" } },
      { cells: { a: "own" }, style: { fill: "#eeeeee", color: "#111111" }, styles: { a: { fill: "#123456" } } },
      { cells: { a: "late" }, style: { fill: "#eeeeee", color: "#111111" } },
    ],
    { conditionalFormats: [{ range: "A1:C", when: { "=": "Late" }, style: { fill: "#abcdef" } }] },
    { a: { style: { fill: "red", color: "red" } } },
  );
  assert.deepEqual(look(html, "Header"), [undefined, undefined]);
  assert.deepEqual(look(html, "column"), RED);
  assert.deepEqual(look(html, "plain"), [undefined, undefined]);
  assert.deepEqual(look(html, "row"), ["#eeeeee", "#a02f2c"]);
  assert.deepEqual(look(html, "row too"), ["#eeeeee", "#1f302e"]);
  assert.deepEqual(look(html, "own"), ["#123456", "#111111"]);
  assert.deepEqual(look(html, "late"), ["#abcdef", "#111111"]);
});

test("text reads on any fill, and a hue without one follows the host's text color", () => {
  const styles = {
    navy: { fill: "#102a43" },
    "yellow on navy": { fill: "#102a43", color: "yellow" },
    "middle gray": { fill: "#7f7f7f" },
    "red on green": { fill: "#5fae89", color: "red" },
    "only red": { color: "red" },
  };
  const html = tab(Object.entries(styles).map(([a, style]) => ({ cells: { a }, style })));
  assert.deepEqual(look(html, "navy"), ["#102a43", "#ffffff"]);
  assert.deepEqual(look(html, "yellow on navy"), ["#102a43", "#fff0a3"]);
  assert.deepEqual(look(html, "middle gray"), ["#7f7f7f", "#000000"]);
  assert.deepEqual(look(html, "red on green"), ["#5fae89", "#581a18"]);
  assert.equal(look(html, "only red")[1], "color-mix(in srgb, #db4a45 62%, var(--or-text, #1f302e))");
});

test("nothing but a known hue or #rrggbb reaches the page as a color", () => {
  const odd = ["url(https://example.org/x)", "red;position:fixed", "constructor", "#fff", 12, { hue: "red" }, null];
  const html = tab(
    odd.map((v, i) => ({ cells: { a: "cell " + i }, style: { fill: v, color: v }, styles: { a: v } })),
    {
      conditionalFormats: odd.map((v) => ({ range: "A1:A9", when: { empty: false }, style: { fill: v } })),
      charts: [{ id: "c", at: "E1:H9", series: [{ values: "B1:B2", color: odd[0] }] }],
    },
  );
  assert.doesNotMatch(html, /example\.org|position:fixed|constructor|background:/);
});

test("conditional formats compare what cells hold", () => {
  const day = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
  const cases = [
    // [the cell, the test, whether it passes]
    [5, { ">": 4 }, true],
    [5, { ">": 4, "<=": 4.9 }, false],
    [{ formula: "=1+4", value: 5 }, { "=": 5 }, true],
    [{ spill: "A1", value: 5 }, { ">=": 5 }, true],
    [{ number: 0.5, shown: "50%" }, { "<": 1 }, true],
    [5, { "=": "5" }, false],
    [5, { "<>": "5" }, true],
    ["Done", { "=": "DONE" }, true],
    ["Done", { "<>": "done" }, false],
    ["Done", { ">": "Aaa" }, false],
    ["Not done", { contains: "DONE", starts: "not", ends: "e" }, true],
    [1234, { contains: "2" }, false],
    [{ date: "2027-01-08" }, { contains: "2027" }, false],
    [[{ user: "u", name: "Ana" }, { user: "v", name: "Ben" }], { contains: "ben" }, true],
    [true, { "=": true }, true],
    [false, { "=": true }, false],
    [true, { "=": 1 }, false],
    [true, { contains: "t" }, false],
    [{ user: "u", name: "Ana" }, { "=": "ana" }, true],
    [{ markdown: "**Not** `done`" }, { "=": "not done", starts: "not d" }, true],
    [{ date: "2027-01-08" }, { "<": { date: "2027-01-09" } }, true],
    [{ date: "2027-01-08" }, { "=": { dateTime: "2027-01-08T00:00" } }, true],
    // A date and one with a time go by their days, two with a time by both.
    [{ dateTime: "2027-01-08T10:00" }, { "=": { date: "2027-01-08" }, "<=": { date: "2027-01-08" } }, true],
    [{ dateTime: "2027-01-08T10:00" }, { ">": { date: "2027-01-08" } }, false],
    [{ date: "2027-01-08" }, { "<": { dateTime: "2027-01-08T10:00" } }, false],
    [{ dateTime: "2027-01-08T10:00" }, { ">": { dateTime: "2027-01-08T09:59:30" } }, true],
    [{ time: "09:30" }, { ">=": { time: "09:30:00" } }, true],
    [{ date: "2027-01-08" }, { ">": 4 }, false],
    [{ date: day(-3) }, { "<": { today: 0 } }, true],
    [{ date: day(3) }, { "<": { today: 0 } }, false],
    [{ date: day(3) }, { ">": { today: 0 }, "<": { today: 7 } }, true],
    [5, { ">": { column: "b" } }, true],
    [3, { ">": { column: "b" } }, false],
    [5, { ">": { column: "c" } }, false],
    [5, { column: "b", "=": 4 }, true],
    [5, [{ ">": 4 }, { column: "b", ">": 4 }], false],
    [5, { empty: false }, true],
    [5, { column: "c", empty: true }, true],
    [5, { column: "c", "<>": 1 }, false],
    [{ formula: '=IF(TRUE,"")', value: null }, { empty: true }, true],
    [{ formula: '=IF(TRUE,"")', value: null }, { "<>": 1 }, false],
    // A picture or somebody with no name has no words, and is something all the same.
    [{ markdown: "![](files/a.png)" }, { empty: false }, true],
    [{ user: "u", name: "" }, { empty: false }, true],
  ];
  for (const [a, when, passes] of cases) {
    const html = tab([[a, 4]], {
      conditionalFormats: [{ range: "A1", when, style: { fill: "red", color: "red" } }],
    }, { a: { format: "#,##0" } });
    assert.equal(html.includes("background:" + RED[0]), passes, JSON.stringify([a, when]));
  }
});

test("today is the day it is where the sheet is, at any time of it", () => {
  const row = (timeZone) => {
    const day = new Date().toLocaleDateString("sv-SE", { timeZone });
    const cells = { a: { dateTime: day + "T00:05" }, b: { dateTime: day + "T23:55" }, c: { date: day } };
    const columns = Object.keys(cells).map((id) => ({ id }));
    const conditionalFormats = [{ range: "A1:C1", when: { "=": { today: 0 } }, style: { fill: "red" } }];
    return draw({ timeZone, tabs: [{ id: "t", name: "One", columns, conditionalFormats }] }, { t: [{ cells }] });
  };
  // Never the same day in these two.
  for (const zone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"])
    assert.equal(row(zone).match(/background:#ffd5ce/g)?.length, 3, zone);
});

test("a conditional format that can't be read whole is left out", () => {
  const style = { fill: "red" };
  const rules = [
    { range: "A1:A2", when: { "=": "x", top: 3 }, style },
    { range: "A1:A2", when: { column: "z", empty: true }, style },
    { range: "A1:A2", when: { "=": { column: "z" } }, style },
    { range: "A1:A2", when: { column: "a" }, style },
    { range: "A1:A2", when: [], style },
    { range: "A2:A1", when: { "=": "x" }, style },
    { range: "Other!A1", when: { "=": "x" }, style },
    { range: "A1:A2", when: { "=": "x" } },
    { range: "A1:A2", scale: [{ color: "red" }] },
    { range: "A1:A2", bars: { color: "red" } },
    { range: "A1:A2", when: { ">": { today: 1e20 } }, style },
    { range: "A1:A2", when: { "<>": { average: true } }, style },
    { range: "A1:A2", when: { "=": "x" }, style: { fill: "beige", color: "beige" } },
    null,
  ];
  for (const rule of rules)
    assert.doesNotMatch(tab([["x"], ["x"]], { conditionalFormats: [rule] }), /background:/, JSON.stringify(rule));
  // The others still count, the first of them most.
  const html = tab([["x"]], {
    conditionalFormats: [...rules, { range: "A1", when: { "=": "x" }, style: { fill: "#aaaaaa" } }, { range: "A1", when: { "=": "x" }, style: { fill: "#bbbbbb", color: "#222222" } }],
  });
  assert.deepEqual(look(html, "x"), ["#aaaaaa", "#222222"]);
});

test("a scale fills each number between its colors", () => {
  const scale = (...stops) => ({ conditionalFormats: [{ range: "A1:C1", scale: stops }] });
  const row = [[-10, 0, 30, 999]];
  const two = tab(row, scale({ color: "#000000" }, { color: "#ffffff" }));
  assert.deepEqual(["-10", "0", "30"].map((n) => look(two, n)[0]), ["#000000", "#404040", "#ffffff"]);
  assert.deepEqual(look(two, "999"), [undefined, undefined]);
  const three = tab(row, scale({ color: "#ff0000", at: -5 }, { color: "#ffffff", at: 0 }, { color: "#0000ff" }));
  assert.deepEqual(["-10", "0", "30"].map((n) => look(three, n)[0]), ["#ff0000", "#ffffff", "#0000ff"]);
  const halfway = tab([[0, 50, 100]], scale({ color: "#ff0000" }, { color: "#ffffff" }, { color: "#0000ff" }));
  assert.deepEqual(["0", "50", "100"].map((n) => look(halfway, n)[0]), ["#ff0000", "#ffffff", "#0000ff"]);
  const flat = tab([[7, 7, "word"]], scale({ color: "#000000" }, { color: "#ffffff" }));
  assert.equal(look(flat, "7")[0], "#000000");
  assert.equal(look(flat, "word")[0], undefined);
  // A number past a color at either end takes that color, also when all of them are.
  const late = tab([[150, 200]], scale({ color: "#00ff00" }, { color: "#ff0000", at: 100 }));
  assert.deepEqual(["150", "200"].map((n) => look(late, n)[0]), ["#ff0000", "#ff0000"]);
  const early = tab([[-3, -9]], scale({ color: "#00ff00", at: 0 }, { color: "#ffffff" }, { color: "#ff0000" }));
  assert.deepEqual(["-3", "-9"].map((n) => look(early, n)[0]), ["#00ff00", "#00ff00"]);
  // A color that says its number has it, though that's the least there is.
  const zero = tab([[0, 5, 10]], scale({ color: "#ff0000" }, { color: "#ffffff", at: 0 }, { color: "#0000ff" }));
  assert.deepEqual(["0", "5", "10"].map((n) => look(zero, n)[0]), ["#ffffff", "#8080ff", "#0000ff"]);
});

test("a merged cell takes up its columns and rows, and only once", () => {
  const html = tab([
    { cells: { a: "Wide", d: "End" }, merged: { a: { columns: 3 } } },
    { cells: { a: "Tall", b: "b2", c: "c2" }, merged: { a: { rows: 2 }, b: { columns: 1 } } },
    { cells: { b: "b3" }, merged: { a: { columns: 2 }, c: { columns: 40, rows: 40 }, z: { rows: 2 } } },
    ["", "", "", "gone"],
    ["last"],
  ]);
  assert.match(cell(html, "Wide"), /colSpan="3"/);
  assert.match(cell(html, "Tall"), /rowSpan="2"/);
  assert.doesNotMatch(cell(html, "b2"), /Span/);
  // It overlaps the tall one, so it isn't merged. The one past the edges ends there.
  assert.doesNotMatch(cell(html, "b3"), /Span/);
  assert.match(html, /colSpan="2" rowSpan="3"/);
  assert.doesNotMatch(html, /gone/);
  assert.deepEqual([...html.matchAll(/<tr /g)].length, 5);
});

test("a merged cell is drawn on both sides of the frozen rows and says its words in them", () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({ cells: i ? {} : { a: "Group" }, ...(i ? {} : { merged: { a: { rows: 5 } } }) }));
  const html = tab(rows, { frozen: { rows: 2 } });
  assert.deepEqual([...html.matchAll(/rowSpan="(\d)"[^>]*><div title="Group"/g)].map((m) => m[1]), ["2", "3"]);
  assert.equal(html.match(/>Group</g).length, 1);
});

test("a chart reads its labels, names and numbers from cells", () => {
  const sheet = {
    tabs: [
      {
        id: "m",
        name: "It's money",
        columns: [{ id: "a" }, { id: "b", format: "$#,##0" }, { id: "c", format: "$#,##0" }],
        charts: [
          { id: "one", kind: "bar", title: "By month", x: "A2:A", series: [{ values: "B2:B", color: "red" }, { name: "Cost", values: "C2:C" }], at: "E1:H9" },
          { id: "across", x: "B1:C1", series: [{ values: "B2:C2" }], at: "E10:H19" },
        ],
      },
      {
        id: "s",
        name: "Summary",
        columns: [{ id: "a" }],
        charts: [
          { id: "far", title: "From there", x: "'it''s money'!A2:A3", series: [{ values: "'It''s money'!B2:B3" }, { values: "Nowhere!B2:B3" }], at: "A1:D9" },
          { id: "dots", kind: "scatter", x: "'It''s money'!B2:B4", series: [{ values: "'It''s money'!C2:C4" }], at: "A10:D19" },
          { id: "none", title: "Empty", series: [{ values: "Nowhere!B2:B3" }], at: "A20:D29" },
        ],
      },
    ],
  };
  const rows = {
    m: [
      { head: true, cells: { a: "Month", b: { markdown: "**Sales**" }, c: "Spent" } },
      { cells: { a: "Jan", b: 1200, c: { formula: "=B2/2", value: 600 } } },
      { cells: { a: { date: "2027-02-01" }, b: "none yet", c: -300 } },
      { cells: { b: { number: 90, shown: "90 dollars" } } },
    ],
    s: [],
  };
  const html = draw(sheet, rows);
  for (const label of ["Jan, Sales $1,200, Cost $600", "2027-02-01, Sales —, Cost -$300", "Sales $90, Cost —"])
    assert.ok(html.includes(`aria-label="${label}"`), label);
  // The cell just before a row of values names them.
  assert.ok(html.includes('aria-label="Sales, Jan $1,200"') && html.includes('aria-label="Spent, Jan $600"'));
  assert.match(html, /aria-label="By month"/);
  assert.match(html, /fill="#db4a45"/);

  const other = draw({ tabs: [sheet.tabs[1], sheet.tabs[0]] }, rows);
  assert.ok(other.includes('aria-label="Jan, Sales $1,200"'));
  assert.ok(other.includes('aria-label="Spent, x 1200, y 600"') && !other.includes("x 90"));
  assert.equal(other.match(/No chart data/g).length, 1);
});

// What a chart's axis says, from its top down.
const axis = (html) => [...html.matchAll(/or-chart-grid"><\/path><text[^>]*>([^<]*)</g)].map((m) => m[1]).reverse();
const chart = (series, more) => ({ charts: [{ id: "c", kind: "bar", series: series.map((values) => ({ values })), at: "E1:I12", ...more }] });

test("a chart's axis goes by numbers its cells' format can say", () => {
  const says = (format, ...values) => axis(tab(values.map((v) => [v]), chart(["A1:A"]), { a: { format } }));
  assert.deepEqual(says("0", 1, 2, 3), ["3", "2", "1", "0"]);
  assert.deepEqual(says("0", 0.1, 0.4), ["1", "0"]);
  assert.deepEqual(says("$#,##0", 4, 9), ["$10", "$5", "$0"]);
  assert.deepEqual(says("0%", 0.01, 0.02), ["2%", "1%", "0%"]);
  assert.deepEqual(says("0.0", 0.1, 0.3), ["0.3", "0.2", "0.1", "0.0"]);
  assert.deepEqual(says(undefined, 0.1, 0.3), ["0.3", "0.2", "0.1", "0"]);
});

test("a chart says each number as its cell does", () => {
  const rows = [
    [1234567, 0.5, { formula: "=B1*A1", value: 617283.5, format: "$#,##0.00" }],
    [7654321, 0.25, { formula: "=B2*A2", value: 1913580.25, format: "$#,##0.00" }],
  ];
  const html = tab(rows, chart(["A1:A2", "B1:B2", "C1:C2"]), { b: { format: "0%" } });
  assert.ok(html.includes('aria-label="1, 1234567, 50%, $617,283.50"'), "each series in its own format");
  // One axis has no format for three.
  assert.deepEqual(axis(html), ["8000000", "6000000", "4000000", "2000000", "0"]);
  assert.deepEqual(axis(tab(rows, chart(["C1:C2"]))), ["$2,000,000.00", "$1,500,000.00", "$1,000,000.00", "$500,000.00", "$0.00"]);
});

test("a chart's names come from merged cells too", () => {
  const rows = [
    { head: true, cells: { a: "Month", b: "Sales" }, merged: { a: { rows: 2 }, b: { rows: 2 } } },
    { head: true, cells: {} },
    { cells: { a: "Jan", b: 3 } },
    { cells: { a: "Feb", b: 5 } },
  ];
  assert.ok(tab(rows, chart(["B3:B4"], { x: "A3:A4" })).includes('aria-label="Jan, Sales 3"'));
  // To the left of a row of values as well.
  const wide = [{ cells: { a: "North", c: 3, d: 4 }, merged: { a: { columns: 2 } } }, [null, null, null, null]];
  assert.ok(tab(wide, chart(["C1:D1"])).includes('aria-label="1, North 3"'));
});

test("a chart lies over its cells, and after them all when those are too small for it", () => {
  const places = (rows, charts, more) => {
    const html = tab(rows, { charts: charts.map((at, i) => ({ id: "c" + i, title: "Chart " + i, series: [{ values: "A1:A3" }], at })), ...more });
    return [...html.matchAll(/<figure class="or-sheet-chart"(?: style="([^"]*)")?>/g)].map(([, style = ""]) =>
      ["inset-inline-start", "top", "width", "height"].map((key) => Number(style.match(new RegExp(`${key}:([\\d.]+)px`))?.[1])),
    );
  };
  const three = [[1], [2], [3]], after = [NaN, NaN, NaN, NaN];
  assert.deepEqual(places(three, ["D1:F8", "D9:F11", "D12:D30"]), [[414, 42, 348, 276], after, after]);
  assert.deepEqual(places(three, ["B4:C9"]), [[174, 150, 228, 204]]);
  // Far below the last row, each at its own place.
  assert.deepEqual(places(three, ["A301:D312", "A315:D326"]).map(([, top]) => top), [301 * 36 + 6, 315 * 36 + 6]);
  // With the frozen rows on every page, a chart is on the page of its first row.
  const rows = Array.from({ length: 250 }, (_, i) => [i]);
  assert.deepEqual(places(rows, ["D2:F9", "D150:F160"], { frozen: { rows: 3 } }).map(([, top]) => top), [2 * 36 + 6]);
});

test("a cell shows what was typed: a formula, or Markdown with its marks", () => {
  const html = tab([[{ markdown: "**Not** `done`" }, { formula: "=A1", value: { markdown: "**Not** `done`" } }]]);
  assert.match(html, /title="\*\*Not\*\* `done`"/);
  assert.match(html, /title="=A1"/);
});

test("a chart of more cells than it draws says so", () => {
  const rows = Array.from({ length: 1200 }, (_, i) => [i, i % 7]);
  const html = tab(rows, { charts: [{ id: "c", series: [{ values: "A1:A" }], at: "E1:H9" }] });
  assert.match(html, /The first 1,000 of 1,200 values/);
});

test("fields that aren't as the draft has them never keep the cells from showing", () => {
  const odd = [null, 0, "x", [], [null, "x", 3, []], {}, { a: null }, { a: "x" }, { a: [] }, { a: { rows: "x", columns: -3 } }, { a: { rows: 1e9 } }];
  for (const v of odd) {
    const html = tab(
      [{ cells: { a: "Here" }, style: v, styles: v, merged: v }, ["There", "Done", 12]],
      { conditionalFormats: v, charts: v, frozen: v },
      { a: { style: v }, b: { type: "dropdown", options: v, format: v }, c: { format: v } },
    );
    assert.ok(html.includes("Here"), JSON.stringify(v));
  }
  for (const chart of [{ id: "c", series: {}, at: "A5:B9" }, { id: "c", series: [], at: "A5" }, { id: "c", series: [null, { values: 3 }], at: "E1:F3" }, { series: [], at: "A5:B9" }])
    assert.ok(tab([["Here"]], { charts: [chart, chart] }).includes("Here"));
});

test("an amount below zero has its sign before the currency", () => {
  const html = tab([[-310, -0.256, -1200.5]], {}, { a: { format: "$#,##0" }, b: { format: "0.0%" }, c: { format: "#,##0.00 €" } });
  for (const shown of ["-$310", "-25.6%", "-1,200.50 €"]) assert.ok(html.includes(`title="${shown}"`), shown);
});

test("the example with charts draws whole", () => {
  const read = (name) => readFileSync(new URL("../../../examples/sheet-charts/" + name, import.meta.url), "utf8");
  const html = draw(JSON.parse(read("sheet.json")), JSON.parse(read("rows.json")));
  assert.match(cell(html, "Harbor Coffee, first half of 2027"), /colSpan="5"/);
  assert.deepEqual(look(html, "$5,120"), RED);
  assert.deepEqual(look(html, "$4,870"), [undefined, undefined]);
  assert.equal(look(html, "Jun")[0], "#fff0a3");
  assert.match(html, /aria-label="Apr, Planned \$4,600, Actual \$5,120"/);
});

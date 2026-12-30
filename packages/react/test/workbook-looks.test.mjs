// What somebody does to how a sheet looks: colors, merged cells, and charts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applied } from "../dist/editor/rows.js";
import { bookOf, rowsIn, SHAPE, tabIn } from "../dist/editor/workbook/book.js";
import { keyBetween, rangeOf } from "../dist/editor/workbook/cells.js";
import { nextLine, seriesFrom, seriesOf, withKind, withMore, withOne } from "../dist/editor/workbook/chart.js";
import { chartOf, placeBeside, withAnother, withLine } from "../dist/editor/workbook/guess.js";
import { chartsOf } from "../dist/editor/workbook/looks.js";
import { rangeAt, rangeSaid } from "../dist/editor/workbook/refs.js";
import { Room, tidied } from "../dist/editor/workbook/tidy.js";
import { styleOf } from "../dist/sheet-looks.js";
import { calculator } from "./calculator.mjs";
import { example, validate, validateBut } from "./packages.mjs";
import { APPS, pair, sheetOf } from "./workbook-pair.mjs";
import { areaIn, hands, newId, open } from "./workbook-random.mjs";
import { mergedIn, namesIn, together } from "./workbook-two.mjs";

const charts = example("sheet-charts", "sheet.json", "rows.json");
const shapeOf = (files) => JSON.parse(files["sheet.json"]);
const rowsOf = (files) => JSON.parse(files["rows.json"]);
const budget = (kind, more) => ({ kind, tab: "budget", ...more });
const rows = (from, to = from) => Array.from({ length: to - from + 1 }, (_, i) => `r${from + i}`);
const COLUMNS = ["month", "planned", "actual", "left", "books"];

/** What color each cell of a tab has, by its address: "red" behind it, or "red/blue" with blue words. */
function colorsOf(files, tab = 0) {
  const { id, columns } = shapeOf(files).tabs[tab];
  return Object.fromEntries(
    rowsOf(files)[id].flatMap((row, y) =>
      columns.flatMap((column, x) => {
        const { fill = "", color } = styleOf(row, column);
        const said = color ? `${fill}/${color}` : fill;
        return said ? [[`${String.fromCharCode(65 + x)}${y + 1}`, said]] : [];
      }),
    ),
  );
}
/** The cells whose colors are others than they were. */
function changed(was, now) {
  const [before, after] = [colorsOf(was), colorsOf(now)];
  const all = new Set([...Object.keys(before), ...Object.keys(after)]);
  return Object.fromEntries([...all].flatMap((at) => (before[at] === after[at] ? [] : [[at, after[at] ?? ""]])));
}
const each = (cells, color) => Object.fromEntries(cells.split(" ").map((at) => [at, color]));

test("cells, whole rows and whole columns have the colors that somebody picks", () => {
  const sheet = open(charts);
  const style = (rows, columns, to) => sheet.edit(budget("setStyle", { rows, columns, to }));
  const undone = (what) => {
    validate(sheet.files());
    while (sheet.live.undoes) sheet.undo();
    assert.deepEqual(sheet.files(), charts, what);
  };
  // Some cells: each has its own.
  style(rows(4, 5), ["planned", "actual"], { fill: "blue" });
  assert.deepEqual(changed(charts, sheet.files()), each("B4 C4 B5 C5", "blue"));
  assert.deepEqual(rowsOf(sheet.files()).budget[3].styles, { planned: { fill: "blue" }, actual: { fill: "blue" } });
  // The words of one of them, over that.
  style(["r4"], ["planned"], { color: "#7a1f1f" });
  assert.deepEqual(changed(charts, sheet.files()), { ...each("C4 B5 C5", "blue"), B4: "blue/#7a1f1f" });
  style(rows(4, 5), ["planned", "actual"], { fill: null, color: null });
  assert.deepEqual(rowsOf(sheet.files()), rowsOf(charts));
  undone("Cells");

  // A whole column: what's in it now, headers too, and what comes. The title starts in another one.
  style(null, ["books"], { fill: "teal" });
  assert.deepEqual(changed(charts, sheet.files()), each("E2 E3 E4 E5 E6 E7 E8 E9", "teal"));
  assert.deepEqual(shapeOf(sheet.files()).tabs[0].columns[4].style, { fill: "teal" });
  assert.deepEqual(
    rowsOf(sheet.files()).budget.map(({ styles }) => styles?.books),
    [undefined, { fill: "teal" }, ...Array(6).fill(undefined), { fill: "teal" }],
  );
  sheet.edit(budget("insertRows", { after: "r5", rows: [{ id: "new" }] }));
  assert.equal(colorsOf(sheet.files()).E6, "teal");
  sheet.edit(budget("deleteRows", { rows: ["new"] }));
  // In another color, none of that one is left.
  style(null, ["books"], { fill: "#ffeecc" });
  assert.deepEqual(changed(charts, sheet.files()), each("E2 E3 E4 E5 E6 E7 E8 E9", "#ffeecc"));
  style(null, ["books"], { fill: null });
  // Its total was gray, as its row says.
  assert.deepEqual(changed(charts, sheet.files()), { E9: "" });
  undone("A column");
  style(null, ["month"], { fill: "teal" });
  assert.equal(colorsOf(sheet.files()).A1, "teal/#ffffff");
  undone("The title's column");

  // A whole row, which its cells' own go with.
  style(["r9"], null, { fill: "green" });
  assert.deepEqual(changed(charts, sheet.files()), { ...each("A9 B9 C9 E9", "green"), D9: "green/green" });
  assert.deepEqual(rowsOf(sheet.files()).budget[8].style, { fill: "green" });
  style(["r9"], null, { color: "red" });
  assert.deepEqual(rowsOf(sheet.files()).budget[8].styles, undefined);
  undone("A row");

  // Everything.
  style(null, null, { fill: "pink" });
  assert.deepEqual(new Set(Object.values(colorsOf(sheet.files()))), new Set(["pink", "pink/#ffffff", "pink/green"]));
  // The rows that come have it too, so it's the columns', and the two headers'.
  assert.equal(rowsOf(sheet.files()).budget.filter(({ style }) => style).length, 2);
  style(null, null, { fill: null, color: null });
  assert.deepEqual(colorsOf(sheet.files()), {});
  assert.ok(!JSON.stringify(sheet.files()).includes('\\"styles\\"'));
  undone("Everything");
});

test("a cell without a color has none, whatever its row and its column have, and the others keep theirs", () => {
  const sheet = open(charts);
  const style = (rows, columns, to) => sheet.edit(budget("setStyle", { rows, columns, to }));
  // The row of totals is gray.
  style(["r9"], ["actual"], { fill: null });
  assert.deepEqual(changed(charts, sheet.files()), { C9: "" });
  assert.equal(rowsOf(sheet.files()).budget[8].style, undefined);
  style(["r9"], ["actual"], { fill: "gray" });
  assert.deepEqual(changed(charts, sheet.files()), {});
  while (sheet.live.undoes) sheet.undo();

  style(null, ["planned"], { fill: "yellow" });
  const was = sheet.files();
  style(rows(4, 5), ["planned", "actual"], { fill: null });
  assert.deepEqual(changed(was, sheet.files()), each("B4 B5", ""));
  validate(sheet.files());
  assert.equal(shapeOf(sheet.files()).tabs[0].columns[1].style, undefined);
  sheet.undo();
  assert.deepEqual(sheet.files(), was);

  // A row without any, over a column that has one.
  style(["r4"], null, { fill: null });
  assert.deepEqual(changed(was, sheet.files()), { B4: "" });
  // What isn't there, or is no color.
  assert.throws(() => style(["r4"], ["planned"], { fill: "crimson" }), /isn't a color/);
  assert.throws(() => style(["gone"], ["planned"], { fill: "red" }), /row is gone/);
  assert.throws(() => style(["r4"], ["gone"], { fill: "red" }), /column is gone/);
});

test("what a style says beside its colors stays, and so does what's no color", () => {
  const files = {
    "sheet.json": JSON.stringify({
      tabs: [
        {
          ...{ id: "t", name: "T" },
          columns: [
            { id: "a", style: { fill: "red", bold: true } },
            { id: "b", style: { color: "later" } },
          ],
        },
      ],
    }),
    "rows.json": JSON.stringify({
      t: [
        {
          cells: { a: 1, b: 2 },
          style: { size: 12 },
          styles: { a: { fill: "blue", border: 1 }, gone: { fill: "red" } },
        },
        { cells: { a: 1 } },
      ],
    }),
  };
  const sheet = open(files);
  const style = (rows, columns, to) => sheet.edit({ kind: "setStyle", tab: "t", rows, columns, to });
  style(["r1"], ["a"], { fill: null });
  assert.deepEqual(rowsOf(sheet.files()).t, [
    { cells: { a: 1, b: 2 }, style: { size: 12 }, styles: { a: { border: 1 }, gone: { fill: "red" } } },
    { cells: { a: 1 }, styles: { a: { fill: "red" } } },
  ]);
  assert.deepEqual(shapeOf(sheet.files()).tabs[0].columns, [
    { id: "a", style: { bold: true } },
    { id: "b", style: { color: "later" } },
  ]);
  style(["r1"], null, { fill: "green", color: "pink" });
  assert.deepEqual(rowsOf(sheet.files()).t[0], {
    ...{ cells: { a: 1, b: 2 }, style: { size: 12, fill: "green", color: "pink" } },
    styles: { a: { border: 1 }, gone: { fill: "red" } },
  });
  while (sheet.live.undoes) sheet.undo();
  assert.deepEqual(sheet.files(), files);
});

test("cells next to each other are merged into one, which keeps the first thing they held, and come apart again", () => {
  const sheet = open(charts);
  const at = (kind, rows, columns) => sheet.edit(budget(kind, { rows, columns }));
  const cells = (y) => rowsOf(sheet.files()).budget[y - 1];
  const undone = (what) => {
    validate(sheet.files());
    while (sheet.live.undoes) sheet.undo();
    assert.deepEqual(sheet.files(), charts, what);
    assert.deepEqual(
      sheet.said().filter((text) => !text.startsWith("The merged cell keeps")),
      [],
    );
  };
  // What only one of them holds is all there is to keep.
  at("mergeCells", ["r9"], ["left", "books"]);
  assert.deepEqual(cells(9).merged, { left: { columns: 2 } });
  assert.deepEqual(sheet.said(), []);
  undone("Two cells");

  // The first of them that holds something is in the first place then, and what names it goes there.
  sheet.edit(budget("insertRows", { after: "r9", rows: [{ id: "n1" }, { id: "n2" }] }));
  sheet.edit(
    budget("writeCells", {
      cells: [
        ["n1", "planned", "All of it"],
        ["n2", "month", { formula: "=«planned.n1»", value: "All of it" }],
      ],
    }),
  );
  at("mergeCells", ["n1"], ["month", "planned", "actual"]);
  assert.deepEqual(
    [cells(10), cells(11).cells.month.formula],
    [{ cells: { month: "All of it" }, merged: { month: { columns: 3 } } }, "=A10"],
  );
  assert.deepEqual(sheet.said(), []);
  undone("One that's moved");

  // The others' are cleared, and that's said.
  at("mergeCells", rows(4, 5), ["planned", "actual"]);
  assert.deepEqual(cells(4).merged, { planned: { columns: 2, rows: 2 } });
  assert.deepEqual(sheet.said(), ["The merged cell keeps “4200”, and 3 others were cleared."]);
  assert.deepEqual(
    [cells(4).cells.actual, cells(5).cells.planned, cells(5).cells.actual],
    [undefined, undefined, undefined],
  );
  assert.equal(cells(4).cells.left.formula, "=B4-C4", "What named them still does");
  // With more around it, it's one with those.
  at("mergeCells", rows(4, 6), ["planned", "actual", "left"]);
  assert.deepEqual(
    [cells(4).merged, cells(6).cells],
    [{ planned: { columns: 3, rows: 3 } }, { month: "Apr", books: "Closed" }],
  );
  at("mergeCells", rows(5), ["actual", "left"]);
  assert.deepEqual(cells(4).merged, { planned: { columns: 3, rows: 3 } }, "They're one already");
  assert.throws(() => at("mergeCells", rows(6, 7), ["planned", "actual", "left"]), /part of a merged cell/);
  assert.throws(() => at("mergeCells", ["r4", "r6"], ["month"]), /next to each other/);
  assert.throws(() => at("mergeCells", ["r8"], ["month"]), /two cells or more/);
  at("splitCells", ["r5"], ["actual"]);
  assert.deepEqual([cells(4).merged, cells(4).cells.planned], [undefined, 4200]);
  undone("A block");
});

test("the cells of a merged one have its colors once it's taken apart", () => {
  const sheet = open(charts);
  const style = (rows, columns, to) => sheet.edit(budget("setStyle", { rows, columns, to }));
  const at = (kind, rows, columns) => sheet.edit(budget(kind, { rows, columns }));
  style(["r4"], ["actual"], { fill: "red" });
  style(["r4"], ["planned"], { fill: "blue", color: "blue" });
  at("mergeCells", rows(4, 5), ["planned", "actual"]);
  assert.deepEqual(rowsOf(sheet.files()).budget[3].styles, { planned: { fill: "blue", color: "blue" } });
  // Only its first cell's is seen.
  style(rows(4, 5), ["planned", "actual"], { fill: "teal" });
  assert.deepEqual(
    rowsOf(sheet.files())
      .budget.slice(3, 5)
      .map(({ styles }) => styles),
    [{ planned: { fill: "teal", color: "blue" } }, undefined],
  );
  at("splitCells", rows(4, 5), ["planned", "actual"]);
  assert.deepEqual(changed(charts, sheet.files()), each("B4 C4 B5 C5", "teal/blue"));
  validate(sheet.files());
  while (sheet.live.undoes) sheet.undo();
  assert.deepEqual(sheet.files(), charts);
  // The title's are its row's, which its cells have anyway.
  at("splitCells", ["r1"], ["left"]);
  assert.deepEqual([changed(charts, sheet.files()), rowsOf(sheet.files()).budget[0].styles], [{}, undefined]);
});

/* ---------- charts ---------- */

const areaAt = (text) => {
  const [a, b = a] = text.split(":").map((one) => /^([A-Z])(\d*)$/.exec(one).slice(1));
  return { top: a[1] - 1, bottom: b[1] - 1, left: a[0].charCodeAt() - 65, right: b[0].charCodeAt() - 65 };
};
// A chart as a file has it, but for its place in the list.
function chartSaid(book, tab, { "#": _, id: __, ...chart }) {
  const said = (range) => range && rangeSaid(range, tab.id, book);
  const series = seriesOf(chart).map(([, { "#": _, ...one }]) => ({ ...one, values: said(one.values) }));
  return { ...chart, ...(chart.x ? { x: said(chart.x) } : {}), series, ...(chart.at ? { at: said(chart.at) } : {}) };
}
/** What a chart of some of a tab's cells is. A tab's columns are a, b, c …, and `head` says how many rows are headers. */
function guessed(lines, cells, { head = 1, ...more } = {}) {
  const ids = lines[0].map((_, x) => String.fromCharCode(97 + x));
  const files = {
    "sheet.json": JSON.stringify({ tabs: [{ id: "t", name: "T", columns: ids.map((id) => ({ id })) }] }),
    "rows.json": JSON.stringify({
      t: lines.map((line, y) => ({
        ...(y < head ? { head: true } : {}),
        cells: Object.fromEntries(line.flatMap((v, x) => (v === null ? [] : [[ids[x], v]]))),
      })),
    }),
  };
  const book = open(files).book();
  const tab = book.shape.tabs[0];
  const area =
    cells.includes(":") && !/\d/.test(cells) ? { ...areaAt(cells), top: 0, bottom: lines.length - 1 } : areaAt(cells);
  const made = chartOf(book, tab, area, { alone: !cells.includes(":"), open: !/\d/.test(cells), ...more });
  return (
    made && { ...chartSaid(book, tab, made.chart), table: rangeOf(made.table), ...(made.cut ? { cut: true } : {}) }
  );
}

test("a chart of what's selected has its labels, its numbers and what they're called", () => {
  const month = [
    ["Month", "Rent", "Food", "Note"],
    ["Jan", 900, 310, "x"],
    ["Feb", 900, 280, null],
    ["Mar", 950, 335, null],
    ["Apr", 950, 300, null],
  ];
  const both = { kind: "bar", x: "A2:A5", series: [{ values: "B2:B5" }, { values: "C2:C5" }], table: "A1:D5" };
  // One cell stands for its table, wherever it is in there.
  for (const cell of ["A1", "B3", "D5"]) assert.deepEqual(guessed(month, cell), both, cell);
  assert.deepEqual(guessed(month, "A1:C5"), both);
  assert.deepEqual(guessed(month, "B1:C5"), both, "The words beside the numbers are their labels");
  assert.deepEqual(guessed(month, "B2:C5"), both);
  assert.deepEqual(guessed(month, "C2:C5"), { ...both, title: "Food", series: [{ values: "C2:C5" }] });
  // Some rows in the middle are called what the header says still.
  assert.deepEqual(guessed(month, "A3:C5"), {
    ...{ ...both, x: "A3:A5" },
    series: [
      { name: "Rent", values: "B3:B5" },
      { name: "Food", values: "C3:C5" },
    ],
  });
  assert.equal(guessed(month, "A2:A5"), null, "There are no numbers");
  assert.equal(guessed(month, "D2:D5"), null);
  // Whole columns go on to the last row, but for what sums them up.
  assert.deepEqual(guessed(month, "A:C"), { ...both, x: "A2:A", series: [{ values: "B2:B" }, { values: "C2:C" }] });
  const total = [
    ...month,
    ["All", { formula: "=SUM(B2:B5)", value: 3700 }, { formula: "=SUM(C2:C5)", value: 1225 }, null],
  ];
  assert.deepEqual(guessed(total, "A:C"), { ...both, table: "A1:D6" });
  assert.deepEqual(guessed(total, "B2"), { ...both, table: "A1:D6" });
  assert.equal(guessed(total, "A1:C6").x, "A2:A6", "Whoever selects the total has it");

  // Along dates or years it's a line, and so is more than anybody can count.
  const dated = month.map(([, ...rest], i) => [i ? { date: `2027-0${i}-01` } : "Day", ...rest]);
  assert.deepEqual(guessed(dated, "A1"), { ...both, kind: "line" });
  const years = month.map(([, ...rest], i) => [i ? 2020 + i : "Year", ...rest]);
  assert.deepEqual(guessed(years, "A1"), { ...both, kind: "line" });
  const numbered = month.map((row, i) => [i || "No.", ...row]);
  assert.deepEqual(guessed(numbered, "A1").series, [{ values: "C2:C5" }, { values: "D2:D5" }], "1, 2, 3 is no series");
  const many = [["Day", "N"], ...Array.from({ length: 30 }, (_, i) => [`Day ${i}`, i])];
  assert.equal(guessed(many, "A1").kind, "line");
  const more = [["Day", "N"], ...Array.from({ length: 1200 }, (_, i) => [`Day ${i}`, i * i])];
  assert.deepEqual(guessed(more, "A:B"), {
    ...{ kind: "line", title: "N", x: "A2:A1001", series: [{ values: "B2:B1001" }] },
    ...{ table: "A1:B1201", cut: true },
  });

  // More across than down: each row is a series.
  const wide = [
    ["", "Jan", "Feb", "Mar", "Apr"],
    ["Rent", 900, 900, 950, 950],
    ["Food", 310, 280, 335, 300],
  ];
  assert.deepEqual(guessed(wide, "A1"), {
    ...{ kind: "bar", x: "B1:E1", series: [{ values: "B2:E2" }, { values: "B3:E3" }] },
    table: "A1:E3",
  });
  assert.deepEqual(
    guessed(
      [
        ["", 2024, 2025, 2026],
        ["Rent", 900, 910, 990],
      ],
      "A1",
    ),
    {
      ...{ kind: "line", title: "Rent", x: "B1:D1", series: [{ values: "B2:D2" }] },
      table: "A1:D2",
    },
  );
  // Those of a table without a header aren't called what the row before them holds.
  assert.deepEqual(
    guessed(
      [
        ["Jan", 4],
        ["Feb", 8],
        ["Mar", 15],
        ["Apr", 16],
      ],
      "A2:B4",
      { head: 0 },
    ),
    {
      ...{ kind: "bar", x: "A2:A4", series: [{ name: "Column B", values: "B2:B4" }] },
      table: "A1:B4",
    },
  );
  // Numbers without a word.
  assert.deepEqual(guessed([[4], [8], [15]], "A2", { head: 0 }), {
    ...{ kind: "bar", series: [{ values: "A1:A3" }] },
    table: "A1:A3",
  });
  // Several of them are told apart by where they are.
  const named = (lines, cells, head) => guessed(lines, cells, { head }).series.map(({ name }) => name);
  const plain = [
    ["Jan", 4, 1],
    ["Feb", 8, 5],
    ["Mar", 15, 2],
  ];
  assert.deepEqual(named(plain, "A1", 0), ["Column B", "Column C"]);
  assert.deepEqual(named([["Month", "Rent", null], ...plain], "A1", 1), [undefined, "Column C"]);
  const across = [
    ["Year", 2025, 2026, 2027],
    ["Rent", 9, 8, 7],
    [null, 3, 2, 1],
  ];
  assert.deepEqual(named(across, "A1", 1), [undefined, "Row 3"]);
  // What sums up a row isn't one more series.
  const sums = month
    .slice(0, 5)
    .map(([a, b, c], i) => [a, b, c, i ? { formula: `=SUM(B${i + 1}:C${i + 1})`, value: 1 } : "Both"]);
  assert.deepEqual(guessed(sums, "A1").series, both.series);
  assert.equal(guessed(sums, "A1:D5").series.length, 3);
  // Up to eight.
  const long = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((y) =>
    Array.from({ length: 11 }, (_, x) => (y && x ? y * x : `${y}${x}`)),
  );
  assert.equal(guessed(long, "A1").series.length, 8);
  assert.equal(guessed([["A", "B"]], "A1"), null);
  assert.equal(guessed(month, "H20:J30"), null);
});

test("a chart is made, changed, moved and taken out, and its file is right all the while", () => {
  const sheet = open(charts);
  const chartsIn = (tab = 0) => shapeOf(sheet.files()).tabs[tab].charts;
  const tab = () => tabIn(sheet.book(), "budget");
  const set = (to, chart = "new") => sheet.edit(budget("setChart", { chart, to }));
  const range = (cells) => rangeAt(areaAt(cells), "budget", sheet.book());
  const chart = () => chartsOf(sheet.book(), tab()).find(({ chart }) => chart.id === "new").chart;

  const { chart: made, table } = chartOf(sheet.book(), tab(), areaAt("B3:C8"));
  const at = new Room(sheet.book(), tab()).near(placeBeside(tab(), table, 1400));
  sheet.edit(budget("addChart", { id: "new", chart: { ...made, at: rangeAt(at, "budget", sheet.book()) } }));
  const start = {
    ...{ id: "new", kind: "bar", x: "A3:A8", series: [{ values: "B3:B8" }, { values: "C3:C8" }] },
    at: "G10:J19", // the other one is right of the table
  };
  assert.deepEqual(chartsIn(), [shapeOf(charts).tabs[0].charts[0], start]);
  validate(sheet.files());
  assert.throws(() => sheet.edit(budget("addChart", { id: "new", chart: made })), /there already/);

  set({ title: "Both", kind: "stacked" });
  for (const [i, [name]] of seriesOf(made).entries()) set(withOne(chart(), name, { name: `S${i}`, color: "teal" }));
  assert.deepEqual(chartsIn()[1], {
    ...{ ...start, kind: "stacked", title: "Both" },
    series: [
      { values: "B3:B8", name: "S0", color: "teal" },
      { values: "C3:C8", name: "S1", color: "teal" },
    ],
  });
  set({ title: null });
  assert.equal("title" in chartsIn()[1], false);
  // One line's other rows are the others' too.
  set(withLine(sheet.book(), tab(), chart(), "s2", range("C4:C6")));
  assert.deepEqual([chartsIn()[1].x, ...chartsIn()[1].series.map(({ values }) => values)], ["A4:A6", "B4:B6", "C4:C6"]);
  // Another column is that line's alone.
  set(withLine(sheet.book(), tab(), chart(), "s1", range("D4:D6")));
  assert.deepEqual(
    chartsIn()[1].series.map(({ values }) => values),
    ["D4:D6", "C4:C6"],
  );
  // The numbers next to those.
  const next = nextLine(sheet.book(), tab(), chart());
  assert.equal(rangeSaid(next, "budget", sheet.book()), "B4:B6");
  set(withMore(chart(), { values: next }));
  assert.equal(nextLine(sheet.book(), tab(), chart()), null);
  // A scatter's first numbers go along the bottom, where its labels are words.
  set(withKind(sheet.book(), tab(), chart(), "scatter"));
  assert.deepEqual([chartsIn()[1].x, chartsIn()[1].series.length], ["D4:D6", 2]);
  validate(sheet.files());
  sheet.undo();

  // What it can't be, and why.
  const wrong = (to, why) => assert.throws(() => set(to), why);
  wrong({ kind: "scatter" }, /There are no numbers in A4:A6/);
  wrong({ kind: "scatter", x: null }, /needs numbers for the bottom axis/);
  wrong({ series: seriesFrom([]) }, /one series at least/);
  wrong({ series: seriesFrom(Array(9).fill({ values: range("B4:B6") })) }, /up to 8 series/);
  wrong({ x: range("A4:A8") }, /A4:A8 has 5 cells and D4:D6 has 3/);
  wrong({ x: range("A3:B8") }, /one row, or one column/);
  wrong({ series: seriesFrom([{ values: range("E4:E6") }]) }, /There are no numbers in E4:E6/);
  wrong({ x: range("A9:A30") }, /past the last row, 9/);
  wrong({ x: null, series: seriesFrom([{ values: range("H4:H6") }]) }, /past the last column, E/);
  // What was wrong with one before doesn't keep somebody from changing something else.
  const odd = JSON.parse(charts["sheet.json"]);
  odd.tabs[0].charts[0].x = "A3:A20";
  const other = open({ ...charts, "sheet.json": JSON.stringify(odd) });
  other.edit(budget("setChart", { chart: "spend", to: { title: "Another" } }));
  assert.deepEqual(
    [shapeOf(other.files()).tabs[0].charts[0].title, shapeOf(other.files()).tabs[0].charts[0].x],
    ["Another", "A3:A20"],
  );
  // Nor does it from putting it right, one line at a time.
  odd.tabs[0].charts[0].x = "A3:A8";
  odd.tabs[0].charts[0].series = [{ values: "B1:B9" }, { values: "C4:C5" }];
  const off = open({ ...charts, "sheet.json": JSON.stringify(odd) });
  const line = (name, cells) => {
    const { chart } = chartsOf(off.book(), tabIn(off.book(), "budget"))[0];
    const values = rangeAt(areaAt(cells), "budget", off.book());
    off.edit(budget("setChart", { chart: "spend", to: withOne(chart, name, { values }) }));
  };
  const [one, two] = seriesOf(chartsOf(off.book(), tabIn(off.book(), "budget"))[0].chart).map(([name]) => name);
  assert.throws(() => line(one, "B3:B7"), /A3:A8 has 6 cells and B3:B7 has 5/);
  // A count that didn't fit before isn't a reason to take any other.
  const few = rangeAt(areaAt("A3:A4"), "budget", off.book());
  assert.throws(
    () => off.edit(budget("setChart", { chart: "spend", to: { x: few } })),
    /A3:A4 has 2 cells and B1:B9 has 9/,
  );
  line(one, "B3:B8");
  assert.throws(() => line(one, "B4:B8"), /A3:A8 has 6 cells and B4:B8 has 5/);
  assert.throws(() => line(two, "C3:C7"), /A3:A8 has 6 cells and C3:C7 has 5/);
  line(two, "C3:C8");
  assert.deepEqual(
    shapeOf(off.files()).tabs[0].charts[0].series.map(({ values }) => values),
    ["B3:B8", "C3:C8"],
  );
  validate(off.files());

  // Out of the way of the other, of what's typed, and nowhere over the cells.
  set({ at: range("A2:E9") });
  assert.notEqual(chartsIn()[1].at, "A2:E9");
  validate(sheet.files());
  sheet.edit(budget("deleteChart", { chart: "spend" }), budget("deleteChart", { chart: "new" }));
  assert.equal(chartsIn(), undefined);
  assert.throws(() => sheet.edit(budget("deleteChart", { chart: "new" })), /chart is gone/);
  while (sheet.live.undoes) sheet.undo();
  assert.deepEqual(sheet.files(), charts);
});

test("a chart's line is called what its header says, whichever of its cells somebody picks", () => {
  const sheet = open(charts);
  const tab = () => tabIn(sheet.book(), "budget");
  const { chart: made } = chartOf(sheet.book(), tab(), areaAt("B3:B8"));
  sheet.edit(
    budget("addChart", { id: "new", chart: { ...made, at: rangeAt(areaAt("G20:J29"), "budget", sheet.book()) } }),
  );
  const chart = () => shapeOf(sheet.files()).tabs[0].charts[1];
  const line = (which, cells) => {
    const its = chartsOf(sheet.book(), tab()).find(({ chart }) => chart.id === "new").chart;
    const to = withLine(sheet.book(), tab(), its, which, rangeAt(areaAt(cells), "budget", sheet.book()));
    sheet.edit(budget("setChart", { chart: "new", to: { x: to.x, series: to.series, title: to.title ?? null } }));
    validate(sheet.files());
    const { title, x, series } = chart();
    return { title, x, series };
  };
  assert.deepEqual([chart().title, chart().series], ["Planned", [{ values: "B3:B8" }]]);
  assert.deepEqual(line("s1", "B5:B7"), {
    title: "Planned",
    x: "A5:A7",
    series: [{ name: "Planned", values: "B5:B7" }],
  });
  assert.deepEqual(line("s1", "C5:C7"), { title: "Actual", x: "A5:A7", series: [{ name: "Actual", values: "C5:C7" }] });
  assert.deepEqual(line("s1", "C3:C8"), { title: "Actual", x: "A3:A8", series: [{ values: "C3:C8" }] });
  // Its own title and its own name stay.
  const its = chartsOf(sheet.book(), tab()).find(({ chart }) => chart.id === "new").chart;
  sheet.edit(
    budget("setChart", { chart: "new", to: { title: "Spent", series: withOne(its, "s1", { name: "Mine" }).series } }),
  );
  assert.deepEqual(line("s1", "B4:B8"), { title: "Spent", x: "A4:A8", series: [{ name: "Mine", values: "B4:B8" }] });

  // Without a header they're called by where they are, once there are two, or where it's a number that's right before one.
  const plain = {
    "sheet.json": JSON.stringify({ tabs: [{ id: "t", name: "T", columns: [{ id: "a" }, { id: "b" }, { id: "c" }] }] }),
    "rows.json": JSON.stringify({ t: [4, 8, 15].map((n) => ({ cells: { a: `No. ${n}`, b: n, c: n * 2 } })) }),
  };
  const book = open(plain).book();
  const t = tabIn(book, "t");
  const range = (cells) => rangeAt(areaAt(cells), "t", book);
  const said = (chart) => seriesOf(chart).map(([, { name, values }]) => [name, rangeSaid(values, "t", book)]);
  const alone = { x: range("A1:A3"), series: seriesFrom([{ values: range("B1:B3") }]) };
  assert.deepEqual(said(withLine(book, t, alone, "s1", range("C1:C3"))), [[undefined, "C1:C3"]]);
  assert.deepEqual(said(withLine(book, t, alone, "s1", range("C2:C3"))), [["Column C", "C2:C3"]]);
  const two = withAnother(book, t, alone, range("C1:C3"), "s2");
  assert.deepEqual(said(two), [
    ["Column B", "B1:B3"],
    ["Column C", "C1:C3"],
  ]);
  assert.deepEqual(said(withLine(book, t, two, "s1", range("C1:C3")))[0], ["Column C", "C1:C3"]);
  const mine = withOne(two, "s1", { name: "Mine" });
  assert.deepEqual(said(withLine(book, t, mine, "s1", range("C1:C3")))[0], ["Mine", "C1:C3"]);
  // Those that a file has without a name stay that way.
  const file = { series: seriesFrom([{ values: range("A1:A3") }, { values: range("B1:B3") }]) };
  assert.deepEqual(
    said(withAnother(book, t, file, range("C1:C3"), "s3")).map(([name]) => name),
    [undefined, undefined, "Column C"],
  );
});

test("a chart of cells here and there shows them all still when a row goes among some of them, or out", () => {
  // Three months of this year, and those of the last one under them, down to the end of the tab.
  const [names, columns] = [
    ["Jan", "Feb", "Mar"],
    [{ id: "a" }, { id: "b" }],
  ];
  const year = (n) => names.map((a, i) => ({ cells: { a, b: n + i } }));
  const chart = { id: "c", title: "Both", x: "A1:A3", series: [{ values: "B1:B3" }, { values: "B5:B7" }], at: "D1:G6" };
  const files = (rows, more = {}) => ({
    "sheet.json": JSON.stringify({ tabs: [{ id: "t", name: "T", columns, charts: [{ ...chart, ...more }] }] }),
    "rows.json": JSON.stringify({ t: rows }),
  });
  const linesOf = (sheet) => {
    const [{ x, series }] = shapeOf(sheet.files()).tabs[0].charts;
    validate(sheet.files());
    return [x, ...series.map(({ values }) => values)].join(" ");
  };
  const two = files([...year(1), { cells: {} }, ...year(11)]);
  const sheet = open(two);
  sheet.edit(inT("insertRows", { after: "r1", rows: [{ id: "new" }] }));
  assert.equal(linesOf(sheet), "A1:A4 B1:B4 B6:B9");
  sheet.edit(inT("insertRows", { after: "r5", rows: [{ id: "its" }] }));
  assert.equal(linesOf(sheet), "A1:A4 B1:B4 B6:B9");
  sheet.undo();
  sheet.undo();
  assert.deepEqual(sheet.files(), two);
  sheet.edit(inT("deleteRows", { rows: ["r6"] }));
  assert.equal(linesOf(sheet), "A1:A3 B1:B3 B5:B7");
  sheet.edit(inT("deleteRows", { rows: ["r2"] }));
  assert.equal(linesOf(sheet), "A1:A2 B1:B2 B4:B5");
  sheet.undo();
  sheet.undo();
  assert.deepEqual([sheet.files(), sheet.said()], [two, []]);

  // Where a total is right under them there are no blank ones: it has to say so.
  const total = open(files([...year(1), { cells: {} }, ...year(11), { cells: { b: 36 } }]));
  total.edit(inT("insertRows", { after: "r1", rows: [{ id: "new" }] }));
  assert.equal(linesOf(total), "A1:A3 B1:B3 B6:B8");
  assert.deepEqual(total.said(), ["The chart “Both” shows fewer cells now."]);
  // So does one where the row under them is another header.
  const headed = [...year(1), { cells: {} }, ...year(11), { head: true, cells: {} }, ...year(21)];
  const under = open(files(headed));
  under.edit(inT("insertRows", { after: "r1", rows: [{ id: "new" }] }));
  assert.equal(linesOf(under), "A1:A3 B1:B3 B6:B8");
  assert.deepEqual(under.said(), ["The chart “Both” shows fewer cells now."]);

  // Labels on another tab, and both go on with their tabs: so they do still, whichever gets a row first.
  const [here, there] = [year(1), names.map((a) => ({ cells: { a } }))];
  const open2 = JSON.parse(files(here, { x: "Names!A1:A", series: [{ values: "B1:B" }] })["sheet.json"]);
  open2.tabs.push({ id: "n", name: "Names", columns: [{ id: "a" }] });
  const tabs = open({ "sheet.json": JSON.stringify(open2), "rows.json": JSON.stringify({ t: here, n: there }) });
  tabs.edit(inT("insertRows", { after: "r3", rows: [{ id: "new", cells: { b: 4 } }] }));
  assert.equal(linesOf(tabs), "Names!A1:A B1:B");
  assert.deepEqual(rowsOf(tabs.files()).n, [...there, { cells: {} }]);
  tabs.edit({ kind: "writeCells", tab: "n", cells: [[rowsIn(tabs.book(), "n")[3].id, "a", "Apr"]] });
  assert.equal(linesOf(tabs), "Names!A1:A B1:B");
  // A month that's taken out of both leaves nothing behind.
  const last = (tab) => ({ kind: "deleteRows", tab, rows: [rowsIn(tabs.book(), tab).at(-1).id] });
  tabs.edit(last("t"));
  assert.deepEqual([rowsOf(tabs.files()).t.length, linesOf(tabs)], [4, "Names!A1:A B1:B"]);
  tabs.edit(last("n"));
  assert.deepEqual(rowsOf(tabs.files()), { t: here, n: there });
  assert.equal(linesOf(tabs), "Names!A1:A B1:B");
  // One goes in between, and a blank one was last: that stays last.
  tabs.edit(inT("insertRows", { after: rowsIn(tabs.book(), "t")[2].id, rows: [{ id: "end" }] }));
  tabs.edit(inT("insertRows", { after: rowsIn(tabs.book(), "t")[0].id, rows: [{ id: "between" }] }));
  assert.deepEqual([rowsOf(tabs.files()).t.length, rowsOf(tabs.files()).n.length], [5, 5]);
  assert.equal(linesOf(tabs), "Names!A1:A B1:B");
  assert.deepEqual(tabs.said(), []);
});

test("a chart of cells here and there is called what its headers say, though a row comes in under one", () => {
  // This year's months, and the last one's under them, each with a header of its own. More names are on another tab.
  const long = `Last year, ${"and the one before, ".repeat(6)}`;
  const year = (says, n) =>
    [says, n, n + 1, n + 2].map((b, i) => ({ cells: { a: ["Month", "Jan", "Feb", "Mar"][i], b } }));
  const chart = { x: "A2:A4", series: [{ values: "B2:B4" }, { values: "B7:B9" }], at: "D1:G6" };
  const other = { x: "Names!A2:A4", series: [{ values: "B2:B4" }], at: "D8:G13" };
  const tab = { columns: [{ id: "a" }, { id: "b" }] };
  const charts = [
    { ...chart, id: "c" },
    { ...other, id: "d" },
  ];
  const files = {
    "sheet.json": JSON.stringify({
      tabs: [
        { ...tab, id: "t", name: "T", charts },
        { ...tab, id: "n", name: "Names" },
      ],
    }),
    "rows.json": JSON.stringify({
      t: [...year("This year", 1), { cells: {} }, ...year(long, 11)],
      n: year("Of whom", 5),
    }),
  };
  const own = (sheet) => shapeOf(sheet.files()).tabs[0].charts.map(({ series }) => series.map(({ name }) => name));
  const sheet = open(files);
  sheet.edit(inT("insertRows", { after: "r1", rows: [{ id: "new", cells: { b: 9 } }] }));
  validate(sheet.files());
  assert.deepEqual(namesIn(sheet.files()), [["This year", long], ["This year"]]);
  // Only what isn't said by the cell right above any more has it as a name of its own.
  assert.deepEqual(own(sheet), [["This year", undefined], ["This year"]]);
  assert.equal(shapeOf(sheet.files()).tabs[0].charts[0].series[0].values, "B3:B5");
  sheet.edit(inT("insertRows", { after: "r6", rows: [{ id: "its" }] }));
  validate(sheet.files());
  assert.deepEqual(own(sheet), [["This year", long.slice(0, 100)], ["This year"]]);
  assert.deepEqual(sheet.said(), []);
  sheet.undo();
  sheet.undo();
  assert.deepEqual(sheet.files(), files);
  // One puts a row there while the other one does, or changes the chart.
  for (const theirs of [
    inT("insertRows", { after: "r1", rows: [{ id: "also" }] }),
    inT("setChart", { chart: "c", to: { title: "Two years" } }),
  ]) {
    const mine = inT("insertRows", { after: "r1", rows: [{ id: "new" }] });
    for (const [first, then] of [
      [mine, theirs],
      [theirs, mine],
    ])
      assert.deepEqual(namesIn(both(files, [first], [then]).files()), [["This year", long], ["This year"]]);
  }
  // A number says nothing about those under it.
  const shape = JSON.parse(files["sheet.json"]);
  Object.assign(shape.tabs[0].charts[1], { x: "Names!A3:A4", series: [{ values: "B3:B4" }] });
  const part = open({ ...files, "sheet.json": JSON.stringify(shape) });
  assert.deepEqual(namesIn(part.files())[1], ["1"]);
  part.edit(inT("insertRows", { after: "r2", rows: [{ id: "new" }] }));
  validate(part.files());
  assert.deepEqual(own(part)[1], [undefined]);
  // Somebody names the line in the row that came in, and it stays called that, whatever somebody else does.
  const [mine, theirs] = [open(files), open(files)];
  mine.edit(inT("insertRows", { after: "r1", rows: [{ id: "new", cells: { b: "So far" } }] }));
  const [{ chart: c }] = chartsOf(mine.book(), tabIn(mine.book(), "t"));
  mine.edit(inT("setChart", { chart: "c", to: { series: withOne(c, "s1", { name: undefined }).series } }));
  assert.deepEqual(namesIn(mine.files()), [["So far", long], ["This year"]]);
  theirs.edit(inT("setChart", { chart: "c", to: { title: "Two years" } }));
  mine.crosses(theirs.files());
  validate(mine.files());
  assert.deepEqual(namesIn(mine.files())[0], ["So far", long]);
});

test("rows that a chart brings to another tab, or takes out there, are blank ones at its end, and change nothing else", () => {
  // Two charts have their labels on one tab, each with its numbers on a tab of its own.
  const at = "D1:G6";
  const names = { id: "n", name: "Names", columns: [{ id: "a" }, { id: "b" }] };
  const chart = { id: "c", x: "Names!A1:A", series: [{ values: "B1:B" }], at };
  const one = (id, more = {}) => ({ ...names, id, name: id.toUpperCase(), charts: [chart], ...more });
  const [label, number] = [(a) => ({ cells: { a } }), (b) => ({ cells: { b } })];
  const blankRow = { cells: {} };
  const files = (tabs, rows) => ({ "sheet.json": JSON.stringify({ tabs }), "rows.json": JSON.stringify(rows) });
  const all = ["Jan", "Feb", "Mar"].map(label);
  const some = [1, 2, 3].map(number);
  const tabs = [one("t"), one("u"), names];
  const linesOf = (sheet, tab) => {
    const { x, series } = shapeOf(sheet.files()).tabs.find(({ id }) => id === tab).charts[0];
    return [x, ...series.map(({ values }) => values)].join(" ");
  };
  const added = (sheet, tab) => ({
    kind: "insertRows",
    tab,
    after: rowsIn(sheet.book(), tab).at(-1).id,
    rows: [{ id: newId("r") }],
  });

  // What the first of them needs, the other one does too, and both go on with their tabs.
  const both = open(files(tabs, { t: some, u: some, n: all }));
  both.edit(added(both, "t"));
  validate(both.files());
  assert.deepEqual(rowsOf(both.files()), { t: [...some, blankRow], u: [...some, blankRow], n: [...all, blankRow] });
  assert.deepEqual([linesOf(both, "t"), linesOf(both, "u")], ["Names!A1:A B1:B", "Names!A1:A B1:B"]);
  both.undo();
  assert.deepEqual(both.files(), files(tabs, { t: some, u: some, n: all }));

  // Blank rows at the end go from both, and a formula that names one there names the same place.
  const late = { cells: { a: { formula: "=B5+B9", value: 0 } } };
  const long = [...all, blankRow, blankRow];
  const rows = { t: [...some, blankRow, blankRow], n: long, m: [late] };
  const other = { ...names, id: "m", name: "More" };
  const ends = open(
    files([one("t"), names, other], { ...rows, m: [{ cells: { a: { formula: "=Names!B5+Names!B9", value: 0 } } }] }),
  );
  ends.edit({ kind: "deleteRows", tab: "t", rows: [rowsIn(ends.book(), "t").at(-1).id] });
  validate(ends.files());
  assert.deepEqual([rowsOf(ends.files()).t.length, rowsOf(ends.files()).n.length], [4, 4]);
  assert.equal(linesOf(ends, "t"), "Names!A1:A B1:B");
  const formula = () => rowsOf(ends.files()).m[0].cells.a.formula;
  assert.equal(formula(), "=Names!B5+Names!B9");
  // A row that's there again is the one that it names, before the page has said so: it goes with that.
  ends.live.make([added(ends, "t")]);
  const { id: back } = rowsIn(ends.book(), "n").at(-1);
  assert(rowsIn(ends.book(), "m")[0].cells.a.formula.includes(back));
  ends.edit({ kind: "deleteRows", tab: "n", rows: [back] });
  assert.equal(formula(), "=#REF!+Names!B8");

  // One with something in it, or a style, or under a merged cell, or that another chart goes to, stays: the tab that lost
  // its own gets a blank one.
  const own = { ...names, charts: [{ ...chart, x: "A1:A5", series: [{ values: "B1:B5" }] }] };
  for (const [last, to = names] of [
    [[blankRow, { cells: { b: "Total" } }]],
    [[blankRow, { cells: {}, style: { fill: "gray" } }]],
    [[{ cells: {}, merged: { a: { rows: 2 } } }, blankRow]],
    [[blankRow, blankRow], own],
  ]) {
    const kept = open(files([one("t"), to], { t: [...some, blankRow, blankRow], n: [...all, ...last] }));
    kept.edit({ kind: "deleteRows", tab: "t", rows: [rowsIn(kept.book(), "t").at(-1).id] });
    validate(kept.files());
    assert.deepEqual(rowsOf(kept.files()).n, [...all, ...last]);
    assert.equal(rowsOf(kept.files()).t.length, 5);
    assert.equal(linesOf(kept, "t"), "Names!A1:A B1:B");
  }
  // So does one that comes with the same edit.
  const fresh = open(files([one("t"), names], { t: [...some, blankRow], n: [...all, blankRow] }));
  const lastOut = (tab) => ({ kind: "deleteRows", tab, rows: [rowsIn(fresh.book(), tab).at(-1).id] });
  const comes = added(fresh, "n");
  fresh.edit(lastOut("t"), comes, lastOut("n"));
  validate(fresh.files());
  assert.deepEqual([rowsIn(fresh.book(), "t").length, rowsIn(fresh.book(), "n").length], [4, 4]);
  assert.equal(rowsIn(fresh.book(), "n").at(-1).id, comes.rows[0].id);

  // Down to one cell, a line that went across doesn't go down.
  const across = { ...chart, title: "Two", x: "Names!A1:B1", series: [{ values: "A2:B2" }] };
  const wide = open(
    files([one("t", { charts: [across] }), names], {
      t: [blankRow, { cells: { a: 1, b: 2 } }, blankRow],
      n: [{ cells: { a: "Jan", b: "Feb" } }],
    }),
  );
  wide.edit({ kind: "deleteColumns", tab: "t", columns: ["b"] });
  validate(wide.files());
  assert.equal(linesOf(wide, "t"), "Names!A1:A1 A2:A2");
  assert.deepEqual(wide.said(), ["The chart “Two” shows fewer cells now."]);

  // Where there's no room for blank rows, somebody's own row goes in all the same.
  const much = Array.from({ length: 24_998 - 9 }, () => blankRow);
  const many = [
    one("t"),
    one("u", { charts: [{ ...chart, x: "N2!A1:A", series: [{ values: "T!B1:B" }] }] }),
    names,
    { ...names, id: "n2", name: "N2" },
    other,
  ];
  const full = open(files(many, { t: some, u: [], n: all, n2: all, m: much }));
  full.edit(added(full, "t"));
  const now = rowsOf(full.files());
  assert.equal(now.t.length, 4);
  assert.ok(Object.values(now).flat().length <= 25_000);
  validate(full.files());
});

test("a chart that's changed letter by letter keeps its cells, and one with its name on another tab keeps its own", () => {
  // A header among its cells, which the format doesn't have, goes with the first letter, and doesn't come back.
  const lines = { x: "A1:A4", series: [{ values: "B1:B4" }] };
  const both = JSON.parse(blank["sheet.json"]);
  both.tabs[0].charts = [{ id: "c", ...lines, at: "F1:I9" }];
  both.tabs.push({ ...structuredClone(both.tabs[0]), id: "u", name: "U" });
  const { t } = rowsOf(blank);
  const files = { "sheet.json": JSON.stringify(both), "rows.json": JSON.stringify({ t, u: t }) };
  const sheet = open(files);
  const type = (tab, title) =>
    sheet.joined(`title ${tab}/c`, { kind: "setChart", tab, chart: "c", to: { title: title || null } });
  const its = (tab) => {
    const { title, x, series } = shapeOf(sheet.files()).tabs.find(({ id }) => id === tab).charts[0];
    return [title, x, series[0].values];
  };
  for (const title of ["R", "Re", "Ren", "Rent"]) {
    type("t", title);
    assert.deepEqual(its("t"), [title, "A2:A4", "B2:B4"]);
  }
  for (const title of ["F", "Fo"]) type("u", title);
  assert.deepEqual([its("t")[0], its("u")[0]], ["Rent", "Fo"]);
  // Back to none, it's as it was.
  type("u", "F");
  type("u", "");
  assert.deepEqual(its("u").slice(0, 1), [undefined]);
  while (sheet.live.undoes) sheet.undo();
  assert.deepEqual(sheet.files(), files);
});

test("a tab has up to twenty charts, and a chart up to a thousand cells of a column", () => {
  const files = {
    "sheet.json": JSON.stringify({ tabs: [{ id: "t", name: "T", columns: [{ id: "a" }] }] }),
    "rows.json": JSON.stringify({ t: Array.from({ length: 1100 }, (_, i) => ({ cells: { a: i } })) }),
  };
  const sheet = open(files);
  const book = sheet.book();
  const chart = (last, i) => ({
    ...{
      kind: "line",
      series: seriesFrom([{ values: rangeAt({ top: 0, bottom: last, left: 0, right: 0 }, "t", book) }]),
    },
    at: rangeAt({ top: i * 9, bottom: i * 9 + 8, left: 2, right: 5 }, "t", book),
  });
  for (let i = 0; i < 20; i++) sheet.edit({ kind: "addChart", tab: "t", id: `c${i}`, chart: chart(999, i) });
  assert.throws(() => sheet.edit({ kind: "addChart", tab: "t", id: "more", chart: chart(9, 21) }), /up to 20 charts/);
  sheet.edit({ kind: "deleteChart", tab: "t", chart: "c3" });
  assert.throws(
    () => sheet.edit({ kind: "addChart", tab: "t", id: "more", chart: chart(1000, 21) }),
    /has 1,001 cells/,
  );
  validate(sheet.files());
});

/* ---------- anything at all, and two people ---------- */

test("whatever somebody does with colors, merged cells and charts, its files are valid, and undone it's as it was", () => {
  const all = [];
  // The later ones are where a chart's line had another name once it was all done again.
  for (const [files, first, ...more] of [
    [charts, 1, 20103, 20359, 20709],
    [example("sheet", "sheet.json", "rows.json"), 101, 20020, 20196, 20472],
  ])
    for (const seed of [...Array.from({ length: 12 }, (_, i) => first + i), ...more]) {
      const { sheet, states, wrong } = hands(files, seed, 40, { looks: 0.7 });
      assert.deepEqual(wrong, [], `Seed ${seed}`);
      all.push(...states.map(({ files }) => files));
      const last = sheet.files();
      while (sheet.live.undoes) sheet.undo();
      assert.deepEqual(sheet.files(), files, `Seed ${seed}, undone`);
      while (sheet.live.redoes) sheet.redo();
      assert.deepEqual(
        [shapeOf(sheet.files()), rowsOf(sheet.files())],
        [shapeOf(last), rowsOf(last)],
        `Seed ${seed}, done again`,
      );
    }
  assert.ok(all.length > 600, `${all.length} sheets`);
  validateBut(/holds no numbers|has the header row \d+ in it/, ...all.filter((_, i) => i % 3 === 0));
});

test("what two people do with colors, merged cells and charts at once is there, and both see the same", async () => {
  // Where something went wrong once.
  const odd = [25, 27, 42, 44, 72, 74, 103, 134, 152, 186];
  // And where half a chart was left of one, in an app that takes a tab whole.
  const half = [78, 191, 290, 319, 364, 394, 397, 437, 473, 545, 651, 695, 723, 1051, 1500, 1512, 1588, 1760];
  for (const app of ["server", "saves", "state", "rows"]) {
    const packages = [];
    for (const seed of [...Array.from({ length: 12 }, (_, i) => i + 1), ...odd, ...(app === "rows" ? half : [])]) {
      const { files, problems } = await together(seed, app, { formulas: app !== "rows", looks: true });
      assert.deepEqual(problems, [], `${app}, ${seed}`);
      packages.push(files);
    }
    validate(...packages);
  }
});

// Eight rows of a word and a number, and two columns beside them that nothing is in.
const blank = {
  "sheet.json": JSON.stringify({ tabs: [{ id: "t", name: "T", columns: [..."abcd"].map((id) => ({ id })) }] }),
  "rows.json": JSON.stringify({
    t: [
      { head: true, cells: { a: "What", b: "N" } },
      ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ cells: { a: `Row ${n}`, b: n } })),
    ],
  }),
};
const inT = (kind, more) => ({ kind, tab: "t", ...more });
/** One of them has made `mine` on `files`, and hears of `theirs`, which was made on them as well. `later`: only once theirs is there. */
function both(files, mine, theirs) {
  const [sheet, other] = [open(files), open(files)];
  sheet.edit(...mine);
  other.edit(...theirs);
  sheet.given(other.files());
  validate(sheet.files());
  return sheet;
}
const lineOf = (sheet, cells) => rangeAt(areaAt(cells), "t", sheet.book());

test("what's taken back leaves what somebody else has put beside it since", () => {
  const column = (sheet) => shapeOf(sheet.files()).tabs[0].columns[1].style;
  // They hear of it before that, in the middle of it, and only then.
  const comes = (sheet, files, how) => {
    if (how !== "late") sheet[how](files);
    sheet.undo();
    if (how === "late") sheet.given(files);
  };
  for (const how of ["given", "crosses", "late"]) {
    // The first color of a column, a row and a cell, and another one of theirs beside it.
    const [sheet, other] = [open(blank), open(blank)];
    const style = (one, to) =>
      one.edit(
        inT("setStyle", { rows: null, columns: ["b"], to }),
        inT("setStyle", { rows: ["r3"], columns: null, to }),
        inT("setStyle", { rows: ["r5"], columns: ["a"], to }),
      );
    style(sheet, { fill: "teal" });
    other.given(sheet.files());
    style(other, { color: "red" });
    comes(sheet, other.files(), how);
    const rows = rowsOf(sheet.files()).t;
    assert.deepEqual(
      [column(sheet), rows[2].style, rows[4].styles],
      [{ color: "red" }, { color: "red" }, { a: { color: "red" } }],
      how,
    );

    // A merged cell in the same row, and a chart in the same tab.
    const [one, two] = [open(blank), open(blank)];
    const chart = (sheet, cells, at) => ({
      kind: "bar",
      series: seriesFrom([{ values: lineOf(sheet, cells) }]),
      at: lineOf(sheet, at),
    });
    one.edit(
      inT("mergeCells", { rows: ["r2", "r3"], columns: ["c"] }),
      inT("addChart", { id: "mine", chart: chart(one, "B2:B4", "F1:I6") }),
    );
    two.given(one.files());
    two.edit(
      inT("mergeCells", { rows: ["r2", "r3"], columns: ["d"] }),
      inT("addChart", { id: "theirs", chart: chart(two, "B5:B8", "F8:I13") }),
    );
    comes(one, two.files(), how);
    assert.deepEqual(rowsOf(one.files()).t[1].merged, { d: { rows: 2 } }, how);
    assert.deepEqual(
      shapeOf(one.files()).tabs[0].charts.map(({ id }) => id),
      ["theirs"],
      how,
    );
    validate(sheet.files(), one.files());
  }
});

test("of what two people merge at once, nothing overlaps, and a file says what's on the screen", () => {
  const merged = (sheet) => rowsOf(sheet.files()).t.flatMap((r, y) => (r.merged ? [[y + 1, r.merged]] : []));
  const merge = (rows, columns) => inT("mergeCells", { rows, columns });
  // The one that starts first stays.
  assert.deepEqual(merged(both(blank, [merge(rows(4, 6), ["c", "d"])], [merge(rows(3, 5), ["c"])])), [
    [3, { c: { rows: 3 } }],
  ]);
  assert.deepEqual(merged(both(blank, [merge(rows(3, 5), ["c"])], [merge(rows(4, 6), ["c", "d"])])), [
    [3, { c: { rows: 3 } }],
  ]);
  // Side by side, both do.
  assert.deepEqual(merged(both(blank, [merge(rows(3, 5), ["c"])], [merge(rows(4, 6), ["d"])])), [
    [3, { c: { rows: 3 } }],
    [4, { d: { rows: 3 } }],
  ]);
  // What one typed isn't hidden under what the other merged.
  const typed = both(blank, [inT("writeCells", { cells: [["r5", "c", "Mine"]] })], [merge(rows(4, 6), ["c"])]);
  assert.deepEqual([merged(typed), rowsOf(typed.files()).t[4].cells.c], [[], "Mine"]);
  // Its first row went below the others, and a row from below went between them.
  const [first, down] = [merge(rows(4, 6), ["c"]), inT("moveRows", { rows: ["r4"], after: "r7" })];
  assert.deepEqual(merged(both(blank, [first], [down])), []);
  assert.deepEqual(merged(both(blank, [down], [first])), []);
  const between = inT("moveRows", { rows: ["r8"], after: "r4" });
  assert.deepEqual(merged(both(blank, [first], [between])), [[4, { c: { rows: 4 } }]]);
  assert.deepEqual(merged(both(blank, [between], [first])), [[4, { c: { rows: 4 } }]]);
});

test("a merged cell has no more rows than there are, but for one that came so, until there are others", (t) => {
  const files = sheetOf({ id: "t", rows: [["A", 1], { cells: ["B", 2], merged: { a: { rows: 9 } } }, [null, 3]] });
  const sheet = open(files);
  const rowsAfter = (does) => (does(), rowsOf(sheet.files()).t[1].merged.a.rows);
  assert.equal(
    rowsAfter(() => sheet.edit(inT("writeCells", { cells: [["r1", "a", "New"]] }))),
    9,
  );
  assert.equal(
    rowsAfter(() => sheet.edit(inT("insertRows", { after: "r3", rows: [{ id: "new" }] }))),
    2,
  );
  assert.equal(
    rowsAfter(() => sheet.undo()),
    9,
  );
  sheet.undo();
  assert.deepEqual(sheet.files(), files);
  // An app that puts what two people did together by itself has one for a moment that goes past the last row.
  for (const app of APPS) {
    const { people, ...both } = pair(
      t,
      sheetOf({
        id: "t",
        rows: [
          ["A", 1],
          ["B", 2],
          [null, 3],
          [null, 4],
        ],
      }),
      app,
    );
    people[0].edit(inT("mergeCells", { rows: rows(2, 4), columns: ["a"] }));
    people[1].edit(inT("deleteRows", { rows: ["r4"] }));
    assert.deepEqual(rowsOf(both.files()).t[1].merged, { a: { rows: 2 } }, app);
    t.mock.timers.reset();
  }
});

test("two people change one chart at once, and it has what both did, and no more than the format lets it", () => {
  const start = open(blank);
  const line = (sheet, cells, more) => ({ values: lineOf(sheet, cells), ...more });
  const chart = (sheet, lines, at = "F1:I9") => ({ kind: "bar", series: seriesFrom(lines), at: lineOf(sheet, at) });
  start.edit(
    inT("addChart", {
      id: "c",
      chart: chart(
        start,
        ["B2:B4", "B3:B5", "B4:B6"].map((cells) => line(start, cells)),
      ),
    }),
  );
  const files = start.files();
  const its = (sheet) => chartsOf(sheet.book(), tabIn(sheet.book(), "t")).find(({ chart }) => chart.id === "c").chart;
  const said = (sheet) => shapeOf(sheet.files()).tabs[0].charts.find(({ id }) => id === "c").series;
  // Whatever each makes of the chart as they have it.
  const change = (mine, theirs, from = files) => {
    const [sheet, other] = [open(from), open(from)];
    const set = (one, to) => one.edit(inT("setChart", { chart: "c", to: to(its(one), one) }));
    set(sheet, mine);
    set(other, theirs);
    sheet.given(other.files());
    validate(sheet.files());
    return sheet;
  };
  const only = (name, to) => (chart) => ({ series: withOne(chart, name, to).series });
  assert.deepEqual(said(change(only("s1", { color: "red" }), only("s2", { name: "Two" }))), [
    { values: "B2:B4", color: "red" },
    { values: "B3:B5", name: "Two" },
    { values: "B4:B6" },
  ]);
  assert.deepEqual(said(change(only("s1", null), only("s3", null))), [{ values: "B3:B5" }]);
  // One takes out what the other colors, and each of two takes out another one.
  assert.deepEqual(said(change(only("s1", null), only("s1", { color: "red" }))), [
    { values: "B3:B5" },
    { values: "B4:B6" },
  ]);
  const two = open(files);
  two.edit(inT("setChart", { chart: "c", to: { series: withOne(its(two), "s3", null).series } }));
  assert.equal(said(change(only("s1", null), only("s2", null), two.files())).length, 1);

  // Each adds the eighth series, and the twentieth chart.
  const more = (cells) => (chart, sheet) => ({ series: withMore(chart, line(sheet, cells)).series });
  const seven = open(files);
  for (let i = 0; i < 4; i++) seven.edit(inT("setChart", { chart: "c", to: more("B5:B7")(its(seven), seven) }));
  assert.equal(said(change(more("B6:B8"), more("B5:B7"), seven.files())).length, 8);
  const many = open(files);
  const at = (i) => `F${i * 10 + 1}:I${i * 10 + 9}`;
  for (let i = 1; i < 19; i++)
    many.edit(inT("addChart", { id: `c${i}`, chart: chart(many, [line(many, "B2:B4")], at(i)) }));
  const [mine, theirs] = ["mine", "theirs"].map((id, i) =>
    inT("addChart", { id, chart: chart(many, [line(many, "B2:B4")], at(20 + i)) }),
  );
  assert.equal(shapeOf(both(many.files(), [mine], [theirs]).files()).tabs[0].charts.length, 20);

  // Two that lie over each other go apart.
  const [left, right] = ["mine", "theirs"].map((id) =>
    inT("addChart", { id, chart: chart(start, [line(start, "B2:B4")], "F12:I20") }),
  );
  assert.equal(new Set(shapeOf(both(files, [left], [right]).files()).tabs[0].charts.map(({ at }) => at)).size, 3);
});

test("a chart that somebody changes while somebody else takes rows out names those that are left", () => {
  const start = open(blank);
  start.edit(
    inT("addChart", {
      id: "c",
      chart: {
        ...{ kind: "bar", x: lineOf(start, "A2:A8"), at: lineOf(start, "F1:I9") },
        series: seriesFrom([{ values: lineOf(start, "B2:B8") }]),
      },
    }),
  );
  const its = (sheet) => chartsOf(sheet.book(), tabIn(sheet.book(), "t"))[0].chart;
  const last = (sheet) => {
    const to = withLine(sheet.book(), tabIn(sheet.book(), "t"), its(sheet), "s1", lineOf(sheet, "B6:B8"));
    return inT("setChart", { chart: "c", to: { x: to.x, series: to.series } });
  };
  const said = (sheet) => shapeOf(sheet.files()).tabs[0].charts?.map(({ x, series }) => [x, series[0].values]);
  const less = (ids) => inT("deleteRows", { rows: ids });
  assert.deepEqual(said(both(start.files(), [last(start)], [less(["r7", "r8"])])), [["A6:A6", "B6:B6"]]);
  assert.deepEqual(said(both(start.files(), [less(["r7", "r8"])], [last(start)])), [["A6:A6", "B6:B6"]]);
  assert.equal(said(both(start.files(), [last(start)], [less(["r6", "r7", "r8"])])), undefined, "Nothing's left of it");
});

test("a chart's range goes from its first cell to its last, though somebody else moved that before the first", () => {
  const sheet = open(blank);
  const values = (cells) => lineOf(sheet, cells);
  const chart = { kind: "bar", series: seriesFrom([{ values: values("B2:B6"), name: "N" }]), at: values("F1:I9") };
  sheet.edit(inT("addChart", { id: "c", chart }));
  const was = sheet.live.rows;
  // An app that keeps rows puts them together itself: one's chart of two cells, and the other's place for the second.
  const now = applied(was, {
    [SHAPE]: { set: { tabs: { t: { charts: { c: { series: { s1: { values: values("B3:B4") } } } } } } } },
    "t/r4": { set: { at: keyBetween(was.get("t/r2").at, was.get("t/r3").at) } },
  });
  const book = tidied([bookOf(was)], bookOf(now));
  const [{ chart: its }] = chartsOf(book, tabIn(book, "t"));
  assert.equal(rangeSaid(its.series.s1.values, "t", book), "B3:B4");
  assert.deepEqual(
    rowsIn(book, "t")
      .slice(2, 4)
      .map(({ cells }) => cells.b),
    [3, 2],
  );
});

test("of what two people make of one thing at once, both see the one that the app got last", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const start = open(blank);
  const values = (cells) => lineOf(start, cells);
  const chart = { kind: "bar", series: seriesFrom([{ values: values("B2:B6"), name: "N" }]), at: values("F1:I9") };
  start.edit(inT("addChart", { id: "c", chart }));
  const files = start.files();
  const list = rowsOf(files).t.map((row, i) => [`t/r${i + 1}`, { at: `a${i}`, ...row }]);
  const first = { [SHAPE]: shapeOf(files), ...Object.fromEntries(list) };
  const tabOf = (sheet) => tabIn(sheet.book(), "t");
  const things = {
    title: [
      (title) => inT("setChart", { chart: "c", to: { title } }),
      (sheet) => chartsOf(sheet.book(), tabOf(sheet))[0].chart.title,
    ],
    "a column's color": [
      (fill) => inT("setStyle", { rows: null, columns: ["b"], to: { fill } }),
      (sheet) => tabOf(sheet).columns[1].style.fill,
    ],
    "a cell": [
      (words) => inT("writeCells", { cells: [["r3", "a", words]] }),
      (sheet) => rowsIn(sheet.book(), "t")[2].cells.a,
    ],
  };
  for (const [what, [edit, is]] of Object.entries(things)) {
    let kept = first;
    const [ann, bob] = [open(files, { app: first }), open(files, { app: first })];
    const makes = (sheet, to) => {
      sheet.edit(edit(to));
      t.mock.timers.tick(300);
    };
    const goes = (...sheets) => {
      for (const { rows } of sheets.flatMap((sheet) => sheet.sent.splice(0))) kept = mergedIn(kept, rows);
    };
    const hear = (...sheets) => sheets.forEach((sheet) => sheet.given(files, kept));
    const agree = (to) => {
      hear(ann, bob);
      assert.deepEqual([ann, bob].map(is), [to, to], what);
      // Nor does either of them answer with another one.
      t.mock.timers.tick(300);
      goes(ann, bob);
      hear(ann, bob);
      assert.deepEqual([ann, bob].map(is), [to, to], what);
    };
    // His comes while hers is on its way, and hers goes over it.
    makes(ann, "red");
    makes(bob, "blue");
    goes(bob);
    hear(ann, bob);
    goes(ann);
    agree("red");
    // He has seen hers, and she hears of both at once.
    makes(ann, "teal");
    goes(ann);
    hear(bob);
    makes(bob, "green");
    goes(bob);
    agree("green");
  }
});

test("a chart's lines are as long as each other in every file, also while somebody else's changes come one by one", () => {
  const tab = (id, more) => ({ id, name: id, columns: [{ id: "a" }, { id: "b" }], ...more });
  const chart = { id: "c", kind: "bar", x: "A2:A5", series: [{ values: "t!B2:B5" }, { values: "B2:B5" }], at: "D1:G9" };
  const list = (id) => [
    { head: true, cells: { a: "Name", b: "Size" } },
    ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ cells: { a: `${id} ${n}`, b: n } })),
  ];
  const files = {
    "sheet.json": JSON.stringify({ tabs: [tab("t"), tab("n", { charts: [chart] })] }),
    "rows.json": JSON.stringify({ t: list("t"), n: list("n") }),
  };
  const more = (tab, after, id) => ({ kind: "insertRows", tab, after, rows: [{ id, cells: { a: id, b: 9 } }] });
  const less = (tab, id) => ({ kind: "deleteRows", tab, rows: [id] });
  const all = [];
  for (const first of [more("n", "r2", "x"), more("t", "r2", "x"), less("n", "r3"), less("t", "r3")])
    for (const second of [more("n", "r4", "y"), more("t", "r4", "y"), less("n", "r4"), less("t", "r4")])
      for (const mine of [less("t", "r5"), less("n", "r5"), less("t", "r3"), more("t", "r3", "z")]) {
        const [sheet, other] = [open(files), open(files)];
        for (const theirs of [first, second]) {
          other.edit(theirs);
          sheet.crosses(other.files());
        }
        // The page hears of what it takes to have both after each.
        const take = sheet.live.take.bind(sheet.live);
        sheet.live.take = (...news) => {
          take(...news);
          all.push(sheet.files());
        };
        sheet.edit(mine);
      }
  validate(...all);
});

test("a formula that somebody changes and takes back is as they have it, also with ours on its way", (t) => {
  const files = {
    "sheet.json": JSON.stringify({
      tabs: [
        {
          ...{ id: "t", name: "T", columns: ["a", "b", "c", "d", "e", "f"].map((id) => ({ id })) },
          charts: [{ id: "c", kind: "bar", x: "A1:A2", series: [{ values: "B1:B2" }], at: "D1:F6" }],
        },
      ],
    }),
    "rows.json": JSON.stringify({
      t: [{ cells: { a: "One", b: 1, c: { formula: "=B2", value: 2 } } }, { cells: { a: "Two", b: 2, c: 7 } }],
    }),
  };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const cellsOf = (sheet) => JSON.parse(sheet.files()["rows.json"]).t.map((row) => row.cells.c);
  const chartOf = (sheet) => JSON.parse(sheet.files()["sheet.json"]).tabs[0].charts[0];
  const chart = (to) => ({ kind: "setChart", tab: "t", chart: "c", to });
  const type = (row, cell) => ({ kind: "writeCells", tab: "t", cells: [[row, "c", cell]] });
  const formula = (sheet, says, value) => ({ formula: sheet.formula(says, "t").formula, value });
  // One that says nothing to a change, and one that's still at it.
  for (const saves of [undefined, () => new Promise(() => {})])
    for (const [theirs, back] of [
      [(one) => type("r1", formula(one, "=B1", 1)), (one) => type("r1", formula(one, "=B2", 2))],
      [(one) => type("r2", formula(one, "=B1", 1)), () => type("r2", 7)],
      [() => type("r1", 9), (one) => type("r1", formula(one, "=B2", 2))],
    ]) {
      const [sheet, other] = [open(files, { saves }), open(files)];
      const before = cellsOf(sheet);
      sheet.edit(chart({ title: "Ours" }));
      t.mock.timers.tick(300);
      assert.equal(sheet.sent.length, 1);
      // The app has theirs first, one after the other, and neither was made of ours.
      other.edit(theirs(other));
      sheet.given(other.files());
      t.mock.timers.tick(300);
      assert.deepEqual(cellsOf(sheet), cellsOf(other));
      assert.notDeepEqual(cellsOf(sheet), before);
      other.edit(back(other), chart({ kind: "line" }));
      sheet.given(other.files());
      assert.deepEqual(cellsOf(sheet), before);
      const { title, kind } = chartOf(sheet);
      assert.deepEqual([title, kind], ["Ours", "line"]);
      validate(sheet.files());
    }
});

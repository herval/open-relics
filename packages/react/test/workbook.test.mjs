import assert from "node:assert/strict";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { applied } from "../dist/editor/rows.js";
import { rowsIn } from "../dist/editor/workbook/book.js";
import { cellOf, valueOf } from "../dist/editor/workbook/cells.js";
import { sortable, sortedBy } from "../dist/editor/workbook/edits.js";
import { tidied } from "../dist/editor/workbook/tidy.js";
import { calculator } from "./calculator.mjs";
import { example, validate, validateBut } from "./packages.mjs";
import { hands, moving, open } from "./workbook-random.mjs";
import { mergedIn, namesIn, together } from "./workbook-two.mjs";

const hear = calculator();
const charts = example("sheet-charts", "sheet.json", "rows.json");
const shapeOf = (files) => JSON.parse(files["sheet.json"]);
const rowsOf = (files) => JSON.parse(files["rows.json"]);
const lines = (was, now) => now.split("\n").filter((line) => !was.split("\n").includes(line));

// What a tab says of its cells: each formula by its row's first words, and the cells of its formats and its charts.
function said(files, tab = 0) {
  const { id, columns, conditionalFormats = [], charts = [] } = shapeOf(files).tabs[tab];
  const rows = rowsOf(files)[id];
  const formulas = rows.flatMap(({ cells }) =>
    columns.flatMap((c) => (cells[c.id]?.formula ? [`${cells[columns[0].id]} ${c.id} ${cells[c.id].formula}`] : [])),
  );
  return {
    formulas,
    formats: conditionalFormats.map((f) => f.range),
    charts: charts.map((c) => [c.x, ...c.series.map((s) => s.values), c.at]),
    merged: rows.flatMap((r, y) => Object.entries(r.merged ?? {}).map(([id, size]) => [y + 1, id, size])),
  };
}
const budget = (kind, more) => ({ kind, tab: "budget", ...more });

test("a sheet's files stay as they're written, but for what's changed", () => {
  const odd = {
    "sheet.json": `{"tabs":[{"id":"t","name":"It's","later":[1,  2], "none":{}, "view": {"a":{"#":"7", "##":1}}, "#": 1,
  "columns":[{"id":"a","#":"b"} ,{"id":"b","later":true}],"conditionalFormats":[{"range":"b2:B3","when":{">":1},"style":{"bold":true}, "#":{}}]},
  {"id":"no","name":"No rows","columns":[{"id":"a"}]}, {"id":"odd","name":"Odd rows","columns":[{"id":"a"}]}],
  "extra": 1.50}
`,
    "rows.json": `{"t": [{"cells":{"a":"Words","b":{"formula":"=sum( b2:b3 )","value":3}},"later":{"kept":  1}},
    {"cells":{"b":1}}, {"cells":{"b":2.0,"gone":"kept"}} ],
  "other": [{"cells":{}}], "else/r1": {"x":  1}, "odd": {"r1":  {"cells":{"a":1}}}}`,
  };
  for (const files of [charts, example("sheet", "sheet.json", "rows.json"), odd]) {
    const sheet = open(files);
    assert.deepEqual([sheet.files(), sheet.sent], [files, []], "Opened");
    const { id } = shapeOf(files).tabs[0];
    const [, , row] = sheet.book().rows.get(id);
    // What's put in and taken out again leaves nothing.
    sheet.edit({ kind: "insertRows", tab: id, after: row.id, rows: [{ id: "n1" }, { id: "n2" }] });
    sheet.edit({ kind: "insertColumns", tab: id, after: null, columns: [{ id: "n" }] });
    assert.deepEqual(rowsOf(sheet.files()).odd, rowsOf(files).odd);
    assert.notDeepEqual(sheet.files(), files);
    sheet.edit({ kind: "deleteRows", tab: id, rows: ["n1", "n2"] });
    sheet.edit({ kind: "deleteColumns", tab: id, columns: ["n"] });
    assert.deepEqual(rowsOf(sheet.files()), rowsOf(files));
    assert.deepEqual(shapeOf(sheet.files()), shapeOf(files));
    while (sheet.live.undoes) sheet.undo();
    assert.deepEqual(sheet.files(), files, "Undone");
  }
});

test("formulas, charts, conditional formats and merged cells go with their cells", () => {
  const start = said(charts);
  const left = (rows, y = 3) => rows.map((month, i) => `${month} left =B${y + i}-C${y + i}`);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
  const totals = (from, to) =>
    ["B", "C", "D"].map((x, i) => `Total ${["planned", "actual", "left"][i]} =SUM(${x}${from}:${x}${to})`);
  assert.deepEqual(start, {
    formulas: [...left(months), ...totals(3, 8)],
    formats: ["C3:C8", "D3:D8", "A3:E8"],
    charts: [["A3:A8", "B3:B8", "C3:C8", "F1:I9"]],
    merged: [[1, "month", { columns: 5 }]],
  });
  const after = (...edits) => {
    const sheet = open(charts);
    sheet.edit(...edits);
    validate(sheet.files());
    const now = said(sheet.files());
    const other = said(sheet.files(), 1);
    assert.deepEqual(other, said(charts, 1), "The other tab");
    while (sheet.live.undoes) sheet.undo();
    assert.deepEqual(sheet.files(), charts, "Undone");
    return now;
  };

  const among = after(budget("insertRows", { after: "r4", rows: [{ id: "new" }] }));
  assert.deepEqual(among.charts, [["A3:A9", "B3:B9", "C3:C9", "F1:I10"]]);
  assert.deepEqual(among.formats, ["C3:C9", "D3:D9", "A3:E9"]);
  assert.deepEqual(among.formulas, [
    ...left(["Jan", "Feb"]),
    ...left(["Mar", "Apr", "May", "Jun"], 6),
    ...totals(3, 9),
  ]);
  // After the last of them, it isn't one of them.
  const under = after(budget("insertRows", { after: "r8", rows: [{ id: "new" }] }));
  assert.deepEqual([under.charts, under.formats], [[["A3:A8", "B3:B8", "C3:C8", "F1:I10"]], start.formats]);
  // The first and the last of them go.
  const less = after(budget("deleteRows", { rows: ["r3", "r8"] }));
  assert.deepEqual(less.charts, [["A3:A6", "B3:B6", "C3:C6", "F1:I7"]]);
  assert.deepEqual(less.formulas, [...left(["Feb", "Mar", "Apr", "May"]), ...totals(3, 6)]);
  // Moved among them, the range is the same, and what's in it isn't.
  const moved = after(budget("moveRows", { rows: ["r3"], after: "r5" }));
  assert.deepEqual([moved.charts, moved.formats], [start.charts, start.formats]);
  assert.deepEqual(moved.formulas, [...left(["Feb", "Mar", "Jan", "Apr", "May", "Jun"]), ...totals(3, 8)]);
  // Moved away from them, it's no more one of them.
  assert.deepEqual(after(budget("moveRows", { rows: ["r8"], after: "r9" })).charts, [
    ["A3:A7", "B3:B7", "C3:C7", "F1:I9"],
  ]);
  // Sorted, each formula is about its own row still, and the total is under them.
  const rows = sortable(open(charts).book(), "budget");
  const sorted = after(budget("orderRows", { rows: sortedBy(rows, "actual", true, "en-US") }));
  assert.deepEqual(sorted.formulas, [...left(["Apr", "May", "Feb", "Mar", "Jan", "Jun"]), ...totals(3, 8)]);
  assert.deepEqual(sorted.charts, start.charts);

  // A column among them: the title is over it too.
  const wider = after(budget("insertColumns", { after: "planned", columns: [{ id: "x" }] }));
  assert.deepEqual(wider.charts, [["A3:A8", "B3:B8", "D3:D8", "G1:J9"]]);
  assert.deepEqual([wider.formats, wider.merged], [["D3:D8", "E3:E8", "A3:F8"], [[1, "month", { columns: 6 }]]]);
  assert.equal(wider.formulas[0], "Jan left =B3-D3");
  // One that's gone takes what goes by it alone along, and what's left of a formula says so.
  const fewer = after(budget("deleteColumns", { columns: ["planned"] }));
  assert.deepEqual(fewer.charts, [["A3:A8", "B3:B8", "E1:H9"]]);
  assert.deepEqual([fewer.formats, fewer.merged], [["C3:C8", "A3:D8"], [[1, "month", { columns: 4 }]]]);
  assert.equal(fewer.formulas[0], "Jan left =#REF!-B3");
  // The title goes on when its first column goes.
  assert.deepEqual(after(budget("deleteColumns", { columns: ["month"] })).merged, [[1, "planned", { columns: 4 }]]);
});

test("rows and columns that are put in another order stay in what names all of them", () => {
  const sum = (range, value) => ({ formula: `=SUM(${range})`, value });
  const rows = [
    ["Month", "Rent", "Food", "Fun", "All"],
    ["Jan", 1, 2, 3, sum("B2:D2", 6)],
    ["Feb", 2, 3, 4, sum("B3:D3", 9)],
    ["Mar", 3, 4, 5, sum("B4:D4", 12)],
    ["Sum", sum("B2:B4", 6)],
    ["Share", { formula: "=B2/SUM(B2:B4)", value: 1 / 6 }],
  ];
  const conditionalFormats = [{ range: "B2:B4", when: { ">": 2 }, style: { bold: true } }];
  const plots = [{ id: "c", x: "A2:A4", series: [{ values: "B2:B4" }], at: "G1:J9" }];
  const columns = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
  const files = {
    "sheet.json": JSON.stringify({ tabs: [{ id: "t", name: "T", columns, conditionalFormats, charts: plots }] }),
    "rows.json": JSON.stringify({
      t: rows.map((row, y) => ({ id: `r${y + 1}`, cells: Object.fromEntries(row.map((c, x) => ["abcde"[x], c])) })),
    }),
  };
  const after = (...edits) => {
    const sheet = open(files);
    for (const [kind, what, below] of edits)
      sheet.edit({ kind, tab: "t", [kind.slice(4).toLowerCase()]: what, after: below });
    const now = sheet.files();
    validate(now);
    while (sheet.live.undoes) sheet.undo();
    assert.deepEqual(sheet.files(), files, "Undone");
    const [{ tabs }, { t }] = [shapeOf(now), rowsOf(now)];
    const formula = (row, column) => t.find(({ cells }) => cells.a === row).cells[column].formula.slice(1);
    const [{ conditionalFormats: formats, charts }] = tabs;
    return {
      order: t.map(({ cells }) => cells.a).join(" "),
      formulas: [formula("Sum", "b"), formula("Share", "b"), formula("Jan", "e")],
      ranges: [formats[0].range, charts[0].x, charts[0].series[0].values],
    };
  };
  const whole = ["B2:B4", "A2:A4", "B2:B4"];
  // The first below the last, the last above the first, one in between over either end, and two at once.
  for (const [moved, below, order, jan] of [
    [["r2"], "r4", "Feb Mar Jan", 4],
    [["r4"], "r1", "Mar Jan Feb", 3],
    [["r3"], "r1", "Feb Jan Mar", 3],
    [["r3"], "r4", "Jan Mar Feb", 2],
    [["r2", "r3"], "r4", "Mar Jan Feb", 3],
    [["r3", "r4"], "r1", "Feb Mar Jan", 4],
    [["r2", "r4"], "r3", "Feb Jan Mar", 3],
  ])
    assert.deepEqual(after(["moveRows", moved, below]), {
      order: `Month ${order} Sum Share`,
      formulas: ["SUM(B2:B4)", `B${jan}/SUM(B2:B4)`, `SUM(B${jan}:D${jan})`],
      ranges: whole,
    });
  for (const [moved, below] of [
    [["b"], "d"],
    [["d"], "a"],
    [["c"], "a"],
    [["b", "c"], "d"],
  ])
    assert.equal(after(["moveColumns", moved, below]).formulas[2], "SUM(B2:D2)");
  // On the other side of something else they're out of it.
  assert.deepEqual(after(["moveRows", ["r2"], "r5"]), {
    order: "Month Feb Mar Sum Jan Share",
    formulas: ["SUM(B2:B3)", "B5/SUM(B2:B3)", "SUM(B5:D5)"],
    ranges: ["B2:B3", "A2:A3", "B2:B3"],
  });
  assert.equal(after(["moveColumns", ["b"], "e"]).formulas[2], "SUM(B2:C2)");
  // A sum that got among its own cells is out of them again where it's moved right beside them.
  const among = ["moveRows", ["r5"], "r3"];
  assert.equal(after(among).formulas[0], "SUM(B2:B5)");
  assert.equal(after(among, ["moveRows", ["r5"], "r4"]).formulas[0], "SUM(B2:B4)");
  assert.equal(after(among, ["moveRows", ["r5"], "r1"]).formulas[0], "SUM(B3:B5)");
  assert.equal(after(["moveColumns", ["e"], "b"], ["moveColumns", ["e"], "d"]).formulas[2], "SUM(B2:D2)");
});

test("cells that are cut and pasted take along what names them", () => {
  const [start, hours] = [said(charts), said(charts, 1)];
  const down = (all, by, tab = "") =>
    JSON.parse(
      JSON.stringify(all).replace(/([A-Z])(\d+)(?::([A-Z])(\d+))?/g, (_, a, y, b, z) => {
        const one = `${tab}${a}${Number(y) + by}`;
        return b ? `${one}:${b}${Number(z) + by}` : one;
      }),
    );
  const after = (cells, to, on) => {
    const sheet = open(charts);
    sheet.edit(...moving(sheet.book(), "budget", cells, to, on));
    const files = sheet.files();
    validate(files);
    const now = [said(files), said(files, 1), rowsOf(files)];
    while (sheet.live.undoes) sheet.undo();
    assert.deepEqual(sheet.files(), charts, "Undone");
    return now;
  };
  const lines = ({ charts }) => charts[0].slice(0, 3);

  // The whole table, further down: formulas, conditional formats and the chart name the same cells, which are elsewhere.
  const [table, other, rows] = after("A2:E9", "A12");
  assert.deepEqual(
    [table.formulas, table.formats, lines(table)],
    [down(start.formulas, 10), down(start.formats, 10), down(lines(start), 10)],
  );
  assert.deepEqual([table.charts[0][3], table.merged, other], [start.charts[0][3], start.merged, hours]);
  // With their colors, and nothing is left where they were.
  const { cells: total, ...looks } = rowsOf(charts).budget[8];
  assert.deepEqual(looks, { style: { fill: "gray" }, styles: { left: { color: "green" } } });
  const { cells: moved, ...now } = rows.budget[18];
  assert.deepEqual([now, moved.left.value, total.left.value], [looks, 1630, 1630]);
  assert.deepEqual([rows.budget[1], rows.budget[8], rows.budget[11].head], [{ cells: {} }, { cells: {} }, true]);
  // Of a row that has more in it, each has the color that it had. What's left has its own.
  const some = after("B9:D9", "B12")[2].budget;
  assert.deepEqual(some[8], { cells: { month: "Total" }, style: { fill: "gray" } });
  assert.deepEqual(
    [some[11].style, some[11].styles],
    [undefined, { planned: { fill: "gray" }, actual: { fill: "gray" }, left: { fill: "gray", color: "green" } }],
  );
  // Over some of where they were, and over the total.
  const [over] = after("A3:E8", "A4");
  assert.deepEqual([over.formulas, over.formats], [down(start.formulas.slice(0, 6), 1), down(start.formats, 1)]);
  // The chart's lines are called what the headers say still, so the row that's blank now is theirs too.
  assert.deepEqual(lines(over), ["A3:A9", "B3:B9", "C3:C9"]);
  // A merged cell goes whole.
  assert.deepEqual(after("A1:E1", "A11")[0].merged, [[11, "month", { columns: 5 }]]);
  // To another tab: there, they name their own.
  const [from, to] = after("A2:E9", "A12", "hours");
  assert.deepEqual([from.formulas, lines(from)], [[], down(lines(start), 10, "'Busy hours'!")]);
  assert.deepEqual(from.formats, start.formats);
  assert.deepEqual(
    to.formulas.slice(-9),
    down(start.formulas, 10).map((s) =>
      s.replace("planned", "h8").replace("actual", "h10").replace("left =S", "h12 =S").replace("left =B", "h12 =B"),
    ),
  );
});

test("what's cut names what it did, and so does what named some of it", () => {
  const cell = (formula) => ({ formula, value: 1 });
  const columns = ["a", "b", "c", "d"].map((id) => ({ id }));
  const files = {
    "sheet.json": JSON.stringify({
      tabs: [
        {
          ...{ id: "t", name: "T", columns },
          conditionalFormats: [
            { range: "A1:A2", when: { ">": { column: "b" } }, style: { bold: true } },
            { range: "A1:A3", when: { ">": 1 }, style: { bold: true } },
          ],
        },
        { id: "u", name: "It's", columns },
      ],
    }),
    "rows.json": JSON.stringify({
      t: [
        { cells: { a: 1, b: 2, c: cell("=A1+$B$3+A2"), d: cell("=SUM(A1:A2)") } },
        { cells: { a: 3, b: 4, c: cell("='It''s'!A1*A1"), d: cell("=SUM(A1:A3)") } },
        { cells: { b: 5, c: { formula: "=SEQUENCE(2)", value: 1 }, d: cell("=SUM(A:A)") } },
        { cells: { c: { spill: "C3", value: 2 }, d: "Over" } },
      ],
      u: [{ cells: { a: 6, b: cell("=T!A1&T!C3"), c: cell("=SUM(T!A1:B2)") } }, { cells: {} }, { cells: {} }],
    }),
  };
  validate(files);
  const after = (cells, to, on = "t") => {
    const sheet = open(files);
    sheet.edit(...moving(sheet.book(), "t", cells, to, on));
    const now = sheet.files();
    validate(now);
    sheet.undo();
    assert.deepEqual(sheet.files(), files, "Undone");
    const rows = rowsOf(now);
    const short = ({ cells }) =>
      ["a", "b", "c", "d"].map(
        (id) => cells[id]?.formula ?? (cells[id]?.spill ? [cells[id].spill, cells[id].value] : (cells[id] ?? null)),
      );
    return { t: rows.t.map(short), u: rows.u.map(short), formats: shapeOf(now).tabs[0].conditionalFormats };
  };
  // One cell: a range that has it goes on naming the others, as elsewhere.
  const one = after("A1", "B1");
  assert.deepEqual(one.t[0], [null, 1, "=B1+$B$3+A2", "=SUM(A1:A2)"]);
  assert.deepEqual([one.t[1][2], one.t[2][3], one.u[0][1]], ["='It''s'!A1*B1", "=SUM(A:A)", "=T!B1&T!C3"]);
  // What it looks at stays in its rows, so the format goes along where that's still beside it.
  const two = after("A1:A2", "D1");
  assert.deepEqual(two.t.slice(0, 2), [
    [null, 2, "=D1+$B$3+D2", 1],
    [null, 4, "='It''s'!A1*D1", 3],
  ]);
  assert.deepEqual(
    two.formats.map((f) => f.range),
    ["D1:D2", "A1:A3"],
  );
  assert.deepEqual(
    after("A1:A2", "A3").formats.map((f) => f.range),
    ["A1:A2", "A1:A3"],
  );
  const both = after("A1:B2", "C1");
  assert.deepEqual(both.formats[0], { range: "C1:C2", when: { ">": { column: "d" } }, style: { bold: true } });
  // Formulas to another tab, and what they fill.
  const all = after("C1:D4", "A1", "u");
  assert.deepEqual(all.u, [
    ["=T!A1+T!$B$3+T!A2", "=SUM(T!A1:A2)", "=SUM(T!A1:B2)", null],
    ["='It''s'!A1*T!A1", "=SUM(T!A1:A3)", null, null],
    ["=SEQUENCE(2)", "=SUM(T!A:A)", null, null],
    [["A3", 2], "Over", null, null],
  ]);
  assert.deepEqual(
    all.t.map((r) => r.slice(2)),
    [
      [null, null],
      [null, null],
      [null, null],
      [null, null],
    ],
  );
  // A filled cell alone is what it says, and stays where it is. And so does one where nothing is put.
  assert.deepEqual(after("C4:D4", "A2").t.slice(1), [
    [2, "Over", "='It''s'!A1*A1", "=SUM(A1:A3)"],
    [null, 5, "=SEQUENCE(2)", "=SUM(A:A)"],
    [null, null, ["C3", 2], null],
  ]);
  assert.deepEqual(after("A3:A4", "C3").t.slice(2), [
    [null, 5, null, "=SUM(A:A)"],
    [null, null, ["C3", 2], "Over"],
  ]);
  // A formula alone fills the cells beside where it is then.
  assert.deepEqual(after("C3", "A3").t.slice(2), [
    ["=SEQUENCE(2)", 5, null, "=SUM(A:A)"],
    [null, null, null, "Over"],
  ]);
  // A tab's only column, to one that goes on: it names no others.
  assert.equal(after("A1:A4", "B1", "u").t[2][3], "=SUM('It''s'!B:B)");
  const sheet = open(files);
  assert.throws(
    () =>
      sheet.edit({
        kind: "moveCells",
        from: { tab: "t", rows: ["r1"], columns: ["a"] },
        to: { tab: "u", rows: ["gone"], columns: ["a"] },
      }),
    { message: "That row is gone." },
  );
});

test("a range that goes on to the last row names the same cells still when they're moved", () => {
  const files = {
    "sheet.json": JSON.stringify({ tabs: [{ id: "t", name: "T", columns: [{ id: "a" }, { id: "b" }] }] }),
    "rows.json": JSON.stringify({
      t: ["=SUM(A4:A)", "=SUM(A5:A20)", "=SUM(A:A2)", "=SUM(A3:A)", "=SUM(A:A)"].map((formula, i) => ({
        cells: { a: i + 1, b: { formula, value: 1 } },
      })),
    }),
  };
  const moved = (rows, after) => {
    const sheet = open(files);
    sheet.edit({ kind: "moveRows", tab: "t", rows, after });
    const formulas = Object.fromEntries(rowsOf(sheet.files()).t.map(({ cells }) => [cells.a, cells.b.formula]));
    sheet.undo();
    assert.deepEqual(sheet.files(), files);
    return Object.values(formulas);
  };
  assert.deepEqual(moved(["r4", "r5"], "r1"), ["=SUM(A2:A3)", "=SUM(A3:A3)", "=SUM(A:A4)", "=SUM(A5:A)", "=SUM(A:A)"]);
  assert.deepEqual(moved(["r1", "r2"], null), ["=SUM(A4:A)", "=SUM(A5:A20)", "=SUM(A:A2)", "=SUM(A3:A)", "=SUM(A:A)"]);
  assert.deepEqual(moved(["r1", "r2"], "r4"), ["=SUM(A2:A)", "=SUM(A5:A20)", "=SUM(A3:A4)", "=SUM(A1:A)", "=SUM(A:A)"]);
});

test("references that are written in some other way follow their cells too, and over several tabs they stay", () => {
  const formulas = [
    "=2024!A1:B2+'2024'!A1+2024",
    "=SUM(B:B3)",
    "=SUM(B3:B)",
    "=SUM(One:2024!A1)",
    "=SUM('One:2024'!A1)",
  ];
  const columns = [{ id: "a" }, { id: "b" }];
  const files = {
    "sheet.json": JSON.stringify({
      tabs: [
        { id: "t", name: "One", columns },
        { id: "y", name: "2024", columns },
      ],
    }),
    "rows.json": JSON.stringify({
      t: formulas.map((formula) => ({ cells: { a: { formula, value: 1 }, b: 2 } })),
      y: [{ cells: { a: 5, b: 6 } }, { cells: { a: 7, b: 8 } }],
    }),
  };
  const sheet = open(files);
  const after = (kind, more) => {
    sheet.edit({ kind, ...more });
    const now = rowsOf(sheet.files()).t.flatMap(({ cells }) => cells.a?.formula ?? []);
    sheet.undo();
    assert.deepEqual(sheet.files(), files, kind);
    return now.map((formula, i) => (formula === formulas[i] ? "" : formula));
  };
  const [none, row, column] = [["", "", "", "", ""], [{ id: "n" }], [{ id: "n" }]];
  assert.deepEqual(after("insertRows", { tab: "y", after: null, rows: row }), [
    "='2024'!A2:B3+'2024'!A2+2024",
    ...none.slice(1),
  ]);
  assert.deepEqual(after("renameTab", { tab: "y", name: "2025" }), ["='2025'!A1:B2+'2025'!A1+2024", ...none.slice(1)]);
  assert.deepEqual(after("renameTab", { tab: "t", name: "Two" }), none);
  assert.deepEqual(after("deleteTab", { tab: "y" }), ["=#REF!+#REF!+2024", ...none.slice(1)]);
  assert.deepEqual(after("insertRows", { tab: "t", after: null, rows: row }), ["", "=SUM(B:B4)", "=SUM(B4:B)", "", ""]);
  const moved = after("insertColumns", { tab: "t", after: null, columns: column });
  assert.deepEqual(moved, ["", "=SUM(C:C3)", "=SUM(C3:C)", "", ""]);
});

test("a sort leaves headers where they are, and what sums up the rest at the end", () => {
  // Rows of words, a number and a formula. -> the words of those that a sort puts in order.
  const sorted = (rows, frozen) => {
    const cells = ([who, n, x]) => ({
      ...(who && { who }),
      ...(n != null && { n: typeof n === "string" ? { formula: n, value: 1 } : n }),
      ...(x && { x: { formula: x, value: 1 } }),
    });
    const columns = [{ id: "who" }, { id: "n" }, { id: "x" }];
    const files = {
      "sheet.json": JSON.stringify({ tabs: [{ id: "t", name: "A tab", columns, ...(frozen && { frozen }) }] }),
      "rows.json": JSON.stringify({
        t: rows.map((r) => ({ cells: cells(r), ...(r[0] === "Name" && { head: true }) })),
      }),
    };
    validate(files);
    return sortable(open(files).book(), "t").map((r) => r.cells.who ?? "");
  };
  const ann = ["Ann", 1];
  const bob = ["Bob", 2];
  const cy = ["Cy", 3];
  assert.deepEqual(sorted([["Name"], ann, bob, cy]), ["Ann", "Bob", "Cy"]);
  assert.deepEqual(sorted([ann, bob, cy], { rows: 1 }), ["Bob", "Cy"], "Frozen");
  // Some of them, with blank rows before, among and after.
  const totals = [
    ["Total", "=SUM(B2:B4)"],
    ["Average", "=ROUND(AVERAGE('A tab'!B$2:B$4),1)"],
    [],
    ["Rest", "=9-SUM(A2:C4)"],
    [],
  ];
  assert.deepEqual(sorted([["Name"], ann, bob, cy, ...totals]), ["Ann", "Bob", "Cy"], "Totals");
  assert.deepEqual(sorted([["Name"], ann, bob, cy, [], totals[0]]), ["Ann", "Bob", "Cy"], "After a blank row");
  // One that isn't at the end is a row as any other.
  assert.deepEqual(
    sorted([["Name"], ann, bob, cy, totals[0], ["Di", 4]]),
    ["Ann", "Bob", "Cy", "Total", "Di"],
    "Among them",
  );
  // A sum so far, a share of the whole and what's looked up are in each row.
  const each = (formula) => [ann, bob, cy].map((r, i) => [...r, formula(i + 2)]);
  for (const formula of [
    (y) => `=SUM(B$2:B${y})`,
    (y) => `=B${y}/SUM(B$2:B$4)`,
    (y) => `=AVERAGE(B1:B${y - 1})`,
    () => "=MAX(B2:B4)",
  ])
    assert.deepEqual(sorted([["Name"], ...each(formula)]), ["Ann", "Bob", "Cy"], formula(4));
});

test("rows that several people put in at one place at once are sorted like any others", () => {
  const at = { head: "a0", b: "a1", c: "a1", d: "a1", total: "a1", under: "a2" };
  const charts = [{ kind: "line", x: "A2:A4", series: [{ values: "B2:B4" }], at: "D2:H8" }];
  const shape = { tabs: [{ id: "t", name: "T", columns: [{ id: "a" }, { id: "b" }], charts }] };
  const rows = Object.entries(at).map(([id, at], i) => [`t/${id}`, { at, cells: { a: id, b: i } }]);
  const sheet = open(
    { "sheet.json": JSON.stringify(shape) },
    { app: { "sheet/shape": shape, ...Object.fromEntries(rows) } },
  );
  const start = sheet.live.rows;
  for (const order of ["bcd", "bdc", "cbd", "cdb", "dbc", "dcb"].map((ids) => [...ids])) {
    sheet.edit({ kind: "orderRows", tab: "t", rows: order });
    assert.deepEqual(
      rowsIn(sheet.book(), "t").map(({ id }) => id),
      ["head", ...order, "total", "under"],
    );
    const [{ x, series }] = Object.values(sheet.book().shape.tabs[0].charts);
    assert.deepEqual(
      [x, Object.values(series)[0].values],
      [`«a.${order[0]}:a.${order[2]}»`, `«b.${order[0]}:b.${order[2]}»`],
    );
    if (sheet.live.undoes) sheet.undo();
    assert.deepEqual(sheet.live.rows, start);
  }
});

test("a chart goes with its cells, and out of the way of what's typed", () => {
  const sheet = open(charts);
  const place = () => said(sheet.files()).charts[0]?.at(-1);
  sheet.edit(budget("insertColumns", { after: "books", columns: ["f", "g", "h", "i"].map((id) => ({ id })) }));
  assert.equal(place(), "F1:I9", "Over blank columns that there are now");
  sheet.edit(budget("writeCells", { cells: [["r4", "g", "Typed"]] }));
  assert.equal(place(), "F5:I13", "Under what's typed");
  assert.equal(sheet.undo() ?? place(), "F1:I9");
  sheet.edit(budget("deleteRows", { rows: ["r3", "r4", "r5", "r6", "r7", "r8"] }));
  assert.deepEqual(
    [place(), sheet.said()],
    [undefined, ["The chart “February and April went over” went with its cells."]],
  );
  sheet.undo();
  assert.equal(place(), "F1:I9");
  // A header isn't one of a chart's numbers.
  sheet.edit(budget("setHeader", { rows: ["r1", "r2", "r3"], head: true }));
  assert.deepEqual(said(sheet.files()).charts[0].slice(0, 3), ["A4:A8", "B4:B8", "C4:C8"]);
  validate(sheet.files());
});

test("a chart's lines are called what their headers say, whatever goes in between", () => {
  const after = (files, ...edits) => {
    const sheet = open(files);
    sheet.edit(...edits);
    const now = sheet.files();
    validate(now);
    while (sheet.live.undoes) sheet.undo();
    assert.deepEqual(sheet.files(), files, "Undone");
    return [...said(now).charts[0].slice(0, 3), ...namesIn(now)[0]];
  };
  const names = ["Planned", "Actual"];
  const put = (after, more) => budget("insertRows", { after, rows: [{ id: "x", ...more }, { id: "y" }] });
  assert.deepEqual(after(charts, put("r2")), ["A3:A10", "B3:B10", "C3:C10", ...names]);
  // A row from elsewhere, or from further down in it.
  for (const [row, to] of [
    ["r9", 9],
    ["r6", 8],
    ["r8", 8],
  ])
    assert.deepEqual(
      after(charts, budget("moveRows", { rows: [row], after: "r2" })),
      ["A", "B", "C"].map((x) => `${x}3:${x}${to}`).concat(names),
    );
  // The headers go somewhere else, or there are others: those are what names them.
  assert.deepEqual(after(charts, budget("moveRows", { rows: ["r2"], after: null })).slice(0, 3), [
    "A3:A8",
    "B3:B8",
    "C3:C8",
  ]);
  const heads = put("r2", { head: true, cells: { planned: "Plan", actual: "Spent" } });
  assert.deepEqual(after(charts, { ...heads, rows: heads.rows.slice(0, 1) }).slice(1), [
    "B4:B9",
    "C4:C9",
    "Plan",
    "Spent",
  ]);

  // On another tab, along a row, up to a column. One that has a name of its own needs no header.
  const across = {
    "sheet.json": JSON.stringify({
      tabs: [
        {
          ...{ id: "c", name: "Chart", columns: [{ id: "a" }] },
          charts: [
            {
              id: "one",
              kind: "line",
              x: "T!B1:D1",
              series: ["T!B2:D2", "T!B3:D3"].map((values) => ({ values })),
              at: "C1:F9",
            },
            { id: "two", kind: "line", series: [{ values: "T!B2:D2", name: "Own" }], at: "G1:J9" },
            { id: "three", kind: "bar", series: [{ values: "T!B2" }], at: "K1:N9" },
          ],
        },
        { id: "t", name: "T", columns: ["a", "b", "c", "d"].map((id) => ({ id })) },
      ],
    }),
    "rows.json": JSON.stringify({
      t: [
        { cells: { b: "Jan", c: "Feb", d: "Mar" } },
        { cells: { a: "Rent", b: 1, c: 2, d: 3 } },
        { cells: { a: "Food", b: 4, c: 5, d: 6 } },
      ],
    }),
  };
  validate(across);
  assert.deepEqual(namesIn(across), [["Rent", "Food"], ["Own"], ["Jan"]]);
  const wide = open(across);
  wide.edit({ kind: "insertColumns", tab: "t", after: "a", columns: [{ id: "x" }] });
  assert.deepEqual(
    shapeOf(wide.files()).tabs[0].charts.map(({ x, series }) => [x, ...series.map((one) => one.values)]),
    [
      ["T!B1:E1", "T!B2:E2", "T!B3:E3"],
      [undefined, "T!C2:E2"],
      [undefined, "T!C2"],
    ],
  );
  wide.edit({ kind: "insertRows", tab: "t", after: "r1", rows: [{ id: "x" }] });
  assert.deepEqual(namesIn(wide.files()), [["Rent", "Food"], ["Own"], ["Jan"]]);
  assert.equal(shapeOf(wide.files()).tabs[0].charts[2].series[0].values, "T!C2:C3");
  validate(wide.files());
});

test("a chart has as many cells as the format lets it, and no more", () => {
  const files = {
    "sheet.json": JSON.stringify({
      tabs: [
        {
          ...{ id: "t", name: "T", columns: [{ id: "a" }, { id: "b" }] },
          charts: [
            { id: "one", kind: "line", x: "A2:A1001", series: [{ values: "B2:B1001" }], at: "D1:G9" },
            { id: "two", kind: "line", series: [{ values: "B2:B" }], at: "H1:K9" },
          ],
        },
      ],
    }),
    "rows.json": JSON.stringify({
      t: Array.from({ length: 1001 }, (_, i) => ({ cells: { a: `Row ${i + 1}`, b: i || "Header" } })),
    }),
  };
  validate(files);
  const sheet = open(files);
  sheet.edit({ kind: "insertRows", tab: "t", after: "r500", rows: [{ id: "x" }] });
  const ranges = () => shapeOf(sheet.files()).tabs[0].charts.map(({ x, series }) => [x, series[0].values]);
  assert.deepEqual(ranges(), [
    ["A2:A1001", "B2:B1001"],
    [undefined, "B2:B1001"],
  ]);
  validate(sheet.files());
  sheet.undo();
  assert.deepEqual(sheet.files(), files);
});

test("what's undone covers the rows that it did, whatever somebody else has changed since", () => {
  const start = said(charts);
  const lines = ({ charts }) => charts[0].slice(0, 3);
  for (const theirs of [false, true]) {
    const sheet = open(charts);
    // A header goes among the numbers. The chart covers those after it: from the same row to the same one, further down.
    sheet.edit(budget("moveRows", { rows: ["r2", "r3"], after: "r4" }));
    const moved = said(sheet.files());
    assert.deepEqual(lines(moved), ["A4:A8", "B4:B8", "C4:C8"]);
    if (theirs) {
      const other = open(sheet.files());
      other.edit(budget("insertRows", { after: null, rows: [{ id: "x", cells: { month: "Theirs" } }] }));
      sheet.given(other.files());
    }
    const down = (text) => text.replace(/\d+/g, (n) => Number(n) + (theirs ? 1 : 0));
    for (const how of ["undo", "redo", "undo"]) {
      sheet[how]();
      const now = said(sheet.files());
      const as = how === "redo" ? moved : start;
      assert.deepEqual(
        [lines(now), now.formats, now.formulas],
        [lines(as), as.formats, as.formulas].map((all) => all.map(down)),
      );
    }
    if (theirs) assert.equal(rowsOf(sheet.files()).budget[0].cells.month, "Theirs");
    else assert.deepEqual(sheet.files(), charts);
  }
});

test("a row that's back above a chart's numbers is one of them, as it was", () => {
  // The second of its rows goes further down, or out. Then somebody else takes out the first.
  for (const edit of [budget("moveRows", { rows: ["r4"], after: "r6" }), budget("deleteRows", { rows: ["r4"] })]) {
    const sheet = open(charts);
    sheet.edit(edit);
    const other = open(sheet.files());
    other.edit(budget("deleteRows", { rows: ["r3"] }));
    sheet.given(other.files());
    sheet.undo();
    const now = sheet.files();
    const months = rowsOf(now).budget.map(({ cells }) => cells.month);
    assert.deepEqual(months.slice(1, 7), ["Month", "Feb", "Mar", "Apr", "May", "Jun"]);
    assert.deepEqual(
      [said(now).charts[0].slice(0, 3), namesIn(now)[0]],
      [
        ["A3:A7", "B3:B7", "C3:C7"],
        ["Planned", "Actual"],
      ],
    );
  }
});

test("a chart covers what it did once rows that were sorted and moved are back", () => {
  const sheet = open(charts);
  const past = [];
  for (const edit of [
    budget("orderRows", { rows: ["r8", "r9", "r3", "r5", "r7", "r4", "r6"] }),
    budget("moveRows", { rows: ["r1"], after: "r9" }),
    budget("deleteRows", { rows: ["r1"] }),
    budget("orderRows", { rows: ["r6", "r4", "r7", "r5", "r3", "r8", "r9"] }),
    budget("moveRows", { rows: ["r4"], after: "r5" }),
  ]) {
    past.push(sheet.files());
    sheet.edit(edit);
  }
  for (const files of past.reverse()) {
    sheet.undo();
    assert.deepEqual(said(sheet.files()), said(files));
  }
  assert.deepEqual(sheet.files(), charts);
});

test("a merged cell is moved whole, and comes apart for what's put under it", () => {
  const sheet = open(charts);
  const no = (message, ...edits) => assert.throws(() => sheet.edit(...edits), { message });
  no(
    "Columns A to E share a merged cell: move them together.",
    budget("moveColumns", { columns: ["actual"], after: null }),
  );
  no("Rows 1 to 2 share a merged cell: move them together.", {
    kind: "moveRows",
    tab: "hours",
    rows: ["r1"],
    after: "r5",
  });
  no("Rows 1 to 2 share a merged cell, so no row goes between them.", {
    kind: "moveRows",
    tab: "hours",
    rows: ["r5"],
    after: "r1",
  });
  assert.deepEqual(sheet.files(), charts);
  sheet.edit({ kind: "moveRows", tab: "hours", rows: ["r1", "r2"], after: "r4" });
  assert.deepEqual(
    said(sheet.files(), 1).merged.map(([y, ...one]) => [y, one[0]]),
    [
      [3, "day"],
      [3, "h8"],
      [3, "h12"],
    ],
  );
  sheet.undo();
  sheet.edit(budget("writeCells", { cells: [["r1", "left", "Typed"]] }));
  assert.deepEqual(said(sheet.files()).merged, []);
  assert.deepEqual(rowsOf(sheet.files()).budget[0].cells, {
    month: "Harbor Coffee, first half of 2027",
    left: "Typed",
  });
  validate(sheet.files());
});

test("whatever is done to a sheet, its files are valid, and undone it's as it was", () => {
  const rich = {
    "sheet.json": JSON.stringify({
      tabs: [
        {
          ...{ id: "one", name: "One", frozen: { rows: 1 } },
          columns: ["a", "b", "c", "d"].map((id) => ({ id })),
          conditionalFormats: [
            { range: "B2:C6", when: { ">": 5 }, style: { bold: true } },
            { range: "A2:A5", scale: [{ color: "#ffffff" }, { color: "red" }] },
          ],
          charts: [{ id: "c", kind: "line", series: [{ values: "B2:B6" }, { values: "Two!A1:A3" }], at: "F2:I9" }],
        },
        { id: "two", name: "Two", columns: [{ id: "a" }, { id: "b" }, { id: "c" }] },
      ],
    }),
    "rows.json": JSON.stringify({
      one: [
        { head: true, cells: { a: "Name", b: "N" }, merged: { b: { columns: 2 } } },
        ...[4, 8, 2, 9, 6].map((n, i) => ({
          cells: { a: `Row ${i}`, b: n, c: { formula: `=B${i + 2}*Two!$A$1`, value: n } },
        })),
        { cells: { a: "All", b: { formula: "=SUM(B2:B6)", value: 29 } }, merged: { b: { columns: 2, rows: 2 } } },
        { cells: {} },
      ],
      two: [1, 2, 3].map((n) => ({ cells: { a: n, b: { formula: "=SUM(One!B:B)", value: 1 } } })),
    }),
  };
  const all = [];
  for (const files of [charts, rich])
    for (let seed = 1; seed <= 12; seed++) {
      const { sheet, states, wrong } = hands(files, seed, 40);
      assert.deepEqual(wrong, [], `Seed ${seed}`);
      all.push(...states.map(({ files }) => files));
      const last = sheet.files();
      while (sheet.live.undoes) sheet.undo();
      assert.deepEqual(sheet.files(), files, `Seed ${seed}, undone`);
      while (sheet.live.redoes) sheet.redo();
      assert.deepEqual(rowsOf(sheet.files()), rowsOf(last), `Seed ${seed}, done again`);
    }
  assert.ok(all.length > 700, `${all.length} sheets`);
  // A chart may be left with nothing to draw, by whoever clears its cells or makes them all headers.
  const left = /holds no numbers|has the header row \d+ in it/;
  validateBut(left, ...all.filter((_, i) => i % 3 === 0));
});

// One that's calculated, as it is in the page.
async function calculated(files, more) {
  const sheet = open(files, { calculator: hear, ...more });
  await sheet.ready();
  sheet.calculate();
  return sheet;
}
const valuesIn = (files, tab, row) =>
  Object.fromEntries(
    Object.entries(rowsOf(files)[tab][row].cells).map(([id, cell]) => [id, cell?.formula ? cell.value : cell]),
  );

test("what formulas come to goes to the app with what made it so", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sheet = await calculated(charts);
  assert.deepEqual(sheet.sent, [], "Opened");
  const type = (row, column, cell) => sheet.edit(budget("writeCells", { cells: [[row, column, cell]] }));
  type("r4", "planned", 4300);
  assert.deepEqual(sheet.sent, [], "It waits for what comes of it");
  sheet.calculate();
  assert.deepEqual([sheet.sent.length, sheet.sent[0].paths], [1, ["rows.json"]]);
  // Each row is a line, and only what's other is another one.
  assert.deepEqual(lines(charts["rows.json"], sheet.files()["rows.json"]), [
    '    { "cells": { "month": "Feb", "planned": 4300, "actual": 4510, "left": { "formula": "=B4-C4", "value": -210 }, "books": "Closed" } },',
    '    { "cells": { "month": "Total", "planned": { "formula": "=SUM(B3:B8)", "value": 27700 }, "actual": { "formula": "=SUM(C3:C8)", "value": 25970 }, "left": { "formula": "=SUM(D3:D8)", "value": 1730 } }, "style": { "fill": "gray" }, "styles": { "left": { "color": "green" } } }',
  ]);
  sheet.undo();
  sheet.calculate();
  assert.deepEqual([sheet.files(), sheet.sent.length], [charts, 2]);

  // One that takes long goes by itself after a moment, and what comes of it after that.
  type("r4", "planned", 4300);
  t.mock.timers.tick(249);
  assert.equal(sheet.sent.length, 2);
  t.mock.timers.tick(1);
  assert.equal(sheet.sent.length, 3);
  assert.equal(valuesIn(sheet.files(), "budget", 8).planned, 27_600);
  // Those made while it's worked out are one with what comes of them all.
  type("r5", "planned", 4700);
  type("r6", "planned", 4700);
  sheet.calculate();
  assert.equal(sheet.sent.length, 4);
  assert.equal(valuesIn(sheet.files(), "budget", 8).planned, 27_900);
  // Where nothing's calculated, nothing waits.
  const plain = await calculated({
    "sheet.json": charts["sheet.json"],
    "rows.json": '{ "budget": [{ "cells": {} }] }',
  });
  plain.edit(budget("writeCells", { cells: [["r1", "month", "Words"]] }));
  assert.equal(plain.sent.length, 1);
  while (sheet.live.undoes) sheet.undo();
  sheet.calculate();
  assert.deepEqual(sheet.files(), charts);
});

// A few cells whose formulas have values that nothing here comes to, beside others.
const held = {
  "sheet.json": '{ "tabs": [{ "id": "t", "name": "T", "columns": [{ "id": "a" }, { "id": "b" }, { "id": "c" }] }] }',
  "rows.json": `{ "t": [
    { "cells": { "a": 1, "b": { "formula": "=VALUE(\\"x\\")+A1", "value": 10 }, "c": { "formula": "=A1*2", "value": 2 } } },
    { "cells": { "a": 2, "b": { "formula": "=VALUE(\\"x\\")+A2", "value": 20 }, "c": { "formula": "=A2*2", "value": 4 } } }
  ] }`,
};
const typeIn = (sheet, row, column, cell) => sheet.edit({ kind: "writeCells", tab: "t", cells: [[row, column, cell]] });
const all = (sheet) =>
  rowsIn(sheet.book(), "t").map((r) => ["a", "b", "c"].map((id) => valueOf(cellOf(r, id)) ?? null));
const no = { error: "#VALUE!" };

test("what's changed before formulas can be calculated is worked out once they can", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let load;
  const sheet = open(held, { calculator: hear, engine: () => new Promise((done) => (load = done)) });
  typeIn(sheet, "r1", "a", 5);
  t.mock.timers.tick(250);
  assert.deepEqual([sheet.sent.length, valuesIn(sheet.files(), "t", 0)], [1, { a: 5, b: 10, c: 2 }]);
  load({ script: "", wasm: new ArrayBuffer(0) });
  await sheet.ready();
  sheet.calculate();
  // One of those that can't be calculated names what's changed, and the other doesn't.
  assert.deepEqual(all(sheet), [
    [5, no, 10],
    [2, 20, 4],
  ]);
  assert.deepEqual([sheet.sent.length, valuesIn(sheet.files(), "t", 0)], [2, { a: 5, b: no, c: 10 }]);
  sheet.undo();
  sheet.calculate();
  assert.deepEqual(all(sheet)[0], [1, 10, 2]);
});

test("an app with nothing to calculate formulas with keeps their values, and has no new ones until it has that", async () => {
  let asked = 0;
  const engine = async () => (asked++, { script: "", wasm: new ArrayBuffer(0) });
  const sheet = open(held, { calculator: hear, engine, none: true });
  const another = (on) => typeIn(on, "r2", "b", { formula: "=A2*2", value: null });
  const not = /^Error: Formulas can't be calculated here, so there can't be new ones\.$/;
  await sheet.ready();
  assert.deepEqual([sheet.live.stuck, asked], [true, 0]);
  // Nothing waits for what comes of a change.
  typeIn(sheet, "r1", "a", 5);
  assert.deepEqual([sheet.sent.length, valuesIn(sheet.files(), "t", 0)], [1, { a: 5, b: 10, c: 2 }]);
  assert.throws(() => another(sheet), not);
  // Once it has that, what was changed meanwhile is saved with what comes of it. What's started goes on.
  sheet.live.none = false;
  await sheet.ready();
  sheet.calculate();
  assert.deepEqual([sheet.live.stuck, asked, valuesIn(sheet.files(), "t", 0)], [false, 1, { a: 5, b: no, c: 10 }]);
  sheet.live.none = true;
  another(sheet);
  sheet.calculate();
  assert.deepEqual([sheet.live.stuck, all(sheet)[1]], [false, [2, 4, 4]]);

  // Without a formula there's nothing to say, until somebody else puts one in.
  const rows = (b) => ({ ...held, "rows.json": JSON.stringify({ t: [{ cells: { a: 1 } }, { cells: { a: 2, b } }] }) });
  const plain = open(rows(), { calculator: hear, engine, none: true });
  assert.throws(() => another(plain), not);
  assert.equal(plain.live.stuck, false);
  plain.given(rows({ formula: "=A2*2", value: 4 }));
  assert.deepEqual([plain.live.stuck, all(plain)[1], asked], [true, [2, 4, null], 1]);
});

test("what calculates formulas is loaded again after it couldn't be, and after it got stuck", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_800_000_000_000 });
  let [asked, there] = [0, false];
  const engine = async () => {
    asked++;
    if (!there) throw new Error("Offline");
    return { script: "", wasm: new ArrayBuffer(0) };
  };
  const plain = { ...held, "rows.json": '{ "t": [{ "cells": { "a": 1 } }, { "cells": { "a": 2 } }] }' };
  const sheet = open(plain, { calculator: hear, engine });
  // Nobody knows before there's a formula.
  typeIn(sheet, "r1", "b", { formula: "=A1+A2", value: null });
  await sheet.ready();
  assert.deepEqual([asked, sheet.live.stuck, all(sheet)[0]], [1, true, [1, null, null]]);
  const another = () => typeIn(sheet, "r2", "b", { formula: "=A2*2", value: null });
  assert.throws(another, /couldn't be loaded, so there can't be new ones yet/);
  const later = async (ms, n) => {
    t.mock.timers.tick(ms);
    const said = sheet.sent.length;
    typeIn(sheet, "r1", "a", n);
    await sheet.ready();
    assert.equal(sheet.sent.length, said + 1, "Nothing waits for it");
  };
  await later(29_000, 5);
  assert.equal(asked, 1);
  await later(1000, 6);
  assert.equal(asked, 2);
  await later(59_000, 7);
  assert.equal(asked, 2);
  there = true;
  t.mock.timers.tick(1000);
  assert.throws(another, /couldn't be loaded/);
  await sheet.ready();
  assert.equal(asked, 3);
  // What was changed meanwhile is saved with what comes of it.
  const said = sheet.sent.length;
  sheet.calculate();
  assert.deepEqual([sheet.live.stuck, sheet.sent.length], [false, said + 1]);
  assert.deepEqual(valuesIn(sheet.files(), "t", 0), { a: 7, b: 9 });
  another();
  sheet.calculate();
  assert.deepEqual(all(sheet)[1], [2, 4, null]);

  // One that says nothing for half a minute.
  const stuck = await calculated(held);
  typeIn(stuck, "r1", "a", 5);
  t.mock.timers.tick(30_000);
  const slow = "That takes too long to calculate, so formulas have the values they had.";
  assert.deepEqual([stuck.said(), all(stuck)[0]], [[slow], [5, 10, 2]]);
  typeIn(stuck, "r2", "c", "Words");
  await stuck.ready();
  stuck.calculate();
  assert.deepEqual(all(stuck), [
    [5, no, 10],
    [2, 20, "Words"],
  ]);
});

test("a cell that a formula filled is filled again when what was typed over it is undone", async () => {
  const sheet = await calculated({
    ...held,
    "rows.json": '{ "t": [{ "cells": {} }, { "cells": {} }, { "cells": {} }] }',
  });
  typeIn(sheet, "r1", "a", { formula: "=SEQUENCE(3)", value: null });
  await sheet.ready();
  sheet.calculate();
  const files = sheet.files();
  assert.deepEqual(rowsOf(files).t[1].cells, { a: { spill: "A1", value: 2 } });
  for (const cell of [{ formula: "=1+1", value: null }, { formula: "=1+2", value: null }, 2, "Words"]) {
    typeIn(sheet, "r2", "a", cell);
    sheet.calculate();
    assert.deepEqual(all(sheet)[0][0], { error: "#SPILL!" });
    sheet.undo();
    sheet.calculate();
    assert.deepEqual(sheet.files(), files, JSON.stringify(cell));
  }
  validate(files);
});

test("a sheet that was saved with other values shows what they come to, and is changed by nobody who looks at it", async () => {
  const off = { ...charts, "rows.json": charts["rows.json"].replace('"value": 27600', '"value": 1') };
  const sheet = await calculated(off);
  const total = (book) => book.rows.get("budget")[8].cells.planned.value;
  assert.deepEqual([total(sheet.book()), sheet.sent], [27_600, []]);
  // It's saved with whatever is changed here next, and isn't undone with that.
  sheet.edit(budget("writeCells", { cells: [["r3", "month", "January"]] }));
  sheet.calculate();
  assert.deepEqual(
    [sheet.sent.length, sheet.files()],
    [1, { ...charts, "rows.json": charts["rows.json"].replace("Jan", "January") }],
  );
  sheet.undo();
  sheet.calculate();
  assert.deepEqual(sheet.files(), charts);
});

test("a formula that fills more than there is gets its rows and columns, and takes them along when it's undone", async () => {
  const files = example("sheet", "sheet.json", "rows.json");
  const sheet = await calculated(files);
  const list = () => rowsOf(sheet.files()).t1;
  const type = (row, column, text) =>
    sheet.edit({
      kind: "writeCells",
      tab: "t1",
      cells: [[row, column, { ...sheet.formula(text, "t1"), value: null }]],
    });
  type("r4", "e", "=SEQUENCE(3, 2)");
  sheet.calculate();
  assert.equal(sheet.sent.length, 1);
  validate(sheet.files());
  const { columns } = shapeOf(sheet.files()).tabs[0];
  assert.deepEqual([columns.length, list().length], [6, 6]);
  assert.deepEqual(list()[5].cells, { e: { spill: "E4", value: 5 }, [columns[5].id]: { spill: "E4", value: 6 } });
  sheet.undo();
  sheet.calculate();
  assert.deepEqual(sheet.files(), files);
  sheet.redo();
  sheet.calculate();
  assert.equal(list()[5].cells.e.value, 5);
  // One of those that somebody else typed in since stays.
  const other = open(sheet.files());
  const { id } = other.book().rows.get("t1")[5];
  other.edit({ kind: "writeCells", tab: "t1", cells: [[id, "a", "Theirs"]] });
  sheet.given(other.files());
  sheet.undo();
  sheet.calculate();
  assert.deepEqual([list().length, list()[4].cells], [5, { a: "Theirs" }]);
});

test("a formula goes on naming the blank cells below a sheet once the rows that were made there are gone", async () => {
  const sheet = await calculated(held);
  typeIn(sheet, "r2", "a", { formula: "=SEQUENCE(3)", value: null });
  sheet.calculate();
  // Somebody else's, of cells beside those that are filled.
  const other = await calculated(sheet.files(), { calculator: calculator() });
  typeIn(other, "r1", "c", { ...other.formula("=SUM(B3:B4)+C4", "t"), value: null });
  other.calculate();
  sheet.given(other.files());
  sheet.undo();
  sheet.calculate();
  const [{ cells }, ...more] = rowsOf(sheet.files()).t;
  assert.deepEqual([cells.c, more.length], [{ formula: "=SUM(B3:B4)+C4", value: 0 }, 1]);
});

test("a formula goes on naming the same blank cells below a sheet, whoever puts rows in or takes some out", () => {
  const files = tabOf([["One"], ["Two"], ["Three"], ["Four"]]);
  const into = (after, n, name = "New") => {
    const rows = Array.from({ length: n }, (_, i) => ({ id: `${name}${i}`, cells: { a: `${name} ${i}` } }));
    return inT("insertRows", { after, rows });
  };
  // One that names a blank cell, and one that names several with the last row: each is typed by itself.
  const type = (sheet, texts) => texts.forEach((text, x) => typeIn(sheet, "r1", "bc"[x], sheet.formula(text, "t")));
  const says = (sheet) => [..."bc"].map((id) => rowsOf(sheet.files()).t[0].cells[id].formula);
  const changed = (files, ...edits) => {
    const sheet = open(files);
    sheet.edit(...edits);
    return sheet;
  };
  // What somebody else did is there, and the next change is made before that's heard of.
  const crossed = (sheet, other) => {
    sheet.crosses(other.files());
    typeIn(sheet, "r1", "a", "Else");
    return says(sheet);
  };
  const texts = ["=A9+G1", "=SUM(A4:A8)"];
  const [two, last] = [into("r2", 2), inT("deleteRows", { rows: ["r4"] })];
  for (const [changes, then, back = texts] of [
    [[two], ["=A11+G1", "=SUM(A6:A10)"]],
    [[inT("deleteRows", { rows: ["r2", "r3"] })], ["=A7+G1", "=SUM(A2:A6)"]],
    [[inT("insertColumns", { after: "a", columns: [{ id: "new" }] })], ["=A9+H1", "=SUM(A4:A8)"]],
    // A row that's put in after the last, or is back there, was a blank one.
    [[into("r4", 2)], texts],
    [[last], ["=A8+G1", "=SUM(A4:A7)"], ["=A8+G1", "=SUM(A4:A7)"]],
    [
      [two, last],
      ["=A10+G1", "=SUM(A6:A9)"],
      ["=A8+G1", "=SUM(A4:A7)"],
    ],
  ]) {
    const [sheet, typed, other] = [open(files), open(files), changed(files, ...changes)];
    for (const one of [sheet, typed]) type(one, texts);
    assert.deepEqual(says(changed(sheet.files(), ...changes)), then);
    assert.deepEqual([crossed(typed, other), crossed(changed(files, ...changes), sheet)], [then, then]);
    for (const _ of texts) sheet.undo();
    sheet.given(other.files());
    for (const _ of texts) sheet.redo();
    assert.deepEqual(says(sheet), then, "Done again");
    // They're somebody else's, and those rows go and come back.
    const mine = changed(files, ...changes);
    const theirs = open(mine.files());
    type(theirs, then);
    mine.given(theirs.files());
    mine.undo();
    assert.deepEqual(says(mine), back, "Undone");
    mine.redo();
    assert.deepEqual(says(mine), then);
  }
  // Two people put one in each.
  const start = open(files);
  type(start, texts);
  const [one, other] = [into("r2", 1, "One"), into("r3", 1, "Two")].map((change) => changed(start.files(), change));
  const were = [one, other].map((sheet) => open(sheet.files()));
  const both = ["=A11+G1", "=SUM(A6:A10)"];
  assert.deepEqual([crossed(one, were[1]), crossed(other, were[0])], [both, both]);
});

test("what somebody types stays, whatever comes of a formula there meanwhile", async () => {
  // A list as long as B1 says, and a total of more rows than there are.
  const files = {
    ...held,
    "rows.json": JSON.stringify({
      t: [
        { cells: { a: { formula: "=SEQUENCE(B1)", value: 1 }, b: 3, c: { formula: "=SUM(B1:B9)", value: 3 } } },
        { cells: { a: { spill: "A1", value: 2 } } },
        { cells: { a: { spill: "A1", value: 3 } } },
      ],
    }),
  };
  const two = calculator();
  const both = async () => [await calculated(files), await calculated(files, { calculator: two })];
  for (const heard of [false, true])
    for (const [n, row, column] of [
      [2, "r3", "a"],
      [6, "r1", "c"],
    ]) {
      const [sheet, other] = await both();
      typeIn(other, row, column, "Theirs");
      other.calculate();
      if (heard) sheet.given(other.files());
      typeIn(sheet, "r1", "b", n);
      if (!heard) sheet.crosses(other.files());
      sheet.calculate();
      const theirs = (one) => rowsOf(one.files()).t[row[1] - 1].cells[column];
      assert.equal(theirs(sheet), "Theirs", `${n}, ${heard ? "heard" : "not heard"}`);
      // And whoever typed it hears of the rest.
      other.given(sheet.files());
      other.calculate();
      assert.deepEqual([theirs(other), all(other)], ["Theirs", all(sheet)]);
      validate(sheet.files());
    }
  // Theirs comes after ours, and isn't made of it.
  const [sheet, other] = await both();
  typeIn(other, "r1", "b", 2);
  other.calculate();
  assert.deepEqual(rowsOf(other.files()).t[2], { cells: {} });
  typeIn(sheet, "r3", "a", "Ours");
  sheet.crosses(other.files());
  sheet.calculate();
  assert.deepEqual(rowsOf(sheet.files()).t[2], { cells: { a: "Ours" } });
  validate(sheet.files());
});

// A list, a chart of it, and a merged cell below them.
const listed = {
  "sheet.json": JSON.stringify({
    tabs: [
      {
        ...{ id: "t", name: "T", columns: ["a", "b", "c", "d", "e", "f"].map((id) => ({ id })) },
        charts: [{ id: "c", kind: "line", x: "A2:A7", series: [{ values: "B2:B7" }], at: "D2:F6" }],
      },
    ],
  }),
  "rows.json": JSON.stringify({
    t: [
      { cells: { a: "Name", b: "Number" } },
      ...[5, 3, 8, 1, 9, 2, 7, 4].map((b, i) => ({ cells: { a: `n${i}`, b } })),
      { cells: { c: "Merged" }, merged: { c: { columns: 2, rows: 2 } } },
      ...["Its other row", "Later", "Later still", "Last"].map((a) => ({ cells: { a } })),
    ],
  }),
};
const inT = (kind, more) => ({ kind, tab: "t", ...more });

test("what comes of a formula goes with it when it's undone, whenever it's calculated", async () => {
  const type = (row, column, cell) =>
    inT("writeCells", { cells: [[row, column, String(cell).startsWith("=") ? { formula: cell, value: null } : cell]] });
  const [list, blank] = ["=SEQUENCE(3)", { rows: [{ id: "x", cells: {} }] }];
  // What calculates formulas starts with the first one.
  const total = { a: "Later", b: { formula: "=SUM(B2:B9)", value: 39 } };
  const files = {
    ...listed,
    "rows.json": JSON.stringify({ t: rowsOf(listed).t.map((r) => (r.cells.a === "Later" ? { cells: total } : r)) }),
  };
  for (const [what, ...edits] of [
    ["Rows for it", type("r14", "a", list), type("r2", "b", 50)],
    ["Rows for one that's somewhere else then", type("r14", "a", list), inT("insertRows", { after: "r3", ...blank })],
    ["Rows for one that has none while it's typed over", type("r14", "a", list), type("r14", "a", "Words")],
    ["Rows, and it's moved up", type("r14", "a", list), inT("moveRows", { rows: ["r14"], after: "r12" })],
    ["A chart out of its way", type("r3", "c", "=SEQUENCE(2,3)"), inT("insertRows", { after: "r3", ...blank })],
    ["A chart that's out of its way, and it goes", type("r3", "c", "=SEQUENCE(2,3)"), type("r3", "c", null)],
    ["Cells that are typed over", type("r2", "c", list), type("r3", "c", "Words"), type("r4", "c", 5)],
    ["Cells that another one fills", type("r2", "c", list), type("r3", "c", "=SEQUENCE(4)"), type("r3", "c", null)],
    ["Cells that it's moved over", type("r2", "c", list), inT("moveRows", { rows: ["r2"], after: "r3" })],
  ]) {
    const [first, past] = [await calculated(files), [files]];
    for (const edit of edits) {
      first.edit(edit);
      first.calculate();
      past.push(first.files());
    }
    validateBut(/no numbers/, ...past);
    for (const each of [true, false])
      for (const back of [true, false]) {
        const sheet = await calculated(files);
        for (const edit of edits) {
          sheet.edit(edit);
          if (each) sheet.calculate();
        }
        if (back) sheet.calculate();
        for (const how of ["undo", "redo", "undo"])
          for (let i = 1; i <= edits.length; i++) {
            sheet[how]();
            if (!back && i < edits.length) continue;
            sheet.calculate();
            const [now, then] = [sheet.files(), past[how === "undo" ? edits.length - i : i]];
            const about = `${what}: ${how} ${i}, ${each ? "calculated after each" : "calculated late"}, ${back}`;
            // Where a chart makes room goes by what's there when it's calculated.
            if (each || (how === "undo" && i === edits.length)) assert.deepEqual(shapeOf(now), shapeOf(then), about);
            // One that was typed over before it was calculated has had no rows made for it.
            const [is, was] = [now, then].map((files) => rowsOf(files).t);
            const less = how === "redo" && !each ? was.slice(is.length) : [];
            assert.deepEqual([...is, ...less.filter(({ cells }) => !Object.keys(cells).length)], was, about);
          }
      }
  }
});

test("what's undone leaves what somebody else has put there since, and finds a formula that names their rows by now", async () => {
  const [f, by] = [(formula, value) => ({ formula, value }), (value) => ({ spill: "B1", value })];
  const type = (row, column, cell) => inT("writeCells", { cells: [[row, column, cell]] });
  for (const [what, rows, mine, theirs, then] of [
    [
      "A word where it filled a cell",
      [[1], [2], [3]],
      type("r1", "b", f("=SEQUENCE(3)", null)),
      (list) => (list[1].cells.b = "Theirs"),
      [[1], [2, "Theirs"], [3]],
    ],
    [
      "A formula where it filled one",
      [[1], [2], [3]],
      type("r1", "b", f("=SEQUENCE(3)", null)),
      (list) => (list[1].cells.b = f("=A2*10", 20)),
      [[1], [2, f("=A2*10", 20)], [3]],
    ],
    [
      "A formula where one only followed its cells, and another fills less",
      [
        [1, f("=SEQUENCE(SUM(A1:A3))", 1), f("=MAX(A1:A3)", 2)],
        [1, by(2)],
        [2, by(3)],
        [9, by(4)],
      ],
      inT("deleteRows", { rows: ["r3"] }),
      (list) => (list[0].cells.c = f("=MIN(A1:A2)", 1)),
      [
        [1, f("=SEQUENCE(SUM(A1:A3))", 1), f("=MIN(A1:A2)", 1)],
        [1, by(2)],
        [2, by(3)],
        [9, by(4)],
      ],
    ],
    [
      "Rows below, which a formula names once it's sorted",
      [[3, f("=SUM(A1:A2)", 5)], [2], [1]],
      inT("orderRows", { rows: ["r3", "r2", "r1"] }),
      (list) => list.push({ cells: { a: 40 } }),
      [[3, f("=SUM(A1:A2)", 5)], [2], [1], [40]],
    ],
  ])
    for (const app of [false, true]) {
      const files = tabOf(rows);
      const byPath = rowsOf(files).t.map((row, i) => [`t/r${i + 1}`, { at: `a${i}`, ...row }]);
      let has = { "sheet/shape": shapeOf(files), ...Object.fromEntries(byPath) };
      const sheet = await calculated(files, { calculator: calculator(), ...(app ? { app: has } : {}) });
      // What the package has, or the app.
      const listNow = () => {
        if (!app) return rowsOf(sheet.files()).t;
        for (const change of sheet.sent.splice(0)) has = mergedIn(has, change.rows);
        const list = Object.entries(has).filter(([path]) => path.startsWith("t/"));
        return list.map(([, row]) => row).sort((a, b) => (a.at < b.at ? -1 : 1));
      };
      sheet.edit(mine);
      await sheet.ready();
      sheet.calculate();
      const list = structuredClone(listNow());
      theirs(list);
      if (app) {
        const pathOf = ({ at }) => (at ? Object.keys(has).find((path) => has[path].at === at) : "t/new");
        has = { ...has, ...Object.fromEntries(list.map((row) => [pathOf(row), { at: "z", ...row }])) };
        sheet.given(files, has);
      } else sheet.given({ ...sheet.files(), "rows.json": JSON.stringify({ t: list }) });
      sheet.calculate();
      sheet.undo();
      sheet.calculate();
      const wants = then.map((r) => Object.fromEntries(r.map((cell, i) => ["abc"[i], cell])));
      assert.deepEqual(listNow().map((r) => r.cells), wants, `${what}, ${app ? "by rows" : "in files"}`); // prettier-ignore
    }
});

test("a chart that made room and a formula that named blank cells are as they were, however fast all is undone", async () => {
  const at = (tab, kind, more) => ({ kind, tab, ...more });
  const blank = (tab, after, ...ids) => at(tab, "insertRows", { after, rows: ids.map((id) => ({ id, cells: {} })) });
  const type = (tab, row, column, formula) =>
    at(tab, "writeCells", { cells: [[row, column, { formula, value: null }]] });
  for (const edits of [
    // It lies on rows that were made for a formula, once that needs less of them.
    [
      blank("hours", "r9", "x"),
      at("hours", "moveRows", { rows: ["r4"], after: "r9" }),
      type("hours", "r4", "h8", "=SEQUENCE(3)"),
      blank("hours", "x", "y"),
      at("hours", "moveRows", { rows: ["r4"], after: "y" }),
    ],
    // It goes on to rows that somebody put in, and that go before the formula does.
    [
      at("budget", "moveRows", { rows: ["r1"], after: "r7" }),
      type("budget", "r2", "books", "=SEQUENCE(2,3)"),
      at("hours", "deleteRows", { rows: ["r7"] }),
      blank("budget", "r9", "x", "y"),
      blank("budget", "r2", "z"),
    ],
    // Rows that the formula filled go, so it needs others, which were none of its own before that.
    [type("hours", "r6", "h8", "=SEQUENCE(4)"), at("hours", "deleteRows", { rows: ["r7", "r8", "r9"] })],
    // What was in its way goes, so only then it needs some. The chart goes with its numbers, and is back with them.
    [type("hours", "r5", "h8", "=SEQUENCE(9)"), at("hours", "deleteRows", { rows: ["r6", "r7", "r8", "r9"] })],
    // It makes room twice while rows above are gone, and the second time that's where it was at first.
    [type("hours", "r9", "h8", "=SEQUENCE(4)"), at("hours", "deleteRows", { rows: ["r1", "r2"] })],
    // It's beside columns that go, one that was put in and then one that was made for the formula.
    [
      blank("budget", "r9", "x"),
      type("budget", "x", "books", "=SEQUENCE(2,3)"),
      at("budget", "insertColumns", { after: "books", columns: [{ id: "y" }] }),
    ],
    // Sorted, the averages name what's below the last row. There are rows by the time that's undone.
    [
      type("hours", "r3", "h12", "=SEQUENCE(4)"),
      {
        kind: "moveCells",
        from: { tab: "hours", rows: ["r3", "r7"], columns: ["h12", "h14"] },
        to: { tab: "hours", rows: ["r8", "r9"], columns: ["h14", "h16"] },
      },
      at("hours", "moveRows", { rows: ["r9"], after: "r2" }),
      at("hours", "orderRows", { rows: ["r8", "r3", "r7", "r9"] }),
      at("hours", "orderRows", { rows: ["r9", "r3", "r8", "r7"] }),
    ],
  ])
    for (const answers of [0, 1]) {
      const sheet = await calculated(charts);
      for (const edit of edits) sheet.edit(edit);
      sheet.calculate();
      sheet.undo();
      for (let i = 0; i < answers; i++) sheet.answer();
      // The page's own say comes after all of it.
      while (sheet.live.undoes) sheet.live.undo();
      sheet.calculate();
      assert.deepEqual([shapeOf(sheet.files()), rowsOf(sheet.files())], [shapeOf(charts), rowsOf(charts)]);
    }
});

test("rows that are made for a formula go with the edit that made it need them, however late they come", async () => {
  const type = (row, column, cell) => inT("writeCells", { cells: [[row, column, cell]] });
  const fills = (row, n) => type(row, "b", { formula: `=SEQUENCE(${n})`, value: null });
  // What calculates formulas is there from the start.
  const title = ["Title", "List", { formula: "=1+1", value: 2 }];
  const files = (word) => tabOf([title, [1], [2], [3, ...word], [4]]);
  const ids = (sheet) => rowsIn(sheet.book(), "t").map(({ id }) => id);
  const list = (sheet) => all(sheet).map(([, b]) => b);
  const five = ["r1", "r2", "r3", "r4", "r5"];
  // The rows that it filled go, or what was in its way, before anybody knows what it comes to.
  for (const [n, ...word] of [[4], [6, "In its way"]]) {
    const sheet = await calculated(files(word), { calculator: calculator() });
    sheet.edit(fills("r2", n));
    sheet.edit(inT("deleteRows", { rows: ["r4", "r5"] }));
    sheet.calculate();
    assert.deepEqual(
      [ids(sheet).slice(0, 3), list(sheet)],
      [five.slice(0, 3), ["List", 1, 2, 3, 4, 5, 6].slice(0, n + 1)],
    );
    sheet.undo();
    assert.deepEqual(ids(sheet), five);
    sheet.undo();
    sheet.calculate();
    assert.deepEqual(sheet.files(), files(word));
  }
  // It has filled those that there are when somebody types somewhere else, which isn't what the others are for.
  const sheet = await calculated(files([]), { calculator: calculator() });
  sheet.edit(fills("r4", 4));
  sheet.edit(type("r1", "a", "Another title"));
  sheet.answer();
  assert.deepEqual([ids(sheet), list(sheet)], [five, ["List", null, null, 1, 2]]);
  sheet.calculate();
  sheet.undo();
  assert.deepEqual([ids(sheet).length, list(sheet).slice(3)], [7, [1, 2, 3, 4]]);
  sheet.undo();
  sheet.calculate();
  assert.deepEqual(sheet.files(), files([]));
});

test("a formula's value comes back with its row, and goes by what's there then", async () => {
  const sheet = await calculated(held);
  typeIn(sheet, "r1", "a", "Words");
  sheet.edit({ kind: "deleteRows", tab: "t", rows: ["r1"] });
  sheet.undo();
  // What the words came to is said only now.
  sheet.answer();
  sheet.undo();
  sheet.calculate();
  assert.deepEqual([all(sheet)[0][0], all(sheet)[0][2]], [1, 2]);
});

test("a row that was made for a formula is like any other one once somebody types in it", async () => {
  const sheet = await calculated(held);
  typeIn(sheet, "r2", "a", { formula: "=SEQUENCE(3)", value: null });
  sheet.calculate();
  typeIn(sheet, "r2", "a", "Words");
  sheet.calculate();
  const { id } = rowsIn(sheet.book(), "t")[2];
  typeIn(sheet, id, "b", "Mine");
  sheet.edit({ kind: "deleteRows", tab: "t", rows: [id] });
  const rows = () => {
    sheet.calculate();
    return rowsOf(sheet.files()).t.slice(2);
  };
  assert.deepEqual(rows(), [{ cells: {} }]);
  sheet.undo();
  assert.deepEqual(rows(), [{ cells: { b: "Mine" } }, { cells: {} }]);
  sheet.redo();
  assert.deepEqual(rows(), [{ cells: {} }]);
});

test("a formula fills no cell that's under a merged one, and does once that's taken apart", async () => {
  const sheet = await calculated(listed);
  typeIn(sheet, "r9", "d", { formula: "=SEQUENCE(3)", value: null });
  await sheet.ready();
  sheet.calculate();
  const filled = () => [10, 11].map((n) => rowsOf(sheet.files()).t[n - 1].cells.d?.value);
  assert.deepEqual(filled(), [undefined, undefined]);
  validate(sheet.files());
  typeIn(sheet, "r11", "c", "Typed");
  sheet.calculate();
  assert.deepEqual([filled(), said(sheet.files()).merged], [[2, 3], []]);
  sheet.undo();
  sheet.calculate();
  assert.deepEqual([filled(), said(sheet.files()).merged.length], [[undefined, undefined], 1]);
  validate(sheet.files());
});

test("whatever formulas fill, what's undone is as it was, and what's done again as it was then", async () => {
  // In the order that a cell's fields are written in or another one, and with a tab that has no rows named or not.
  const parsed = (files) => [
    shapeOf(files),
    Object.fromEntries(Object.entries(rowsOf(files)).filter(([, list]) => list.length)),
  ];
  const isSame = (a, b) => isDeepStrictEqual(parsed(a), parsed(b));
  for (const files of [charts, example("sheet", "sheet.json", "rows.json")])
    for (let seed = 1; seed <= 12; seed++) {
      const sheet = await calculated(files);
      const past = [{ files: sheet.files() }];
      past.push(...hands(files, seed, 25, { sheet, fills: true, then: sheet.calculate }).states);
      // One that changes nothing isn't a step.
      let at = past.length - 1;
      for (const [how, more, there] of [
        ["undo", "undoes", (now) => past.slice(0, at).findLastIndex(({ files }) => isSame(files, now))],
        ["redo", "redoes", (now) => past.findIndex(({ files }, i) => i > at && isSame(files, now))],
      ])
        while (sheet.live[more]) {
          sheet[how]();
          sheet.calculate();
          const was = at;
          at = there(sheet.files());
          assert.ok(at >= 0, `Seed ${seed}, ${how} at ${was}: ${past[was].did?.kind}`);
        }
      assert.ok(isSame(sheet.files(), past.at(-1).files), `Seed ${seed}, done again`);
    }
});

test("however late a formula is calculated, a sheet is as it was once all is undone", async () => {
  for (const files of [charts, example("sheet", "sheet.json", "rows.json")])
    for (let seed = 1; seed <= 40; seed++) {
      const sheet = await calculated(files);
      const often = [0.15, 0.5, 0.9][seed % 3];
      let chance;
      const then = (one) => void ((chance = one)() < often && sheet.answer());
      hands(files, seed, 25, { sheet, fills: true, then });
      while (sheet.live.undoes) {
        sheet.undo();
        then(chance);
      }
      sheet.calculate();
      assert.deepEqual(shapeOf(sheet.files()), shapeOf(files), `Seed ${seed}`);
      assert.deepEqual(rowsOf(sheet.files()), rowsOf(files), `Seed ${seed}`);
    }
});

test("what a formula fills goes under no chart, whatever somebody else changes meanwhile", async () => {
  const [sheet, other] = [await calculated(listed), open(listed)];
  // With the first formula, what calculates them starts.
  typeIn(sheet, "r14", "b", { formula: "=1+1", value: null });
  await sheet.ready();
  sheet.calculate();
  typeIn(sheet, "r3", "c", { formula: "=SEQUENCE(2,3)", value: null });
  typeIn(other, "r9", "b", 40);
  sheet.crosses(other.files());
  sheet.calculate();
  const files = sheet.files();
  assert.deepEqual(rowsOf(files).t[2].cells.d, { spill: "C3", value: 2 });
  assert.equal(rowsOf(files).t[8].cells.b, 40);
  assert.deepEqual(said(files).charts, [["A2:A7", "B2:B7", "D5:F9"]]);
  validate(files);
});

test("a chart's labels stay beside its numbers when they're put back while somebody else sorts those", () => {
  const other = open(listed);
  other.edit(inT("orderRows", { rows: ["r2", "r6", "r8", "r9", "r3", "r4", "r5", "r7"] }));
  assert.deepEqual(said(other.files()).charts, said(listed).charts);
  for (const heard of [false, true]) {
    const sheet = open(listed);
    sheet.crosses(other.files());
    const gone = inT("deleteColumns", { columns: ["a"] });
    if (heard) sheet.edit(gone);
    else sheet.live.make([gone]);
    sheet.undo();
    assert.deepEqual(sheet.files(), other.files(), heard ? "Heard" : "Not heard");
  }
  validate(other.files());
});

test("a merged cell that's moved while somebody else adds rows there covers its own, and hides nothing", () => {
  for (const typed of [false, true]) {
    const [sheet, other] = [open(listed), open(listed)];
    const rows = [{ id: "x1", cells: typed ? { d: "Typed" } : {} }, { id: "x2" }];
    sheet.edit(inT("insertRows", { after: "r14", rows }));
    other.edit(inT("moveRows", { rows: ["r10", "r11"], after: "r14" }));
    sheet.given(other.files());
    const files = sheet.files();
    // One of the rows that came there at once is between its own two.
    assert.deepEqual(
      rowsIn(sheet.book(), "t")
        .slice(8)
        .map(({ id }) => id),
      ["r9", "r12", "r13", "r14", "r10", "x1", "r11", "x2"],
    );
    assert.deepEqual(said(files).merged, typed ? [] : [[13, "c", { columns: 2, rows: 3 }]]);
    validate(files);
  }
});

// A tab of three columns, with a header.
const tabOf = (rows, more) => ({
  "sheet.json": JSON.stringify({ tabs: [{ id: "t", name: "T", columns: [..."abc"].map((id) => ({ id })), ...more }] }),
  "rows.json": JSON.stringify({
    t: rows.map((row, i) => ({
      ...(i ? {} : { head: true }),
      cells: Object.fromEntries(row.map((cell, x) => ["abc"[x], cell])),
    })),
  }),
});
const wordsIn = (sheet) => all(sheet).map(([a]) => a);
const costs = [["What", "Cost", "Note"], ["Rent", 5, "a"], ["Food", 3, "b"], [], ["Travel", 8, "c"], ["Gifts", 1, "d"]];

test("a row is the same one still wherever somebody else put it, and whatever they changed in it", () => {
  // A blank one that somebody types in goes last in a sort.
  const files = tabOf(costs);
  const [sheet, other] = [open(files), open(files)];
  other.edit(inT("orderRows", { rows: ["r6", "r3", "r2", "r5", "r4"] }));
  typeIn(sheet, "r4", "a", "Typed");
  sheet.given(other.files());
  assert.deepEqual(wordsIn(sheet), ["What", "Gifts", "Food", "Rent", "Travel", "Typed"]);
  // One that says nothing but its name still.
  const [mine, theirs] = [open(files), open(files)];
  typeIn(mine, "r2", "c", mine.formula("=B5", "t"));
  const cells = [
    ["r5", "b", 9],
    ["r5", "c", "Other"],
  ];
  theirs.edit(inT("moveRows", { rows: ["r5"], after: "r1" }), inT("writeCells", { cells }));
  mine.given(theirs.files());
  assert.deepEqual(wordsIn(mine), ["What", "Travel", "Rent", "Food", null, "Gifts"]);
  assert.equal(rowsOf(mine.files()).t[2].cells.c.formula, "=B2");
  // One that has nothing but what a formula fills, which goes with that.
  const { t: rows } = rowsOf(tabOf([...costs.slice(0, 3), ["Two", { formula: "=SEQUENCE(2)", value: 1 }]]));
  rows.push({ cells: { b: { spill: "B4", value: 2 } } });
  const full = { ...files, "rows.json": JSON.stringify({ t: rows }) };
  const [fifth, less] = [open(full), open(full)];
  typeIn(fifth, "r5", "a", "Typed");
  less.edit(inT("deleteRows", { rows: ["r4"] }));
  fifth.given(less.files());
  assert.deepEqual(wordsIn(fifth), ["What", "Rent", "Food", "Typed"]);
  // That's another one where there are two with it.
  const [twice, again] = [
    tabOf([...costs, ["Travel", 2, "e"]]),
    tabOf([costs[0], ["Travel", 9, "Other"], ...costs.slice(1, 4)]),
  ];
  const third = open(twice);
  typeIn(third, "r2", "c", third.formula("=B5", "t"));
  third.given(again);
  assert.equal(rowsOf(third.files()).t[2].cells.c.formula, "=#REF!");
});

// An app that keeps the rows by path, and says what it has once it's told to.
async function hosted(files, goes = () => {}) {
  const answers = [];
  const rows = Object.fromEntries(rowsOf(files).t.map((row, i) => [`t/r${i + 1}`, { at: `a${i}`, ...row }]));
  const [shape, saves] = [{ "sheet/shape": shapeOf(files) }, () => new Promise((done) => answers.push(done))];
  const sheet = open(files, { app: { ...shape, ...rows }, saves });
  const answer = async (now) => {
    answers.pop()({ files, rows: now });
    await sheet.ready();
  };
  typeIn(sheet, "r1", "c", "First");
  goes();
  const kept = mergedIn({ ...shape, ...rows }, sheet.sent.at(-1).rows);
  await answer(kept);
  return { sheet, kept, answer };
}

test("a formula that's typed over isn't what somebody else's change made of the one before", async (t) => {
  const files = tabOf([...costs.map(([a, b]) => (a ? [a, b] : [])), ["All", { formula: "=SUM(B2:B6)", value: 17 }]]);
  // A change with a formula waits a moment for what that comes to.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const goes = () => t.mock.timers.tick(300);
  for (const app of [false, true]) {
    const { sheet, kept } = app ? await hosted(files, goes) : { sheet: open(files) };
    // One goes to the app, where somebody takes out the row that it names.
    sheet.edit(
      inT("insertRows", { after: "r3", rows: [{ id: "x", cells: { a: "New", b: 2 } }] }),
      inT("writeCells", { cells: [["r3", "c", sheet.formula("=B2", "t")]] }),
    );
    goes();
    const has = app && mergedIn(kept, sheet.sent.at(-1).rows);
    const other = app ? open(files, { app: has }) : open(sheet.files());
    other.edit(inT("deleteRows", { rows: ["r2"] }));
    goes();
    // Meanwhile it's another one here, which they know nothing of.
    typeIn(sheet, "r3", "c", sheet.formula("=B6", "t"));
    if (app) sheet.given(files, mergedIn(has, other.sent.at(-1).rows));
    else sheet.given(other.files());
    assert.deepEqual(wordsIn(sheet), ["What", "Food", "New", null, "Travel", "Gifts", "All"]);
    const cellsIn = (row) => rowsIn(sheet.book(), "t")[row].cells;
    assert.equal(cellsIn(1).c.formula, sheet.formula("=B5", "t").formula);
    assert.equal(cellsIn(6).b.formula, sheet.formula("=SUM(B2:B6)", "t").formula);
  }
});

test("what somebody else put in and took out again stays out, though the answer to a change got lost", async () => {
  const files = tabOf(costs);
  const { sheet, kept, answer } = await hosted(files);
  typeIn(sheet, "r2", "b", 10);
  const has = mergedIn(kept, sheet.sent.at(-1).rows);
  // They change what's typed here too, so nothing says that it's in there. Then they take back all of theirs.
  const theirs = { "t/r2": { set: { cells: { b: 11 } } }, "t/x": { put: { at: "a1V", cells: { a: "Theirs" } } } };
  sheet.given(files, mergedIn(has, theirs));
  assert.deepEqual(all(sheet).slice(1, 3), [
    ["Rent", 11, "a"],
    ["Theirs", null, null],
  ]);
  sheet.given(files, has);
  assert.deepEqual(all(sheet).slice(1, 3), [
    ["Rent", 10, "a"],
    ["Food", 3, "b"],
  ]);
  // Nor is it in the next change.
  typeIn(sheet, "r3", "b", 12);
  await answer(has);
  assert.deepEqual(sheet.sent.at(-1).rows, { "t/r3": { set: { cells: { b: 12 } } } });
});

test("what a formula comes to is one thing: a day or an error, and not both of them", async (t) => {
  // A change with a formula waits a moment for what that comes to.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const [day, words] = [{ date: "2027-03-04" }, { number: 7, shown: "7 kg" }];
  const files = tabOf([[{ date: "2027-03-03" }, { formula: "=A1+1", value: day }]]);
  const cellIn = (rows) => rows["t/r1"].cells.b;
  for (const saves of [false, true]) {
    // One that keeps the rows itself puts each change in those, as the spec merges.
    let kept = { "sheet/shape": shapeOf(files), "t/r1": { at: "a0", ...rowsOf(files).t[0] } };
    const app = saves && kept;
    const sheet = open(files, {
      ...(app ? { app, saves: ({ rows }) => void (kept = mergedIn(kept, rows)) } : {}),
      calculator: calculator(),
    });
    await sheet.ready();
    const has = () => (app ? cellIn(kept) : rowsOf(sheet.files()).t[0].cells.b);
    for (const [cell, value] of [
      ["Words", no],
      [{ date: "2027-03-03" }, day],
      ["Words", no],
    ]) {
      typeIn(sheet, "r1", "a", cell);
      sheet.calculate();
      t.mock.timers.tick(300);
      assert.deepEqual(has(), { formula: "=A1+1", value });
    }
  }
  // Somebody else's program comes to something else at the same time: ours is on its way there still.
  for (const app of [undefined, { "sheet/shape": shapeOf(files), "t/r1": { at: "a0", ...rowsOf(files).t[0] } }]) {
    const sheet = open(files, { app, saves: () => new Promise(() => {}), calculator: calculator() });
    await sheet.ready();
    typeIn(sheet, "r1", "a", "Words");
    sheet.calculate();
    t.mock.timers.tick(300);
    const theirs = { "t/r1": { set: { cells: { b: { value: { ...words, date: { __delete__: true } } } } } } };
    if (app) sheet.given(files, mergedIn(app, theirs));
    else sheet.given({ ...files, "rows.json": files["rows.json"].replace(JSON.stringify(day), JSON.stringify(words)) });
    const shows = () => valueOf(cellOf(rowsIn(sheet.book(), "t")[0], "b"));
    assert.ok(
      [no, words].some((one) => isDeepStrictEqual(one, shows())),
      JSON.stringify(shows()),
    );
    sheet.calculate();
    assert.deepEqual(shows(), no);
  }
});

test("a chart's line is called what its header says, though two people's changes put a row between the two", () => {
  const cells = { r1: ["What", "Cost"], r2: ["Rent", 5], r3: ["Food", 3], r4: ["Later", 8], x: ["New", 2] };
  const bookOf = (ids, first) => {
    const charts = [
      {
        id: "c",
        kind: "line",
        x: `A${first}:A${first + 1}`,
        series: [{ values: `B${first}:B${first + 1}` }],
        at: "E2:H8",
      },
    ];
    const rows = ids.map((id, i) => [`t/${id}`, { at: `a${i}`, cells: { a: cells[id][0], b: cells[id][1] } }]);
    const shape = { ...shapeOf(tabOf([])).tabs[0], charts };
    return open(tabOf([]), { app: { "sheet/shape": { tabs: [shape] }, ...Object.fromEntries(rows) } }).book();
  };
  const linesOf = (book) => {
    const [{ x, series }] = Object.values(book.shape.tabs[0].charts);
    return [x, (series[0] ?? Object.values(series)[0]).values];
  };
  // It was below the chart where somebody put it.
  const [mine, theirs] = [bookOf(["r1", "r2", "r3", "r4"], 2), bookOf(["r1", "r2", "r3", "x", "r4"], 2)];
  const both = bookOf(["r1", "x", "r2", "r3", "r4"], 3);
  assert.deepEqual(linesOf(tidied([mine, theirs], both)), ["«a.x:a.r3»", "«b.x:b.r3»"]);
  // One of them has it that way.
  assert.deepEqual(linesOf(tidied([mine, bookOf(["r1", "x", "r2", "r3"], 3)], both)), linesOf(both));
});

test("what two people change in one sheet at once stays, whoever's comes first", async () => {
  // Where something went wrong once, as a save or its answer got lost.
  const lost = [325, 764, 901, 1222, 5222, 5240, 6047, 6315, 6319, 6495, 7655, 8142];
  // And where one page's answer waited while a value of its own went to the app, said by columns that the app didn't have.
  const waited = [131, 213];
  // An app that puts a change into other rows than it was made of may have a formula name the cell that's there by then.
  for (const [app, formulas] of Object.entries({ server: true, saves: true, state: true, rows: false })) {
    const packages = [];
    for (const seed of [...Array.from({ length: 40 }, (_, i) => i + 1), ...(app === "rows" ? waited : lost)]) {
      const { files, problems } = await together(seed, app, { formulas });
      assert.deepEqual(problems, [], `${app}, ${seed}`);
      packages.push(files);
    }
    validate(...packages);
  }
  // And with many changes on their way at once.
  for (const [app, ...seeds] of [
    ["server", 909, 1516, 1736],
    ["saves", 360, 654, 1516],
    ["state", 849, 1546, 1556],
  ])
    for (const seed of seeds) {
      const { files, problems } = await together(seed, app, { steps: 120 });
      assert.deepEqual(problems, [], `${app}, ${seed}`);
      validate(files);
    }
});

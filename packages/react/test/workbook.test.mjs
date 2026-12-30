import assert from "node:assert/strict";
import { test } from "node:test";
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
    ["A3:A7", "B3:B7", "C3:C7", "F1:I8"],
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
  assert.deepEqual(all(sheet)[0], [1, no, 2]);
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
    return [x, series[0].values];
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
  // An app that puts a change into other rows than it was made of may have a formula name the cell that's there by then.
  for (const [app, formulas] of Object.entries({ server: true, saves: true, state: true, rows: false })) {
    const packages = [];
    for (const seed of [...Array.from({ length: 40 }, (_, i) => i + 1), ...(app[0] === "s" ? lost : [])]) {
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

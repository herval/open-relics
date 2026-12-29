import assert from "node:assert/strict";
import { test } from "node:test";
import { applied, changesIn } from "../dist/editor/rows.js";
import { bookOf, patchOf, rowsIn } from "../dist/editor/workbook/book.js";
import { SheetForm } from "../dist/editor/workbook/codec.js";
import { cellOf, columnAt } from "../dist/editor/workbook/cells.js";
import { applyEdits } from "../dist/editor/workbook/edits.js";
import { kept } from "../dist/editor/workbook/refs.js";
import { valued } from "../dist/editor/workbook/values.js";
import { calculator } from "./calculator.mjs";

const hear = calculator();
/** A sheet by its tabs' rows, each cell as it's typed, calculated. `is("B2")` is what a cell comes to. */
function sheet(tabs, more = {}) {
  const names = Object.keys(tabs);
  const list = (rows) => Array.from({ length: Math.max(1, ...rows.map((r) => r.length)) }, (_, x) => ({ id: `c${x}` }));
  const shape = { ...more, tabs: names.map((name, i) => ({ id: `t${i}`, name, columns: list(tabs[name]) })) };
  const cell = (v) => (typeof v === "string" && v.startsWith("=") ? { formula: v, value: null } : v);
  const rows = names.map((name, i) => [
    `t${i}`,
    tabs[name].map((r) => ({
      cells: Object.fromEntries(r.flatMap((v, x) => (v == null ? [] : [[`c${x}`, cell(v)]]))),
    })),
  ]);
  const files = { "sheet.json": JSON.stringify(shape), "rows.json": JSON.stringify(Object.fromEntries(rows)) };
  let now = new SheetForm(files, undefined).read(files, undefined, []).rows;
  let said;
  const take = (m) => {
    said = hear(m);
    now = applied(now, valued(now, said.cells));
  };
  take({ n: 1, rows: [...now] });
  const at = (address, tab = 0) => {
    const [, x, y] = /^([A-Z]+)(\d+)$/.exec(address);
    const book = bookOf(now);
    const { id, columns } = book.shape.tabs[tab];
    return cellOf(rowsIn(book, id)[y - 1], columns[columnAt(x)]?.id);
  };
  const value = (c) => (c && typeof c === "object" && "value" in c ? c.value : (c ?? null));
  return {
    at,
    is: (address, tab) => value(at(address, tab)),
    book: () => bookOf(now),
    said: () => said,
    /** Makes edits, which it hears of. */
    edit(...edits) {
      const was = bookOf(now);
      const patch = patchOf(was, applyEdits(was, edits).book);
      now = applied(now, patch);
      take({ n: 2, patches: [patch] });
    },
    /** Types in cells, by their addresses. */
    type(cells, tab = 0) {
      const book = bookOf(now);
      const { id, columns } = book.shape.tabs[tab];
      const written = Object.entries(cells).map(([address, v]) => {
        const [, x, y] = /^([A-Z]+)(\d+)$/.exec(address);
        const formula = typeof v === "string" && v.startsWith("=");
        return [
          rowsIn(book, id)[y - 1].id,
          columns[columnAt(x)].id,
          formula ? { formula: kept(v, id, book), value: null } : v,
        ];
      });
      this.edit({ kind: "writeCells", tab: id, cells: written });
    },
    tick: () => take({ n: 3, patches: [] }),
  };
}
const near = (got, want, what) =>
  typeof want === "number" && typeof got === "number"
    ? assert.ok(Math.abs(got - want) < 1e-9 * Math.max(1, Math.abs(want)), `${what}: ${got}, not ${want}`)
    : assert.deepEqual(got, want, what);
/** Each formula beside some cells, and what it comes to. */
function each(cells, answers) {
  const width = Math.max(...cells.map((r) => r.length));
  const blank = Array.from({ length: width + 1 }, () => null);
  const s = sheet({ Data: [...cells, ...answers.map(([formula]) => [...blank, formula])] });
  const column = String.fromCharCode(65 + width + 1);
  answers.forEach(([formula, want], i) => near(s.is(`${column}${cells.length + i + 1}`), want, formula));
}

test("everyday formulas come to what they do by hand", () => {
  each(
    [
      ["Boat", "Hired", "Rate", "Out", "Back"],
      ["Canoe", 3, 12.5, { date: "2027-05-01" }, "Yes"],
      ["Dinghy", 5, 40, { date: "2027-05-09" }, "No"],
      ["Raft", null, 8, { date: "2027-06-02" }, "Yes"],
    ],
    [
      ["=SUM(B2:B4)", 8],
      ["=SUM(B:B)", 8],
      ["=SUM(C3:C)", 48],
      ["=B2*C2+B3*C3", 237.5],
      ["=SUMPRODUCT(B2:B4,C2:C4)", 237.5],
      ["=AVERAGE(C2:C4)", 60.5 / 3],
      ['=COUNTIF(E2:E4,"Yes")', 2],
      ['=SUMIF(E2:E4,"Yes",C2:C4)', 20.5],
      ['=VLOOKUP("Dinghy",A2:C4,3,FALSE)', 40],
      ['=IF(B2>2,"Many","Few")', "Many"],
      ['=A2&" and "&A3', "Canoe and Dinghy"],
      ["=D3-D2", 8],
      ["=MAX(D2:D4)", { date: "2027-06-02" }],
      ["=EDATE(D2,1)", { date: "2027-06-01" }],
      ["=D2+7", { date: "2027-05-08" }],
      ['=TEXT(C2,"0.00")', "12.50"],
      ["=1/0", { error: "#DIV/0!" }],
      ['=IFERROR(1/0,"None")', "None"],
      ["=NOWHERE!A1", { error: "#REF!" }],
      ["=10%*50", 5],
    ],
  );
});

test("the functions the engine lacks are there", () => {
  each(
    [
      ["ana@example.com", "a-1, b-2", 4],
      ["nobody", "c-3", 6],
      [null, "a-1, b-2", 2],
    ],
    [
      ["=ISEMAIL(A1)", true],
      ["=ISEMAIL(A2)", false],
      ['=REGEXMATCH(B1,"[a-z]-\\d")', true],
      ['=REGEXEXTRACT(B2,"([a-z])-\\d")', "c"],
      ['=REGEXREPLACE(B2,"\\d","9")', "c-9"],
      ['=REGEXMATCH(B1,"(")', { error: "#VALUE!" }],
      ['=JOIN("/",C1:C3)', "4/6/2"],
      ["=COUNTUNIQUE(B1:B3)", 2],
      ["=ISBETWEEN(C1,4,5)", true],
      ["=ISBETWEEN(C1,4,5,FALSE)", false],
      ["=AVERAGE.WEIGHTED(C1:C3,C1:C3)", 56 / 12],
      ["=EPOCHTODATE(1800000000)", { dateTime: "2027-01-15T08:00:00" }],
    ],
  );
});

test("a pattern that never ends elsewhere ends", () => {
  const start = performance.now();
  each([[`${"a".repeat(5000)}!`]], [['=REGEXMATCH(A1,"^(a+)+$")', false]]);
  assert.ok(performance.now() - start < 3000);
});

test("a formula that fills cells fills them, and takes them back", () => {
  const s = sheet({
    Data: [
      [3, null, null],
      [1, null, null],
      [2, null, null],
      [null, null, null],
    ],
  });
  s.type({ B1: "=SORT(A1:A3)" });
  assert.deepEqual([s.is("B1"), s.is("B2"), s.is("B3"), s.is("B4")], [1, 2, 3, null]);
  const { id, columns } = s.book().shape.tabs[0];
  assert.equal(s.at("B2").spill, `«${columns[1].id}.${rowsIn(s.book(), id)[0].id}»`);
  s.type({ A2: 9 });
  assert.deepEqual([s.is("B1"), s.is("B2"), s.is("B3")], [2, 3, 9]);
  // Something typed where it would fill, and taken out again.
  s.type({ B2: "Here" });
  assert.deepEqual([s.is("B1"), s.is("B2"), s.at("B3")], [{ error: "#SPILL!" }, "Here", undefined]);
  s.type({ B2: null });
  assert.deepEqual([s.is("B1"), s.is("B2"), s.is("B3")], [2, 3, 9]);
  s.type({ B1: 5 });
  assert.deepEqual([s.is("B1"), s.at("B2"), s.at("B3")], [5, undefined, undefined]);
});

test("one that fills more than there is says how much it needs", () => {
  const s = sheet({
    Data: [
      [null, null],
      [null, null],
    ],
  });
  s.type({ B2: "=SEQUENCE(3,2)" });
  assert.deepEqual(s.said().needs, [{ tab: "t0", rows: 4, columns: 3 }]);
  assert.equal(s.is("B2"), 1);
});

test("only what comes to something else is said", () => {
  const s = sheet({
    Costs: [
      [1, "=A1*2"],
      [10, "=A2*2"],
    ],
    Sums: [["=SUM(Costs!B1:B2)", "=1+1"]],
  });
  s.type({ A1: 4 });
  assert.deepEqual(
    s
      .said()
      .cells.map(([tab, , column, cell]) => [tab, column, cell.value])
      .sort(),
    [
      ["t0", "c1", 8],
      ["t1", "c0", 28],
    ],
  );
  assert.equal(s.is("A1", 1), 28);
  s.type({ A1: 4 });
  assert.deepEqual(s.said().cells, []);
});

test("rows and columns that move take their formulas along", () => {
  const s = sheet({
    Data: [
      [1, "=A1+A2"],
      [2, "=B1*10"],
      [3, null],
    ],
  });
  assert.deepEqual([s.is("B1"), s.is("B2")], [3, 30]);
  const { id } = s.book().shape.tabs[0];
  const [first, , third] = rowsIn(s.book(), id).map((r) => r.id);
  s.edit({ kind: "moveRows", tab: id, rows: [first], after: third });
  assert.deepEqual([s.is("B1"), s.is("B3")], [30, 3]);
  s.edit({ kind: "deleteRows", tab: id, rows: [first] });
  assert.deepEqual(s.is("B1"), { error: "#REF!" });
});

test("a function that nothing here knows keeps the value it came with", () => {
  const files = {
    "sheet.json": JSON.stringify({ tabs: [{ id: "t", name: "T", columns: [{ id: "a" }, { id: "b" }] }] }),
    "rows.json": JSON.stringify({
      t: [{ cells: { a: { formula: '=IMPORTRANGE("x","A1")', value: 12 }, b: { formula: "=A1*2", value: 0 } } }],
    }),
  };
  const { rows } = new SheetForm(files, undefined).read(files, undefined, []);
  const { cells } = hear({ n: 1, rows: [...rows] });
  assert.deepEqual(cells.map(([, , column, cell]) => [column, cell.value, cell.kept]).sort(), [
    ["a", 12, true],
    ["b", 24, undefined],
  ]);
});

test("a random number stays until its own cell is written", () => {
  const s = sheet({ Data: [["=RAND()", "=A1+1", 1]] });
  const [first, next] = [s.is("A1"), s.is("B1")];
  assert.ok(first >= 0 && first < 1);
  near(next, first + 1, "beside it");
  s.type({ C1: 2 });
  assert.equal(s.is("A1"), first);
});

test("the clock is the sheet's, and what goes by it is said again", () => {
  const s = sheet({ Data: [["=TODAY()", "=NOW()", 5]] }, { timeZone: "Pacific/Kiritimati" });
  assert.equal(s.said().clock, true);
  const there = new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Kiritimati" }).format(new Date());
  assert.deepEqual(s.is("A1"), { date: there });
  assert.ok(s.is("B1").dateTime.startsWith(there));
  s.tick();
  assert.equal(s.said().slow, undefined);
  assert.equal(sheet({ Data: [["=1+1"]] }).said().clock, false);
});

test("cells that go round in a circle, and ones that aren't formulas", () => {
  const s = sheet({ Data: [["=B1", "=A1", "=SUM(", "=)("]] });
  for (const at of ["A1", "B1"]) assert.ok(s.is(at)?.error, `${at}: ${JSON.stringify(s.is(at))}`);
  for (const at of ["C1", "D1"]) assert.deepEqual(s.is(at), { error: "#ERROR!" });
  s.type({ B1: 7, C1: "=SUM(A1:B1)" });
  assert.deepEqual([s.is("A1"), s.is("C1")], [7, 14]);
});

test("two that change at once are both heard of", () => {
  const s = sheet({ Data: [[1, 2, "=A1+B1"]] });
  const [{ id, columns }] = s.book().shape.tabs;
  const [{ id: row }] = rowsIn(s.book(), id);
  const patch = (column, value) => ({ [`${id}/${row}`]: { set: { cells: { [column]: value } } } });
  const { n, cells } = hear({ n: 9, patches: [patch(columns[0].id, 10), patch(columns[1].id, 20)] });
  assert.deepEqual([n, cells], [9, [[id, row, columns[2].id, { formula: s.at("C1").formula, value: 30 }]]]);
  assert.deepEqual(changesIn(new Map(), new Map()), {});
});

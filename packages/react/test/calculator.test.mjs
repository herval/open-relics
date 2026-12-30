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
import { moving } from "./workbook-random.mjs";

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
  return keeping(new SheetForm(files, undefined).read(files, undefined, []).rows);
}
/** What an editor does with a sheet's rows and its calculator. */
function keeping(now, by = hear) {
  let said;
  const take = (m) => {
    said = by(m);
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
    /** What's in so many rows and columns from a cell. */
    area(address, rows, columns = 1) {
      const [, x, y] = /^([A-Z]+)(\d+)$/.exec(address);
      const name = (i, j) => `${String.fromCharCode(65 + columnAt(x) + j)}${Number(y) + i}`;
      return Array.from({ length: rows }, (_, i) => Array.from({ length: columns }, (_, j) => value(at(name(i, j)))));
    },
    book: () => bookOf(now),
    rows: () => now,
    said: () => said,
    /** Hears of changes to its rows that somebody else made, all at once. */
    hear(...patches) {
      for (const patch of patches) now = applied(now, patch);
      take({ n: 2, patches });
    },
    /** The same, of one that was made here. */
    make(patch) {
      now = applied(now, patch);
      take({ n: 2, patches: [patch], here: [true] });
    },
    /** Makes edits, which it hears of. */
    edit(...edits) {
      const was = bookOf(now);
      this.make(patchOf(was, applyEdits(was, edits).book));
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
    /** Cuts cells, and pastes them at another place. */
    move(cells, to) {
      const book = bookOf(now);
      this.edit(...moving(book, book.shape.tabs[0].id, cells, to));
    },
    tick: () => take({ n: 3, patches: [] }),
  };
}
/** A sheet as its file has it: one tab of rows, whose cells may be formulas with values. */
function opened(rows, more = {}, by) {
  const width = Math.max(...rows.map((r) => r.length));
  const columns = Array.from({ length: width }, (_, x) => ({ id: `c${x}` }));
  const cells = (r) => Object.fromEntries(r.flatMap((v, x) => (v === undefined ? [] : [[`c${x}`, v]])));
  const files = {
    "sheet.json": JSON.stringify({ ...more, tabs: [{ id: "t", name: "Data", columns }] }),
    "rows.json": JSON.stringify({ t: rows.map((r) => ({ cells: cells(r) })) }),
  };
  return keeping(new SheetForm(files, undefined).read(files, undefined, []).rows, by);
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
  // The only one there is, and it hears of another row together with what's typed over it.
  const one = sheet({ Data: [["=SEQUENCE(3)"], [null], [null], ["Below"]] });
  assert.deepEqual(one.area("A1", 4), [[1], [2], [3], ["Below"]]);
  const { id: tab, columns: all } = one.book().shape.tabs[0];
  one.edit(
    { kind: "writeCells", tab, cells: [[rowsIn(one.book(), tab)[0].id, all[0].id, "Typed"]] },
    { kind: "insertRows", tab, after: null, rows: [{ id: "x", cells: {} }] },
  );
  assert.deepEqual(one.area("A1", 5), [[null], ["Typed"], [null], [null], ["Below"]]);
});

test("a formula that's moved into what it names comes to an error at once", () => {
  const s = sheet({ Data: [["=SUM(A2:A4)"], [1], [2], [3]] });
  const { id: tab } = s.book().shape.tabs[0];
  const ids = rowsIn(s.book(), tab).map(({ id }) => id);
  s.edit({ kind: "moveRows", tab, rows: [ids[0]], after: ids[2] });
  assert.deepEqual([s.is("A1"), s.is("A2"), Object.keys(Object(s.is("A3")))], [1, 2, ["error"]]);
  s.edit({ kind: "moveRows", tab, rows: [ids[0]], after: null });
  assert.deepEqual(s.area("A1", 4), [[6], [1], [2], [3]]);
  // Its cell alone, which is another one then.
  const cut = sheet({
    Data: [
      ["=SUM(B1:B3)", 1],
      [null, 2],
      [null, 3],
    ],
  });
  cut.edit(...moving(cut.book(), "t0", "A1", "B2"));
  assert.deepEqual([cut.at("A1"), cut.is("B1"), Object.keys(Object(cut.is("B2")))], [undefined, 1, ["error"]]);
});

const needs = (s) => s.said().needs.map(({ formula, rows, columns }) => [formula, { rows, columns }]);
test("one that fills more than there is says how much it needs", () => {
  const s = sheet({
    Data: [
      [null, null],
      [null, null],
    ],
  });
  s.type({ B2: "=SEQUENCE(3,2)" });
  assert.deepEqual(needs(s), [["=SEQUENCE(3,2)", { rows: 4, columns: 3 }]]);
  assert.equal(s.is("B2"), 1);
  // It says so until there's room, or until it's another one.
  s.type({ A1: 5 });
  assert.deepEqual(needs(s), [["=SEQUENCE(3,2)", { rows: 4, columns: 3 }]]);
  s.type({ B1: "=SEQUENCE(1,2)", B2: "=SEQUENCE(2)" });
  assert.deepEqual(needs(s), [
    ["=SEQUENCE(1,2)", { rows: 1, columns: 3 }],
    ["=SEQUENCE(2)", { rows: 3, columns: 2 }],
  ]);
  s.type({ B2: null, B1: "Words" });
  assert.deepEqual(needs(s), []);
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

/** Each formula under some cells, and what it fills: rows of cells. */
function fills(cells, answers) {
  for (const [formula, want] of answers) {
    const blank = Array.from({ length: 8 }, () => Array.from({ length: 6 }, () => null));
    const s = sheet({ Data: [...cells, [formula, null, null, null, null, null], ...blank] });
    const [rows, columns] = [want.length, want[0].length];
    assert.deepEqual(s.area(`A${cells.length + 1}`, rows + 1, columns), [...want, want[0].map(() => null)], formula);
  }
}
const day = (date) => ({ date });

test("a function has an answer for each cell of a range", () => {
  fills(
    [
      ["Ana", 3, day("2027-01-31"), day("2027-03-01"), "a-b"],
      ["Ben", 1, day("2027-02-28"), day("2027-04-01"), "c"],
      ["Cem", 2, day("2026-12-31"), day("2027-01-04"), "d-e"],
    ],
    [
      ["=EDATE(C1:C3,1)", [[day("2027-02-28")], [day("2027-03-28")], [day("2027-01-31")]]],
      ["=ARRAYFORMULA(EDATE(C1:C3,B1:B3))", [[day("2027-04-30")], [day("2027-03-28")], [day("2027-02-28")]]],
      ["=WORKDAY(C1:C3,1)", [[day("2027-02-01")], [day("2027-03-01")], [day("2027-01-01")]]],
      ["=NETWORKDAYS(C1:C3,D1:D3)", [[21], [24], [3]]],
      ["=RANK(B1:B3,B1:B3)", [[1], [3], [2]]],
      ["=LARGE(B1:B3,{1;2})", [[3], [2]]],
      ['=IFS(B1:B3>2,"Many",B1:B3>1,"Some",TRUE,"Few")', [["Many"], ["Few"], ["Some"]]],
      ['=SWITCH(A1:A3,"Ana","A","Ben","B","?")', [["A"], ["B"], ["?"]]],
      ['=CHOOSE(B1:B3,"x","y","z")', [["z"], ["x"], ["y"]]],
      ["=ISEVEN(B1:B3)", [[false], [false], [true]]],
      [
        '=SPLIT(E1:E3,"-")',
        [
          ["a", "b"],
          ["c", null],
          ["d", "e"],
        ],
      ],
      ['=B1:B3&"/"&TEXT(C1:C3,"mm")', [["3/01"], ["1/02"], ["2/12"]]],
      ['=ARRAYFORMULA(IF(B1:B3>1,SUMIF(B1:B3,">"&B1:B3),"-"))', [[0], ["-"], [3]]],
    ],
  );
});

test("a formula is read as Google Sheets has it, and as Excel does", () => {
  const cells = [
    ["Ana", 3, 300],
    ["Ben", 1, 100],
    ["Cem", 3, 200],
  ];
  fills(cells, [
    ["=IFERROR(1/0)", [[null]]],
    ['=IFNA(VLOOKUP("Zoe",A1:C3,3,FALSE))', [[null]]],
    ['=COUNTA(IFERROR(VLOOKUP({"Ana";"Zoe"},A1:C3,3,FALSE)))', [[1]]],
    ["={A1:A3}", [["Ana"], ["Ben"], ["Cem"]]],
    [
      "={A1:A3,C1:C3}",
      [
        ["Ana", 300],
        ["Ben", 100],
        ["Cem", 200],
      ],
    ],
    [
      "={A1:B1;A3:B3;1,2}",
      [
        ["Ana", 3],
        ["Cem", 3],
        [1, 2],
      ],
    ],
    ["=SORT(A1:C3,3,FALSE)", [cells[0], cells[2], cells[1]]],
    ["=SORT(A1:C3,3,-1)", [cells[0], cells[2], cells[1]]],
    ["=SORT(A1:C3,C1:C3,TRUE)", [cells[1], cells[2], cells[0]]],
    ["=SORT(A1:C3,2,FALSE,3,TRUE)", [cells[2], cells[0], cells[1]]],
    ["=ROW(A1:A3)", [[1], [2], [3]]],
    ["=ARRAYFORMULA(COLUMN(B1:C1))", [[2, 3]]],
    ["=CONCATENATE(A1:A3)", [["AnaBenCem"]]],
    ["=OFFSET(A4,-1,1)+1", [[4]]],
    ["=ADD(B1,MULTIPLY(B2,DIVIDE(6,B3)))", [[5]]],
    ["=UMINUS(B1)+POW(2,3)", [[5]]],
    ["=AND(EQ(B1,B3),NOT(GT(B2,B1)),LTE(B2,1))", [[true]]],
    ["=VLOOKUP(300,CHOOSE({1,2},C1:C3,A1:A3),2,FALSE)", [["Ana"]]],
    ['=SUMIF(A1:A3,"<>Ben",C1)', [[500]]],
    ['=_xlfn.XLOOKUP("Ben",A1:A3,B1:B3)', [[1]]],
    ["=LET(tax,LAMBDA(n,n*0.5),tax(C1)+tax(C2))", [[200]]],
  ]);
});

test("a balance goes by the one above it, however the formula says so", () => {
  for (const above of [
    (y) => `=C${y - 1}+B${y}`,
    (y) => `=OFFSET(C${y},-1,0)+B${y}`,
    (y) => `=INDIRECT("C"&(ROW()-1))+B${y}`,
    (y) => `=INDEX(C:C,ROW()-1)+B${y}`,
    (y) => `=SUM(INDEX($C$1:$C$9, ROW() - 1), B${y})`,
    (y) => `=INDEX(A:C,ROW()-1,COLUMN())+B${y}`,
    (y) => `=INDEX(Data!C1:C,ROW()-1)+INDEX(A${y}:C${y},COLUMN()-1)`,
  ]) {
    const s = sheet({
      Data: [["Paid", null, "Left"], ...Array.from({ length: 8 }, (_, i) => [`${i}`, 10, i ? above(i + 2) : "=B2"])],
    });
    assert.deepEqual(s.area("C2", 8).flat(), [10, 20, 30, 40, 50, 60, 70, 80], above(3));
    s.type({ B3: 110 });
    assert.deepEqual(s.area("C2", 8).flat(), [10, 120, 130, 140, 150, 160, 170, 180], above(3));
    const { id } = s.book().shape.tabs[0];
    s.edit({ kind: "deleteRows", tab: id, rows: [rowsIn(s.book(), id)[5].id] });
    assert.deepEqual(s.area("C2", 4).flat(), [10, 120, 130, 140], above(3));
    if (above(3).includes("ROW()")) assert.deepEqual(s.area("C6", 3).flat(), [150, 160, 170], above(3));
  }
});

test("an error among others is one still", () => {
  const no = { error: "#DIV/0!" };
  fills(
    [
      [7, 1],
      [9, 0],
    ],
    [
      ["=ARRAYFORMULA(A1:A2/B1:B2)", [[7], [no]]],
      ["=FLATTEN(A1:A2/B1:B2)", [[7], [no]]],
      ["=SORT(A1:A2/B1:B2)", [[7], [no]]],
      ["=ARRAY_CONSTRAIN(A1:A2/B1:B2,2,1)", [[7], [no]]],
      ['=JOIN(",",A1:A2/B1:B2)', [[no]]],
      ["=ISERROR(FLATTEN(A1:A2/B1:B2))", [[false], [true]]],
    ],
  );
});

test("a blank cell stays blank where a formula fills others with it", () => {
  fills(
    [
      ["Ana", null, 3],
      ["Ben", 5, null],
    ],
    [
      [
        "=A1:C2",
        [
          ["Ana", null, 3],
          ["Ben", 5, null],
        ],
      ],
      [
        "=SORT(A1:C2,1,FALSE)",
        [
          ["Ben", 5, null],
          ["Ana", null, 3],
        ],
      ],
      ['=FILTER(A1:C2,A1:A2="Ana")', [["Ana", null, 3]]],
      [
        "=TRANSPOSE(A1:B2)",
        [
          ["Ana", "Ben"],
          [null, 5],
        ],
      ],
      ["=B1:B2*2", [[0], [10]]],
      ["=COUNT(FILTER(A1:C2,C1:C2=3))", [[1]]],
    ],
  );
});

test("a cell that a formula fills with a blank is blank to those that name it", () => {
  const names = [
    ["=D2", 0],
    ["=D2*C2", 0],
    ["=C2+D2", 7],
    ["=-D2", 0],
    ['=D2&"!"', "!"],
    ['=IF(D2="","None",D2)', "None"],
    ["=IF(D2>1,1,2)", 2],
    ["=ROUND(D2,1)", 0],
    ["=ISBLANK(D2)", true],
    ["=(D2+D3)/2", 4.5],
    ["=COUNT(D1:D3)", 2],
    ["=COUNTA(D1:D3)", 2],
    ["=COUNTBLANK(D1:D3)", 1],
    ["=AVERAGE(D1:D3)", 6],
    ["=SUM(D1:D3*2)", 24],
    ["=SUMPRODUCT(C1:C3*D1:D3)", 105],
    ["=VLOOKUP(7,C1:D3,2,FALSE)+1", 1],
    ["=INDEX(D1:D3,2)*2", 0],
    ["=ROW(D2)+ROWS(D1:D3)", 5],
    ["=SUMIF(D1:D3,9,C1:C3)", 10],
    ["=SUMPRODUCT((D1:D3>5)*C1:C3)", 10],
    ['=COUNTIF(D1:D3,"<>")', 2],
    ["=AVERAGE(D2,4)", 4],
    ['=INDIRECT("D2")+1', 1],
    ["=LET(x,D1:D3,SUM(x*2))", 24],
  ];
  // Beside a table that's sorted, whose second row has a blank.
  const cells = (formula) =>
    [[7, null], [5, 3], [10, 9], ...Array.from({ length: names.length - 3 }, () => [])].map((r, i) => [
      r[0] ?? null,
      r[1] ?? null,
      i ? null : formula,
      null,
      null,
      names[i][0],
    ]);
  const all = (s) => names.map((_, i) => s.is(`F${i + 1}`));
  const wanted = names.map(([, want]) => want);
  const check = (s, what) => names.forEach(([formula], i) => near(all(s)[i], wanted[i], `${formula} ${what}`));
  const fills = "=SORT(A1:B3,1,TRUE)";
  const s = sheet({ Data: cells(fills) });
  assert.deepEqual(s.area("C1", 3, 2), [
    [5, 3],
    [7, null],
    [10, 9],
  ]);
  check(s, "at first");
  // One comes, and goes again.
  s.type({ B1: 4 });
  assert.deepEqual([s.is("F1"), s.is("F2"), s.is("F5"), s.is("F9"), s.is("F15")], [4, 28, "4!", false, 32]);
  s.type({ B1: null });
  check(s, "once it's blank again");
  // They're there before what fills it.
  const after = sheet({ Data: cells(null) });
  after.type({ C1: fills });
  check(after, "before");
  // And typed over, it's what's typed.
  s.type({ C1: null });
  s.type({ C2: 7, D2: 2 });
  assert.deepEqual([s.is("F1"), s.is("F2")], [2, 14]);
  // A blank isn't more than a number.
  const more = sheet({
    Data: [
      ["=UNIQUE(C1:C3)", null, 1, "=FILTER(E1:E2,A1:A2>5)", "one"],
      [null, null, null, null, "two"],
      [null, null, 1, null, null],
    ],
  });
  assert.deepEqual(more.is("D1"), { error: "#CALC!" });
});

test("a cell that another formula filled goes when that one does, whatever comes in its place", () => {
  const s = sheet({ Data: [[1, null, "=A1:A3"], [2], [3], ["Last"]] });
  assert.deepEqual(s.area("C1", 3, 1), [[1], [2], [3]]);
  // As when it's undone with a row that it put in, while somebody else typed in another of those.
  const [first, , , last] = rowsIn(s.book(), "t0").map(({ id }) => `t0/${id}`);
  const sum = { formula: kept("=SUM(A1:A3)", "t0", s.book()), value: 6 };
  s.hear({ [first]: { set: { cells: { c2: sum } } }, [last]: null });
  assert.deepEqual([s.at("C1").value, s.at("C2"), s.at("C3")], [6, undefined, undefined]);
});

test("the cells that a list filled are in no total once it's a shorter one, or somebody took them out", () => {
  const s = sheet({ Data: [["=SORT(B1:B3)", 30, "=SUM(A1:A9)"], [null, 10], [null, 20], ["Last"]] });
  const path = (y) => `t0/${rowsIn(s.book(), "t0")[y].id}`;
  assert.deepEqual([...s.area("A1", 3).flat(), s.is("C1")], [10, 20, 30, 60]);
  // Somebody else took two rows from it, and what it filled before is here still.
  const last = { formula: kept("=SORT(B3:B3)", "t0", s.book()), value: 20 };
  s.hear({ [path(0)]: { set: { cells: { c0: last } } } });
  assert.deepEqual([...s.area("A1", 3).flat(), s.is("C1")], [20, null, null, 20]);
  // One that nothing here comes to has the cells that the sheet has for it.
  const list = '=SORT(VALUE({"b";"a"}))';
  const came = opened([
    [
      { formula: list, value: 1 },
      { formula: "=SUM(A1:A3)", value: 3 },
    ],
    [{ spill: "A1", value: 2 }],
    [],
  ]);
  assert.deepEqual([...came.area("A1", 3).flat(), came.is("B1")], [1, 2, null, 3]);
  const at = (y) => `t/${rowsIn(came.book(), "t")[y].id}`;
  came.hear({ [at(1)]: { set: { cells: { c0: { __delete__: true } } } } });
  assert.deepEqual([...came.area("A1", 3).flat(), came.is("B1")], [1, null, null, 1]);
  const { id, columns } = came.book().shape.tabs[0];
  const spill = kept("=A1", id, came.book()).slice(1);
  came.hear({ [at(2)]: { set: { cells: { [columns[0].id]: { spill, value: 4 } } } } });
  assert.deepEqual([...came.area("A1", 3).flat(), came.is("B1")], [1, null, 4, 5]);
});

test("one that kept its value for want of room fills what it does once there is", () => {
  const came = (cell) => [
    ["b", { formula: "=SORT(A1:A3)", value: "a" }, null],
    ["c", null, null],
    ["a", cell, null],
  ];
  const s = sheet({ Data: came("In the way") });
  assert.equal(s.is("B1"), "a");
  s.type({ C2: "Beside it" });
  assert.deepEqual([s.is("B1"), s.is("B2"), s.is("B3")], ["a", null, "In the way"]);
  s.type({ B3: "Still" });
  assert.equal(s.is("B1"), "a");
  s.type({ B3: null });
  assert.deepEqual(s.area("B1", 3, 1), [["a"], ["b"], ["c"]]);
  // And said to be so where there's a new one in the way.
  s.type({ B2: 1 });
  assert.deepEqual([s.is("B1"), s.is("B2"), s.is("B3")], [{ error: "#SPILL!" }, 1, null]);
  // With rows that are put in, too.
  const t = sheet({ Data: came("In the way") });
  t.edit({ kind: "insertRows", tab: "t0", after: rowsIn(t.book(), "t0")[2].id, rows: [{ id: "new" }] });
  assert.equal(t.is("B1"), "a");
  t.type({ B3: null });
  assert.deepEqual(t.area("B1", 3, 1), [["a"], ["b"], ["c"]]);
});

test("a formula that came with nothing says that it's an error, whatever names it", () => {
  const s = sheet({
    Data: [
      ["x", { formula: "=ARRAYFORMULA(A1:A3*2)", value: null }, { formula: "=IFERROR(B1/0,$B1)", value: 0 }],
      [null, null, null],
      [null, null, null],
    ],
  });
  assert.deepEqual(s.is("B1"), { error: "#VALUE!" });
  assert.deepEqual([s.is("B2"), s.is("B3")], [0, 0]);
});

test("a date is one wherever it goes, and a number isn't", () => {
  const cells = [
    ["Ana", day("2027-05-01"), 45000, { time: "09:30" }],
    ["Ben", day("2023-03-15"), 52000, { time: "17:00" }],
    ["Old", day("1850-05-01"), 38000, null],
  ];
  each(cells, [
    ["=B1", day("2027-05-01")],
    ["=MIN(B1:B2)", day("2023-03-15")],
    ["=MAX(B1:B3)+30", day("2027-05-31")],
    ['=VLOOKUP("Ana",A1:C3,2,FALSE)', day("2027-05-01")],
    ["=INDEX(B1:B3,3)", day("1850-05-01")],
    ["=LET(d,B1,n,7,d+n)", day("2027-05-08")],
    ["=IF(C1>1,EDATE(B1,1),0)", day("2027-06-01")],
    ["=B1+D1", { dateTime: "2027-05-01T09:30:00" }],
    // Ben's date is 45000 as a number, and that's what Ana has.
    ['=VLOOKUP("Ana",A1:C3,3,FALSE)', 45000],
    ["=MAX(C1:C3)", 52000],
    ["=B1-B2", 1508],
    ["=MAX(B1:B2)-MIN(B1:B2)", 1508],
    ["=D1", { time: "09:30:00" }],
    ["=D1+1/24", { time: "10:30:00" }],
    ["=D2+0.5", { time: "05:00:00" }],
    ["=(D2-D1)*24", 7.5],
    ["=D1-D2", -0.3125],
    ["=D1-0.5", 9.5 / 24 - 0.5],
  ]);
  // In a list it's what the others in its column are.
  const list = [
    ["Ana", day("2021-06-01"), 45000],
    ["Ben", day("2023-03-15"), 52000],
    ["Cem", day("2020-01-10"), 38000],
  ];
  fills(list, [
    ["=A1:C3", list],
    ["=SORT(A1:C3,3,FALSE)", [list[1], list[0], list[2]]],
    ['=FILTER(A1:C3,A1:A3<>"Cem")', list.slice(0, 2)],
    ["=ARRAYFORMULA(B1:B3+1)", [[day("2021-06-02")], [day("2023-03-16")], [day("2020-01-11")]]],
  ]);
  // The days since what's a date in another cell, which is a number to the engine.
  const s = sheet({
    Plan: [["=MIN(Tasks!A1:A3)", day("2027-05-01"), "=B1-A1", "=C1+1", "=A1+1", "=E1+1", "=A1"]],
    Tasks: [[day("2027-04-01")], [day("2027-04-09")], [day("2027-06-01")]],
  });
  assert.deepEqual(s.area("A1", 1, 7), [
    [day("2027-04-01"), day("2027-05-01"), 30, 31, day("2027-04-02"), day("2027-04-03"), day("2027-04-01")],
  ]);
});

test("a value that a sheet came with stays where nothing here comes to one, until something that it names changes", () => {
  const no = { error: "#VALUE!" };
  const spilled = (value) => ({ spill: "A3", value });
  const file = () =>
    opened([
      [1, "=B2 is typed here", 5],
      [{ formula: "=NOW.HERE(", value: "Read" }, { formula: '=VALUE("one")+A1', value: 11 }, 6],
      [{ formula: '=SORT(VALUE({"b";"a"}))', value: 1 }, { formula: "=B2+1", value: 12 }, null],
      [spilled(2), { formula: "=SUM(A3:A4)", value: 0 }, { formula: "=1/C3", value: 7 }],
      [null, { formula: "=#REF!+1", value: 3 }, { formula: '=VALUE("one")', value: { error: "#NAME?" } }],
    ]);
  const s = file();
  assert.deepEqual([s.is("A2"), s.is("B2"), s.is("A3"), s.is("A4")], ["Read", 11, 1, 2]);
  // What goes by them goes by what they have.
  assert.deepEqual([s.is("B3"), s.is("B4")], [12, 3]);
  // These come to something, if to an error: what the sheet has is wrong.
  assert.deepEqual(
    [s.is("C4"), s.is("B5"), s.is("C5")],
    [{ error: "#DIV/0!" }, { error: "#REF!" }, { error: "#NAME?" }],
  );
  // Something else changes.
  s.type({ C1: 50 });
  assert.deepEqual([s.is("B2"), s.is("A3"), s.is("B3")], [11, 1, 12]);
  const { id } = s.book().shape.tabs[0];
  s.edit({ kind: "insertRows", tab: id, after: null, rows: [{ id: "new" }] });
  assert.deepEqual([s.is("B3"), s.is("A4"), s.is("A5"), s.is("B5")], [11, 1, 2, 3]);
  s.type({ C2: 51 });
  assert.deepEqual([s.is("B3"), s.is("A4")], [11, 1]);
  // And then what one of them names.
  s.type({ A2: 2 });
  assert.deepEqual([s.is("B3"), s.is("B4"), s.is("A4")], [no, no, 1]);
  // One is typed over where it fills.
  const over = file();
  over.type({ A4: "Mine" });
  assert.deepEqual([over.is("A3"), over.is("A4"), over.is("B2")], [{ error: "#SPILL!" }, "Mine", 11]);
  // One that names a cell by a text may name any.
  const text = opened([[{ formula: '=VALUE("one")', value: no }, { formula: '=INDIRECT("A"&1)', value: 2 }, 3]]);
  assert.equal(text.is("B1"), 2);
  text.type({ A1: 7 });
  assert.equal(text.is("B1"), 7);
});

test("a value goes along with its formula, and stays with one that names what has moved", () => {
  const kg = { number: 5, shown: "5 kg" };
  const file = () =>
    opened([
      [1, { formula: '=VALUE("one")+A1', value: 11 }, { formula: "=B1+1", value: 12 }, null],
      [kg, { formula: "=A2", value: kg }, { formula: "=B2", value: kg }, null],
      [
        { formula: '=SORT(VALUE({"b";"a"}))', value: 1 },
        { formula: '=VALUE("one")+SUM(A3:A4)', value: 13 },
      ],
      [
        { spill: "A3", value: 2 },
        { formula: '=VALUE("one")+SUM(A1:A2)', value: 16 },
      ],
    ]);
  const all = (s) => ["B1", "C1", "B2", "C2", "B3", "B4"].map((address) => s.is(address));
  const as = [11, 12, kg, kg, 13, 16];
  // The formulas that name what's moved say where that is, and what it comes to is what it did.
  for (const [cells, to] of [
    ["A1:A2", "D1"],
    ["A3:A4", "C3"],
    ["A1:A4", "D1"],
    ["A1:A4", "E8"],
  ]) {
    const s = file();
    assert.deepEqual(all(s), as);
    s.move(cells, to);
    assert.deepEqual(all(s), as, `${cells} to ${to}`);
    if (cells === "A3:A4") assert.deepEqual([s.is("C3"), s.is("C4"), s.at("C4").spill.includes("c2")], [1, 2, true]);
    // Once something that they name says something else, it isn't that any more.
    s.type({ [cells === "A3:A4" ? "A1" : to]: 2 });
    assert.deepEqual([s.is("B1"), s.is("C1")], [{ error: "#VALUE!" }, { error: "#VALUE!" }]);
  }
  // They're moved themselves.
  const s = file();
  s.move("B1:C4", "D3");
  assert.deepEqual([s.is("D3"), s.is("E3"), s.is("D4"), s.is("E4"), s.is("D5"), s.is("D6")], as);
  assert.equal(s.is("B1"), null);
  // Only some of what one names is somewhere else, so it names other cells than it did.
  const some = file();
  some.move("A1", "D1");
  assert.deepEqual([some.is("B1"), some.is("B4")], [11, { error: "#VALUE!" }]);

  // A program that writes a formula with its value has worked that out. One that leaves the value that was there hasn't.
  const written = file();
  const { id, columns } = written.book().shape.tabs[0];
  const write = (row, cell) => {
    const was = written.book();
    const cells = [[rowsIn(was, id)[row - 1].id, columns[1].id, cell]];
    written.hear(patchOf(was, applyEdits(was, [{ kind: "writeCells", tab: id, cells }]).book));
    return written.is(`B${row}`);
  };
  assert.equal(write(1, { formula: '=VALUE("two")+1', value: 3 }), 3);
  assert.equal(written.is("C1"), 4);
  assert.deepEqual(write(1, { formula: '=VALUE("three")+1', value: 3 }), { error: "#VALUE!" });
  assert.equal(write(2, { formula: "=1+1", value: 7 }), 2);
});

test("a value that came with a formula is let go once what it names or fills changes, though both are heard at once", () => {
  for (const [rows, typed, column, [before, there], [after, here]] of [
    // The column goes that the others' formulas name, and with that what they come to.
    [
      [
        [1, { formula: "=A1+1", value: 2 }, null],
        [2, { formula: "=A2+1", value: 3 }, null],
      ],
      ...[{ C1: "=SUM(B1:B2)" }, 0, ["C1", 5], ["B1", "#REF!"]],
    ],
    // Or one of three that it fills, and then another cell is in its way.
    [[[null, null, null, "Here"]], { A1: "=SEQUENCE(1,3)" }, 1, ["C1", 3], ["A1", "#SPILL!"]],
  ]) {
    const s = opened(rows);
    const { id, columns } = s.book().shape.tabs[0];
    const past = [s.rows()];
    s.type(typed);
    past.push(s.rows());
    assert.equal(s.is(before), there);
    const goes = { kind: "deleteColumns", tab: id, columns: [columns[column].id] };
    const { cells: its } = patchOf(s.book(), applyEdits(s.book(), [goes]).book)["t/r1"].set;
    s.edit(goes);
    past.push(s.rows());
    const [none, one, both] = past;
    // Both are undone, and done again: each has what it changed itself, and not what the others came to.
    const last = changesIn(one, both);
    const { cells } = last["t/r1"].set;
    for (const id of Object.keys(cells)) if (!(id in its)) delete cells[id];
    s.hear(changesIn(both, one), changesIn(one, none));
    assert.deepEqual(s.rows(), none);
    s.hear(changesIn(none, one), last);
    assert.deepEqual([s.is(after), s.rows()], [{ error: here }, both]);
  }

  // It comes to what it does where one is heard after the other. A value that nothing here comes to stays, unless it's what
  // the formula names that was changed.
  const unlike = [[1, null, { formula: '=VALUE("one")+A1', value: 11 }, null]];
  const three = { formula: "=SEQUENCE(3)", value: 1 };
  const crowded = [
    [1, three],
    [2, "Here"],
    [3, null],
  ];
  const last = [
    [1, "Here"],
    [2, null],
    [3, three],
  ];
  const spill = { error: "#SPILL!" };
  const other = calculator();
  for (const [rows, change, to, is] of [
    [unlike, (s) => s.type({ D1: "Else" }), "C1", 11],
    [unlike, (s) => s.move("A1", "D1"), "C1", 11],
    [unlike, (s) => s.edit({ kind: "insertRows", tab: "t", after: null, rows: [{ id: "new" }] }), "C2", 11],
    [unlike, (s) => s.type({ A1: 2 }), "C1", { error: "#VALUE!" }],
    // Another program had no room for what it fills, and there's none still. Or there was, and there's none now.
    [crowded, (s) => s.type({ A3: 4, B2: "There" }), "B1", 1],
    [crowded, (s) => s.type({ B2: null }), "B3", 3],
    [last, (s) => s.edit({ kind: "moveRows", tab: "t", rows: ["r3"], after: null }), "B1", spill],
    [last, (s) => s.edit({ kind: "moveRows", tab: "t", rows: ["r1"], after: "r3" }), "B2", spill],
  ]) {
    const theirs = opened(rows, {}, other);
    const without = rows.map((r) => r.map((cell) => (cell?.formula ? null : cell)));
    const [mine, given] = [opened(without), theirs.rows()];
    change(theirs);
    mine.hear(changesIn(mine.rows(), given), changesIn(given, theirs.rows()));
    assert.deepEqual([mine.is(to), theirs.is(to)], [is, is], String(change));
  }
});

test("a formula has room or none by what's there now, whatever was heard at once before that", () => {
  const spill = { error: "#SPILL!" };
  const its = (value) => ({ spill: "«c0.r1»", value });
  const cells = (row, cell) => ({ [`t/${row}`]: { set: { cells: { c0: cell } } } });
  // Something is typed in its way, and all's undone before anybody hears of that. What comes back of a cell that it fills is
  // a number alone: it says what's in there, whatever became of it meanwhile.
  const list = opened([[{ formula: "=SEQUENCE(3,1,1,9)", value: 1 }], [], []]);
  const first = list.rows();
  list.type({ A1: "=SEQUENCE(3)" });
  const [second, late] = [list.rows(), calculator()];
  late({ n: 1, rows: [...second] });
  assert.deepEqual(late({ n: 2, patches: [cells("r3", "Here")] }).cells.length, 2);
  const back = changesIn(second, first);
  assert.deepEqual(back["t/r2"], { set: { cells: { c0: { value: 10 } } } });
  const says = late({ n: 3, patches: [cells("r3", its(3)), back] });
  const none = applied(first, { ...cells("r2", { __delete__: true }), ...cells("r3", { __delete__: true }) });
  assert.deepEqual(applied(none, valued(none, says.cells)), first);

  // Another program had no room for it. There's some once what's there is gone, and then something else is in its way.
  const theirs = [[{ formula: "=SEQUENCE(3)", value: 1 }], ["Here"], [null], ["There"]];
  const gone = { ...cells("r2", its(2)), ...cells("r3", its(3)) };
  const other = calculator();
  const { at } = opened(theirs).rows().get("t/r1");
  for (const then of [cells("r3", "Here"), { "t/r4": { set: { at: `${at}V` } } }]) {
    const [one, both] = [opened(theirs, {}, other), opened(theirs)];
    assert.deepEqual([one.is("A1"), both.is("A1")], [1, 1]);
    one.hear(gone);
    assert.deepEqual(one.area("A1", 3), [[1], [2], [3]]);
    one.hear(then);
    both.hear(gone, then);
    assert.deepEqual([one.is("A1"), both.rows()], [spill, one.rows()]);
  }
});

test("a formula that's moved before anybody says what it comes to has that where it is then", () => {
  const s = opened([[5, { formula: "=A1+1", value: 6 }, { formula: '=VALUE("one")+D1', value: 7 }, 1, null, null]]);
  const [sum, theirs] = [s.at("B1"), s.at("C1")];
  s.type({ A1: "Five" });
  assert.deepEqual([s.is("B1"), s.is("C1")], [{ error: "#VALUE!" }, 7]);
  // Whoever moved them had the number still. One that nothing here can work out keeps what it came with.
  const gone = { __delete__: true };
  s.make({ "t/r1": { set: { cells: { c1: gone, c2: gone, c4: sum, c5: theirs } } } });
  assert.deepEqual([s.is("E1"), s.is("F1")], [{ error: "#VALUE!" }, 7]);
});

test("a value that says the same in other words stays as it was", () => {
  const ana = { user: "ana", name: "Ana" };
  const same = [
    [
      { number: 0.25, shown: "25%" },
      { number: 0.25, shown: "25%" },
    ],
    [{ time: "09:30" }, { time: "09:30" }],
    [{ dateTime: "2027-01-08T00:00" }, { dateTime: "2027-01-08T00:00" }],
    [day("1850-05-01"), day("1850-05-01")],
    [ana, ana],
    [[ana], [ana]],
    [{ markdown: "**Bold**" }, { markdown: "**Bold**" }],
    [0.1 + 0.2, 0.3],
  ];
  const s = opened([
    ...same.map(([typed, value], i) => [typed, { formula: `=A${i + 1}`, value }]),
    [1, { formula: "=SEQUENCE(2)", value: { number: 1, shown: "1st" } }],
    [2, { spill: "B9", value: { number: 2, shown: "2nd" } }],
    [3, { formula: '=IF(A9=1,"")', value: "" }],
    [4, { formula: "=A9" }],
  ]);
  // One without a value has none to keep.
  assert.deepEqual(
    s.said().cells.map(([, , column, cell]) => [column, cell.value]),
    [["c1", 1]],
  );
  same.forEach(([, value], i) => assert.deepEqual(s.is(`B${i + 1}`), value));
  // What it names is something else now, if the same number.
  s.type({ A1: 0.25 });
  assert.deepEqual([s.is("B1"), s.is("B5"), s.is("B10")], [0.25, ana, { number: 2, shown: "2nd" }]);
});

test("what goes by a filled cell is never one change behind", () => {
  const s = sheet({
    Data: [
      [1, 2, null],
      ["=TRANSPOSE(A1:B1)", "=A2*2", "=B2+B3"],
      [null, "=A3*2", "=C2*10"],
    ],
  });
  assert.deepEqual([s.is("C2"), s.is("C3")], [6, 60]);
  s.type({ B1: 50 });
  assert.deepEqual([s.is("A3"), s.is("B3"), s.is("C2"), s.is("C3")], [50, 100, 102, 1020]);
  s.type({ A1: 0, B1: 1 });
  assert.deepEqual([s.is("A3"), s.is("B3"), s.is("C2"), s.is("C3")], [1, 2, 2, 20]);
  // What was spent, by kind.
  const costs = sheet({
    Data: [
      ["Food", 10, "=UNIQUE(A1:A4)", "=SUMIF(A$1:A$4,C1,B$1:B$4)"],
      ["Rent", 500, null, "=SUMIF(A$1:A$4,C2,B$1:B$4)"],
      ["Food", 20, null, "=SUMIF(A$1:A$4,C3,B$1:B$4)"],
      ["Fun", 30, null, "=SUM(D1:D3)"],
    ],
  });
  assert.deepEqual(costs.area("C1", 4, 2), [
    ["Food", 30],
    ["Rent", 500],
    ["Fun", 30],
    [null, 560],
  ]);
  costs.type({ A3: "Home" });
  assert.deepEqual([costs.is("C4"), costs.is("D4")], ["Fun", 530]);
  costs.type({ A3: "Fun", B2: 700 });
  assert.deepEqual(costs.area("C1", 4, 2), [
    ["Food", 10],
    ["Rent", 700],
    ["Fun", 50],
    [null, 760],
  ]);
});

test("one that's typed where another filled a cell has the room that this leaves", () => {
  const rows = () => [[1, 2, 3, "=TRANSPOSE(A1:C1)"], [], [], [], []];
  for (const [at, others] of [
    ["D3", [[null]]],
    ["D2", []],
  ]) {
    const s = sheet({ Data: rows() });
    assert.deepEqual(s.area("D1", 4), [[1], [2], [3], [null]]);
    s.type({ [at]: "=SEQUENCE(2,1,8)" });
    assert.deepEqual(s.area("D1", 5), [[{ error: "#SPILL!" }], ...others, [8], [9], [null], [null]].slice(0, 5), at);
    s.type({ [at]: null });
    assert.deepEqual(s.area("D1", 4), [[1], [2], [3], [null]]);
  }
});

test("one that names a cell that the one before it filled finds that blank", () => {
  const s = sheet({ Data: [["=SEQUENCE(3)", 100, "=SUM(A1:A3)"], [], []] });
  assert.deepEqual([s.area("A1", 3), s.is("C1")], [[[1], [2], [3]], 6]);
  s.type({ A1: "=A3+B1" });
  assert.deepEqual([s.area("A1", 3), s.is("C1")], [[[100], [null], [null]], 100]);
});

test("a range with no end ends with its tab", () => {
  const s = sheet({
    Data: [
      ["N", "Twice", null, null],
      [1, "=ARRAYFORMULA(A2:A*2)", null, null],
      [2, null, null, "=A2:A"],
      [3, null, '=FILTER(A2:A,A2:A<>"")', null],
    ],
  });
  assert.deepEqual(s.area("B1", 4), [["Twice"], [2], [4], [6]]);
  // One that would be as long as it is, a row further down, however many there were.
  assert.deepEqual([s.is("D3"), s.is("D4")], [{ error: "#REF!" }, null]);
  // One that's only too long for now.
  assert.deepEqual(
    needs(s).map(([, size]) => size),
    [{ rows: 6, columns: 3 }],
  );
  const { id } = s.book().shape.tabs[0];
  s.edit({ kind: "insertRows", tab: id, after: rowsIn(s.book(), id).at(-1).id, rows: [{ id: "x" }, { id: "y" }] });
  assert.deepEqual(s.said().needs, []);
  assert.deepEqual(s.area("C4", 3), [[1], [2], [3]]);
  assert.deepEqual(s.area("B2", 5), [[2], [4], [6], [0], [0]]);
  // It asks no more than a few times where what it names asks for more each time.
  const more = sheet({ Data: [["=SEQUENCE(B1)", "=ROWS(A:A)+1", "=ROW(C1)+COLUMNS(A1:C1)"]] });
  assert.equal(more.is("C1"), 4);
  let times = 0;
  for (; more.said().needs.length && times < 50; times++) {
    const list = rowsIn(more.book(), id);
    more.edit({ kind: "insertRows", tab: id, after: list.at(-1).id, rows: [{ id: `m${times}` }] });
  }
  assert.ok(times < 10, `${times}`);
  assert.deepEqual(more.is("A1"), { error: "#REF!" });
});

test("one that fills cells in the way of another that it goes by is #SPILL!, and the rest goes on", () => {
  const rows = (typed) => [["=SEQUENCE(5)", 7, "=B1*2"], [], [typed], [], [], []];
  const s = sheet({ Data: rows(null) });
  assert.deepEqual(s.area("A1", 6), [[1], [2], [3], [4], [5], [null]]);
  s.type({ A3: "=SORT(A1:A2)" });
  assert.equal(s.said().slow, undefined);
  assert.deepEqual(s.is("A1"), { error: "#SPILL!" });
  s.type({ B1: 8 });
  assert.equal(s.is("C1"), 16);
  // Whatever is worked out before that shows.
  s.type({ B1: 9, B2: "=B1+1", B3: "=C1+1" });
  assert.deepEqual([s.is("C1"), s.is("B2"), s.is("B3"), s.is("A1")], [18, 10, 19, { error: "#SPILL!" }]);
  s.type({ A3: null });
  assert.deepEqual(s.area("A1", 6), [[1], [2], [3], [4], [5], [null]]);
  // And so it is where the sheet has both, among others that fill cells.
  const lists = [6, 5, 4, 3, 2, 1].map((n) => `=SEQUENCE(${n},1,B1)`);
  const [first, ...more] = rows("=SORT(A1:A2)");
  const both = sheet({ Data: [[...first, ...lists], ...more] });
  assert.equal(both.said().slow, undefined);
  assert.equal(both.is("C1"), 14);
  assert.deepEqual(both.is("A1"), { error: "#SPILL!" });
  assert.deepEqual(both.area("D1", 6, 6)[5], [12, null, null, null, null, null]);
  both.type({ A3: null });
  assert.deepEqual(both.area("A1", 6), [[1], [2], [3], [4], [5], [null]]);
});

test("tabs go by their names, two of one name too, and one that isn't there is #REF!", () => {
  const s = sheet({ Plan: [["=Sheet1!A1", "=SHEETS()", "=PLAN 2!A1"]], "Plan 2": [[5]] });
  assert.deepEqual([s.is("A1"), s.is("B1")], [{ error: "#REF!" }, 2]);
  const files = {
    "sheet.json": JSON.stringify({ tabs: ["a", "b"].map((id) => ({ id, name: "Same", columns: [{ id: "x" }] })) }),
    "rows.json": JSON.stringify({ a: [{ cells: { x: 1 } }], b: [{ cells: { x: { formula: "=1+1", value: null } } }] }),
  };
  const two = keeping(new SheetForm(files, undefined).read(files, undefined, []).rows);
  assert.deepEqual([two.is("A1"), two.is("A1", 1)], [1, 2]);
});

test("what's typed where a formula has just put something is there instead", () => {
  const s = sheet({ Data: [[null], [null], [null], [null]] });
  const { id, columns } = s.book().shape.tabs[0];
  const rows = rowsIn(s.book(), id).map((r) => r.id);
  const patch = (row, formula) => ({
    [`${id}/${rows[row]}`]: { set: { cells: { [columns[0].id]: { formula, value: null } } } },
  });
  // Both are made before either has an answer.
  hear({ n: 7, patches: [patch(0, "=SEQUENCE(3)")] });
  const { cells } = hear({ n: 8, patches: [patch(1, "=1+1")] });
  assert.deepEqual(cells.map(([, row, , cell]) => [rows.indexOf(row), cell && cell.value]).sort(), [
    [0, { error: "#SPILL!" }],
    [1, 2],
    [2, null],
  ]);
});

test("one that takes too long leaves the others what they have, and what's held stays so", () => {
  let [late, step] = [0, 0];
  const s = opened(
    [
      [1, { formula: '=VALUE("one")', value: 11 }, { formula: "=A1*2", value: 2 }, null],
      [3, { formula: '=VALUE("two")+A2', value: 12 }, null],
    ],
    {},
    calculator({ now: () => performance.now() + (late += step) }),
  );
  assert.deepEqual(s.area("B1", 2), [[11], [12]]);
  step = 10_000;
  s.type({ A1: 5, D2: "=SUM(A1:A2)" });
  assert.deepEqual([s.said().slow, s.is("C1"), s.is("D2")], [true, 2, null]);
  s.type({ A2: 4 });
  assert.deepEqual([s.said().slow, s.is("C1"), s.is("B2")], [true, 2, 12]);
  step = 0;
  s.type({ D1: "Words" });
  assert.deepEqual([s.said().slow, s.is("C1"), s.is("D2"), s.is("B1")], [undefined, 10, 9, 11]);
  // What this one names has changed meanwhile.
  assert.deepEqual(s.is("B2"), { error: "#VALUE!" });
});

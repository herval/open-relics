import assert from "node:assert/strict";
import test from "node:test";
import { both } from "../dist/editor/dashboard/both.js";
import { ORDER, orderIn, panelIn, panelsIn } from "../dist/editor/dashboard/codec.js";
import * as edits from "../dist/editor/dashboard/edits.js";
import * as charts from "../dist/editor/dashboard/charts.js";
import * as values from "../dist/editor/dashboard/values.js";
import { bakery, written } from "./dashboard-files.mjs";
import { board, file, lettered, open, random, sound, together, typedIn, unfit } from "./dashboard-random.mjs";

const places = (rows) => edits.placesIn(rows).map((place) => place.map(({ id }) => id));

test("only what's changed is written again", () => {
  // As somebody wrote it by hand, with fields that no reader knows.
  const text = `{
  "title":"Numbers",   "layout": "grid",
  "x-team": {"b": 1,  "a": 2},
  "datasets": {},
  "panels": [
    { "id":"a", "type":"note",   "data": { "text":"One" }, "x-mine": [1,  2] },
    { "id":"b", "type":"metric", "data": { "value": 1.50, "unit":"$" } }
  ]
}`;
  const on = open(text);
  assert.equal(on.now(), text);
  on.edit(edits.change(on.live.rows, "a", { data: { text: "Two" } }));
  assert.equal(on.now(), text.replace('"One"', '"Two"'));
  on.live.undo();
  on.hear();
  assert.equal(on.now(), text);
  on.edit(edits.move(on.live.rows, "b", { by: "a", side: "before" }));
  const { panels, ...head } = JSON.parse(on.now());
  assert.deepEqual(panels.map(({ id }) => id), ["b", "a"]);
  assert.deepEqual(panels[1]["x-mine"], [1, 2]);
  assert.deepEqual(Object.keys(head), ["title", "layout", "x-team", "datasets"]);
  assert.match(on.now(), /"x-team": \{"b": 1, {2}"a": 2\}/);
  assert.match(on.now(), /"value": 1\.50/);
});

test("two people who change a dashboard at once both keep what they did", () => {
  const on = open(written());
  on.edit(edits.change(on.live.rows, "note", { title: "Mine" }));
  const theirs = bakery();
  theirs.panels.find(({ id }) => id === "waste").title = "Theirs";
  theirs.panels.splice(3, 0, { id: "new", type: "note", data: { text: "New" } });
  on.theirs(written(theirs));
  const now = on.json();
  assert.equal(now.panels[3].id, "new");
  assert.equal(now.panels.find(({ id }) => id === "note").title, "Mine");
  assert.equal(now.panels.find(({ id }) => id === "waste").title, "Theirs");
  // What's undone is one's own.
  on.live.undo();
  on.hear();
  assert.equal(panelIn(on.live.rows, "note").title, "Remember");
  assert.equal(panelIn(on.live.rows, "waste").title, "Theirs");
});

test("a panel that leaves a stack leaves the rest where it was", () => {
  const on = open(written());
  assert.deepEqual(places(on.live.rows)[4], ["todo", "news"]);
  on.edit(edits.move(on.live.rows, "todo", { by: "sales", side: "before" }));
  assert.deepEqual(places(on.live.rows).slice(0, 6), [["todo"], ["sales"], ["waste"], ["hours"], ["week"], ["news"]]);
  // It was as wide as the first of them, and is alone.
  assert.deepEqual([panelIn(on.live.rows, "news").width, panelIn(on.live.rows, "news").stack], ["third", undefined]);
  on.edit(edits.move(on.live.rows, "waste", { by: "sales", side: "under" }));
  assert.deepEqual(places(on.live.rows)[1], ["sales", "waste"]);
  sound(on.live.rows);
});

test("a filter's first value goes with it, unless a query asks for it", () => {
  const on = open(written());
  on.edit(edits.remove(on.live.rows, "product"));
  assert.deepEqual(on.json().params, {});
  const rules = { product: { column: "product" } };
  const asks = bakery();
  asks.datasets.orders.source.rules = rules;
  const other = open(written(asks));
  other.edit(edits.remove(other.live.rows, "product"));
  assert.deepEqual(other.json().params, { product: null });
});

test("a dashboard says what it can't hold", () => {
  const on = open(file(Array.from({ length: 200 }, (_, i) => ({ id: `p${i}`, type: "note", data: { text: "" } }))));
  assert.equal(on.edit(edits.add(on.live.rows, { id: "more", type: "note", data: { text: "" } })), false);
  assert.equal(on.edit(edits.change(on.live.rows, "p0", { type: "list", data: { items: Array(301).fill("a") } })), false);
  assert.equal(on.edit(edits.change(on.live.rows, "p0", { data: { text: "a".repeat(201 * 1024) } })), false);
  assert.deepEqual(on.said, ["A dashboard holds up to 200 panels.", "A list holds up to 300 lines.", "A panel holds up to 200 KB."]);
  assert.equal(orderIn(on.live.rows).length, 200);
  // A row of the order has each once.
  assert.deepEqual(on.live.rows.get(ORDER), { order: panelsIn(on.live.rows).map(({ id }) => id) });
});

test("one cell that's typed in is all that's written again of a table", () => {
  // With numbers that JavaScript can't hold, and rows on a line each.
  const text = `{
  "layout": "grid",
  "datasets": {},
  "panels": [
    { "id": "t", "type": "table", "data": {
      "columns": ["Order", "Kg", "State"],
      "rows": [
        [ 1234567890123456789, 1.50, "open" ],
        [ 7, 0.10, "open" ]
      ]
    } },
    { "id": "c", "type": "chart", "data": { "kind": "bar", "x": ["a", "b"], "series": [{ "name": "n", "values": [1.50, 2.0] }] } }
  ]
}
`;
  const on = board(text);
  on.board.say("t", (data) => values.typeCell(data, 1, 2, "sent"));
  on.board.say("c", (data) => values.withValue(data, 1, 0, 3));
  assert.equal(on.now(), text.replace('0.10, "open"', '0.10, "sent"').replace("1.50, 2.0", "1.50, 3"));
  on.board.undo();
  on.board.undo();
  on.hear();
  assert.equal(on.now(), text);
});

test("a file with more than an editor adds can be typed in, and that undone", () => {
  const rows = Array.from({ length: 502 }, (_, i) => [`row ${i}`, i]);
  const table = board([{ id: "t", type: "table", title: "Stock", data: { columns: ["A", "B"], rows } }]);
  table.board.field("t", "title", () => "Stock in May");
  table.board.say("t", (data) => values.dropRow(data, 7));
  assert.equal(table.panel("t").data.rows.length, 501);
  table.board.undo();
  table.board.undo();
  table.hear();
  assert.deepEqual([table.panel("t").data.rows.length, table.panel("t").title, table.said], [502, "Stock", []]);
  const many = board(Array.from({ length: 202 }, (_, i) => ({ id: `n${i}`, type: "note", data: { text: `${i}` } })));
  many.board.remove("n3");
  many.board.undo();
  many.hear();
  assert.deepEqual([many.json().panels.length, many.said], [202, []]);
});

test("a filter's choice, a chart's label and a column take along what goes by them", () => {
  const sales = { value: 100, target: { value: 90, label: "Goal" }, per: { team: { West: { value: 60, unit: "kg" } } } };
  const { board: on, panel, json } = board(
    [
      { id: "team", type: "filter", data: { values: ["West", "East"] } },
      { id: "sales", type: "metric", data: sales },
      { id: "week", type: "chart", data: { kind: "bar", x: ["Mon", "Tue"], series: [{ name: "n", values: [1, 2] }], markers: [{ x: "Tue", label: "Rain" }] } },
      { id: "stock", type: "table", data: { columns: ["Price", "Cost"], rows: [[1, 2]], sort: "-Price", match: { team: "Price" } } },
    ],
    { team: "West" },
    { params: { team: "West" } },
  );
  for (const typed of ["Weste", "Wester", "Western"]) on.change((rows) => edits.withChoice(rows, "team", 0, typed), "choice");
  assert.deepEqual([json().params, Object.keys(panel("sales").data.per.team)], [{ team: "Western" }, ["Western"]]);
  on.params = { team: "Western" };
  // What's changed for one value goes over the rest field by field, each of them whole.
  on.say("sales", (data) => ({ ...data, target: { ...data.target, value: 10 } }));
  on.say("sales", (data) => values.withFields(data, { unit: "" }));
  const { per, ...rest } = panel("sales").data;
  assert.deepEqual([rest, per.team.Western], [{ value: 100, target: { value: 90, label: "Goal" } }, { value: 60, target: { value: 10, label: "Goal" } }]);
  for (const typed of ["Tues", "Tuesday"]) on.say("week", (data) => values.withLabel(data, 1, typed), "label");
  assert.deepEqual(panel("week").data.markers, [{ x: "Tuesday", label: "Rain" }]);
  // On its way through a name that another has, it's not that one.
  for (const typed of ["P", "Price", "Price per kg"]) on.whole("stock", (data) => values.nameColumn(data, 1, typed) ?? data, "name");
  const { columns, sort, match } = panel("stock").data;
  assert.deepEqual([columns, sort, match], [["Price", "Price per kg"], "-Price", { team: "Price" }]);
});

test("two people in one panel both keep what they did there", () => {
  const rows = [["Rye", 12], ["Oat", 7], ["Nut", 3]];
  const on = board([{ id: "t", type: "table", data: { columns: ["Item", "Left"], rows } }, { id: "n", type: "note", data: { text: "First.\n\nThird." } }]);
  const theirs = (change) => {
    const all = on.json();
    change(...all.panels.map(({ data }) => data));
    on.theirs(JSON.stringify(all, null, 2) + "\n");
  };
  on.board.say("t", (data) => values.typeCell(data, 0, 0, "Rye bread"), "cell");
  theirs((table) => void (table.rows[1][1] = 500));
  assert.deepEqual(on.panel("t").data.rows, [["Rye bread", 12], ["Oat", 500], ["Nut", 3]]);
  // They're both in the app before either is undone, and what's undone is one's own.
  on.board.undo();
  on.hear();
  assert.deepEqual(on.panel("t").data.rows, [["Rye", 12], ["Oat", 500], ["Nut", 3]]);
  theirs((table) => void table.rows.unshift(["Salt", 1]));
  on.board.redo();
  on.hear();
  assert.deepEqual(on.panel("t").data.rows, [["Salt", 1], ["Rye bread", 12], ["Oat", 500], ["Nut", 3]]);
  on.board.say("n", (data) => ({ ...data, text: "First. One more.\n\nThird." }));
  theirs((_, note) => void (note.text = note.text.replace("Third.", "Third, by them.")));
  assert.equal(on.panel("n").data.text, "First. One more.\n\nThird, by them.");
  // At the same time, before either has heard of the other.
  assert.deepEqual(both(["Flour", "Salt", "Yeast"], ["Flour", "Salt, sea", "Yeast"], ["Butter", "Flour", "Salt"]), ["Butter", "Flour", "Salt, sea"]);
});

test("whatever two people do in one panel at once, both have it", () => {
  const wrong = [];
  for (let seed = 0; seed < 1500; seed++) wrong.push(...together(seed));
  assert.deepEqual(wrong.slice(0, 2), []);
});

test("letters that are typed one by one come to what they'd be at once", () => {
  const wrong = [];
  for (let seed = 0; seed < 300; seed++) wrong.push(...lettered(seed));
  assert.deepEqual(wrong.slice(0, 2), []);
});

test("whatever two people do to a dashboard, its file says it", () => {
  for (let seed = 0; seed < 300; seed++)
    try {
      random(seed);
    } catch (error) {
      error.message = `${seed}: ${error.message}`;
      throw error;
    }
});

test("whatever is typed in a panel, it's one that a reader can show", () => {
  const wrong = [];
  for (let seed = 0; seed < 800; seed++) wrong.push(...typedIn(seed));
  assert.deepEqual(wrong.slice(0, 2), []);
});

test("what's typed is a number when it's written as one", () => {
  const said = [["12", 12], ["-3.5", -3.5], ["1,200", 1200], ["$4", 4], ["1,5", 1.5], ["9 %", 9], ["", null], ["Rye", undefined], ["1-2", undefined]];
  // As it's written where a comma is what others have a point for.
  said.push(["0,125", 0.125], ["1.234,56", 1234.56], ["1,234.56", 1234.56], ["1,234,567", 1234567]);
  for (const [typed, number] of said) assert.equal(values.numberIn(typed), number, typed);
  // A cell keeps what isn't only a number as it's typed.
  for (const typed of ["1,200", "$4", "007", "Rye", ""]) assert.equal(values.typedAs(typed, ""), typed);
  for (const typed of ["12", "-3.5", "0"]) assert.equal(values.typedAs(typed, "x"), Number(typed));
  assert.equal(values.typedAs("13", "12"), "13", "A number that's kept as words stays so");
});

test("a table that's pasted fills the cells from where it goes", () => {
  const table = { columns: ["Item", "Left"], rows: [["Rye", 12]] };
  const now = values.fillTable(table, 0, 1, values.gridIn("80\tBread\n9.5\tCakes"));
  assert.deepEqual(now, { columns: ["Item", "Left", ""], rows: [["Rye", 80, "Bread"], ["", 9.5, "Cakes"]] });
  assert.equal(unfit({ id: "a", type: "table", data: now }), undefined);
  assert.equal(values.gridIn("one line"), undefined);
});

test("a new panel of each kind is one that a reader can show", () => {
  assert.equal(values.SORTS.length, 13);
  for (const { type, data, label } of [...values.SORTS, values.TIME]) assert.equal(unfit({ id: "a", type, data }), undefined, label);
});

test("a chart that's made another kind says the same, as far as that has a place for it", () => {
  const bars = { kind: "bar", unit: "kg", x: ["Rye", "Oat", "Nut"], series: [{ name: "Mon", values: [4, 7, null] }, { name: "Tue", values: [1, 2, 3] }] };
  const to = (kind, data = bars) => {
    const now = charts.asChart(data, kind);
    assert.equal(unfit({ id: "a", type: "chart", data: now }), undefined, kind);
    assert.equal(now.kind, kind);
    assert.equal(now.unit, data.unit, "What it isn't about stays");
    return now;
  };
  assert.deepEqual(to("pie").series, [{ name: "Mon", values: [4, 7, null] }], "A number each");
  assert.deepEqual(to("combo").series.map(({ line }) => line), [undefined, true]);
  assert.deepEqual(to("bubble").series[1].points, [{ x: 1, y: 1, label: "Rye" }, { x: 2, y: 2, label: "Oat" }, { x: 3, y: 3, label: "Nut" }]);
  assert.deepEqual(to("treemap").parts, [
    { name: "Mon" }, { name: "Tue" },
    { name: "Rye", value: 4, in: "Mon" }, { name: "Oat", value: 7, in: "Mon" },
    { name: "Rye", value: 1, in: "Tue" }, { name: "Oat", value: 2, in: "Tue" }, { name: "Nut", value: 3, in: "Tue" },
  ]);
  const flows = to("sankey").flows;
  assert.deepEqual(flows[0], { from: "Rye", to: "Mon", value: 4 });
  // And back: where from by where to.
  assert.deepEqual(to("bar", to("sankey")), { ...bars, series: [{ name: "Mon", values: [4, 7, null] }, bars.series[1]] });
  assert.deepEqual(to("pie", to("sankey")).series, [{ name: "", values: [5, 9, 3] }], "All that's from each");
  assert.deepEqual(to("box", { kind: "line", unit: "min", x: [], series: [{ name: "Wait", values: [1, 2, 3, 4, 5, 40] }] }).boxes, [{ name: "Wait", min: 1, q1: 2.25, median: 3.5, q3: 4.75, max: 5, far: [40] }]);
  assert.deepEqual(to("bar", to("box")).series.map(({ name }) => name), ["Lowest", "A quarter under", "Middle", "Three quarters under", "Highest"]);
  assert.deepEqual(to("bar", { kind: "histogram", unit: "min", edges: [0, 5, 10], series: [{ name: "n", values: [3, 4] }] }).x, ["0–5", "5–10"]);
  // Days for a calendar: those there are, and otherwise one after another.
  assert.deepEqual(to("calendar", { ...bars, x: ["2027-01-04", "x", "2027-01-09"] }).x, ["2027-01-04", "2027-01-05", "2027-01-09"]);
  assert.deepEqual(to("gantt").spans.map(({ name }) => name), bars.x);
  assert.deepEqual(to("bar", { kind: "gantt", unit: undefined, spans: [{ name: "Oven", start: "2027-01-04", end: "2027-01-06" }, { name: "Sign", start: "2027-01-04" }] }).series, [{ name: "Days", values: [3, null] }]);
  // One that nobody here knows has its data still.
  assert.deepEqual(charts.asChart({ kind: "violin", boxes: [{ name: "A", min: 1, q1: 1, median: 2, q3: 3, max: 3 }] }, "box").boxes.length, 1);
});

test("an entry of a chart says only what can be so", () => {
  const typed = (data, r, key, said) => {
    const of = charts.formOf(data);
    const column = charts.columnsFor(data, of).find((one) => one.key === key);
    const value = charts.typedEntry(data, of, r, column, said);
    return value === undefined ? undefined : charts.withEntry(data, of, r, key, value);
  };
  const box = { kind: "box", boxes: [] };
  // From left to right, the others give way: at no time is it one that goes down.
  const [one, two] = [typed(box, 0, "min", "5"), typed(typed(box, 0, "min", "5"), 0, "median", "9")];
  assert.deepEqual([one.boxes, two.boxes], [[{ name: "", min: 5, q1: 5, median: 5, q3: 5, max: 5 }], [{ name: "", min: 5, q1: 5, median: 9, q3: 9, max: 9 }]]);
  assert.deepEqual(typed(two, 0, "far", "20, 31").boxes[0].far, [20, 31]);
  const parts = { kind: "treemap", parts: [{ name: "Bread" }, { name: "Rye", value: 3, in: "Bread" }, { name: "Dark", value: 2, in: "Rye" }] };
  assert.equal(typed(parts, 0, "in", "Dark"), undefined, "It would be in itself");
  assert.equal(typed(parts, 1, "in", "Cakes"), undefined, "There's no such part");
  assert.equal(typed(parts, 1, "value", "-3"), undefined);
  assert.deepEqual(typed(parts, 0, "name", "Loaves").parts.map((part) => part.in), [undefined, "Loaves", "Rye"], "What's in it goes along");
  assert.deepEqual(charts.dropEntry(parts, "parts", 1).parts, [{ name: "Bread" }, { name: "Dark", value: 2, in: "Bread" }], "and is in the next one when it's gone");
  const flows = { kind: "sankey", flows: [{ from: "Mill", to: "Oven", value: 4 }, { from: "Oven", to: "Shop", value: 3 }] };
  assert.equal(typed(flows, 2, "from", "Shop").flows.length, 3);
  assert.equal(typed(typed(flows, 2, "from", "Shop"), 2, "to", "Mill"), undefined, "It would lead back");
  const plan = { kind: "gantt", spans: [{ name: "Build", start: "2027-01-04", end: "2027-01-08" }, { name: "Paint", start: "2027-01-11", after: ["Build"] }] };
  assert.equal(typed(plan, 0, "end", "2027-01-03"), undefined);
  assert.equal(typed(plan, 0, "start", "2027-02-31"), undefined, "No such day");
  assert.deepEqual(typed(plan, 0, "start", "2027-1-9").spans[0], { name: "Build", start: "2027-01-09", end: "2027-01-09" });
  assert.equal(typed(plan, 0, "after", "Paint"), undefined, "That one is after it already");
  assert.deepEqual(typed(plan, 0, "name", "Walls").spans[1].after, ["Walls"]);
  assert.equal(charts.dropEntry(plan, "spans", 0).spans[0].after, undefined);
  assert.deepEqual(typed(plan, 2, "name", "Open").spans[2], { name: "Open", start: "2027-01-12" }, "On from the last one");
  // From a spreadsheet, with its first row of names, and one that's part of what comes after it.
  const sheet = values.gridIn("Part\tValue\tPart of\nRye\t3\tBread\nBread\t\t\n");
  assert.deepEqual(charts.fillEntries({ kind: "treemap", parts: [] }, "parts", 0, 0, sheet).parts, [{ name: "Rye", value: 3, in: "Bread" }, { name: "Bread" }]);
});

test("a column's format goes with it, and a filter that takes several begins with what it can", () => {
  const { board: on, panel, json } = board(
    [
      { id: "team", type: "filter", data: { values: ["West", "East"], multiple: true } },
      { id: "t", type: "table", data: { columns: ["Item", "Price"], rows: [["Rye", 4]], formats: { Price: { kind: "currency", currency: "EUR" } } } },
    ],
    {},
    { params: { team: ["West", "East"] } },
  );
  on.whole("t", (data) => values.nameColumn(data, 1, "Cost") ?? data);
  assert.deepEqual(panel("t").data.formats, { Cost: { kind: "currency", currency: "EUR" } });
  on.whole("t", (data) => values.withFormat(data, "Item", { kind: "date" }));
  on.whole("t", (data) => values.dropColumn(data, 1));
  assert.deepEqual(panel("t").data.formats, { Item: { kind: "date" } });
  on.whole("t", (data) => values.withFormat(data, "Item", undefined));
  assert.equal(panel("t").data.formats, undefined);
  on.change((rows) => edits.withChoice(rows, "team", 0, "Western"));
  assert.deepEqual(json().params.team, ["Western", "East"]);
  on.change((rows) => edits.several(rows, "team", false));
  assert.deepEqual([json().params.team, panel("team").data], [null, { values: ["Western", "East"] }]);
  // With one value picked in a filter that takes several, what's shown is what there is for that one.
  assert.deepEqual(values.shownOf({ data: { value: 1, per: { team: { East: { value: 2 } } } } }, { team: ["East"] }).data.value, 2);
});

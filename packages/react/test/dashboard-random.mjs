// Two people who do anything at all to one dashboard: one in the editor, the other to the file itself, taking turns in an
// order that a number decides.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import { Board } from "../dist/editor/dashboard/board.js";
import { both } from "../dist/editor/dashboard/both.js";
import { headIn, idIn, ORDER, orderIn, panelIn, panelsIn, pathOf } from "../dist/editor/dashboard/codec.js";
import * as edits from "../dist/editor/dashboard/edits.js";
import { Store } from "../dist/editor/dashboard/store.js";
import * as charts from "../dist/editor/dashboard/charts.js";
import * as values from "../dist/editor/dashboard/values.js";
import { readDashboard } from "../dist/data.js";
import { spanOf } from "../dist/layout.js";
import { open as opened } from "./editor-open.mjs";

export const file = (panels, more = {}) =>
  JSON.stringify({ title: "Numbers", layout: "grid", params: { team: null }, datasets: {}, ...more, panels }, null, 2) + "\n";

/** A dashboard that's open. */
export const open = (text, others = {}) => opened("dashboard", Store, { "dashboard.json": text, ...others });
/** The same, with the board that its forms change it by. `params`: the filters as they're picked. */
export function board(panels, params = {}, more = {}) {
  globalThis.document ??= { activeElement: null, body: null };
  const text = typeof panels === "string" ? panels : file(panels, more);
  const on = open(text);
  const board = new Board({ live: on.live, tell() {}, say: (said) => on.said.push(said), files: {} });
  board.params = params;
  return { ...on, text, board, panel: (id) => on.json().panels.find((panel) => panel.id === id) };
}

const TYPES = ["note", "metric", "chart", "table", "list", "filter"];
const SIDES = ["before", "after", "over", "under"];
/** What's so of any dashboard: each panel is in the order once, and nobody's alone in a stack that was made here. */
export function sound(rows) {
  const ids = [...rows.keys()].flatMap((path) => idIn(path) ?? []);
  assert.deepEqual([...orderIn(rows)].sort(), [...ids].sort(), "The order names each panel once");
  for (const id of ids) assert.equal(panelIn(rows, id).id, id);
}
export function random(seed, steps = 40) {
  let n = seed * 7919 + 13;
  const chance = () => (n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = (list) => list[Math.floor(chance() * list.length)];
  const some = (id, type = pick(TYPES)) => ({
    id,
    type,
    ...(chance() < 0.5 ? { width: pick(edits.WIDTHS).width } : {}),
    ...(chance() < 0.25 && type !== "filter" ? { stack: pick(["a", "b"]) } : {}),
    data: { mine: 0, theirs: 0 },
  });
  const on = open(file(Array.from({ length: 6 }, (_, i) => some(`p${i}`))));
  const { live } = on;
  let made = 0;
  let turn = 0;
  // What each has done to a panel that's there.
  const said = { mine: new Map(), theirs: new Map() };
  const mine = () => {
    const { rows } = live;
    const all = panelsIn(rows);
    const panel = pick(all);
    const what = chance();
    const places = edits.placesIn(rows);
    const inGrid = all.filter(({ type }) => type !== "filter");
    if (!panel || what < 0.15) {
      const id = `m${++made}`;
      on.edit(edits.add(rows, some(id), pick(all)?.id));
      return;
    }
    const was = places.map((place) => place.map(({ id }) => id));
    if (what < 0.5 && inGrid.length) {
      const [id, by, side] = [pick(inGrid).id, pick(inGrid).id, pick(SIDES)];
      const [own, to] = [edits.placeWith(rows, id), edits.placeWith(rows, by)];
      on.edit(edits.move(rows, id, { by, side }));
      moved(was, id, by, side, own, to);
    } else if (what < 0.6) on.edit(edits.nudge(rows, panel.id, pick([1, -1])));
    else if (what < 0.7 && panel.type !== "filter") {
      const { width } = pick(edits.WIDTHS);
      on.edit(edits.resize(rows, panel.id, width));
      const place = edits.placeWith(live.rows, panel.id);
      assert.equal(spanOf(place[0]), spanOf({ width }));
    } else if (what < 0.78) {
      on.edit(edits.remove(rows, panel.id));
      said.mine.delete(panel.id);
      said.theirs.delete(panel.id);
      const now = edits.placesIn(live.rows).map((place) => place.map(({ id }) => id));
      const left = was.map((place) => place.filter((id) => id !== panel.id)).filter((place) => place.length);
      assert.deepEqual(now, left, "All else is where it was");
    } else if (what < 0.85) {
      const { id, changes } = edits.duplicate(rows, panel.id);
      on.edit(changes);
      assert.deepEqual({ ...panelIn(live.rows, id), id: 0 }, { ...panel, id: 0 });
    } else {
      on.edit(edits.change(rows, panel.id, { data: { ...panel.data, mine: ++turn } }));
      said.mine.set(panel.id, turn);
    }
  };
  const moved = (was, id, by, side, own, to) => {
    const now = edits.placesIn(live.rows).map((place) => place.map((panel) => panel.id));
    if (id === by) return;
    const without = (all) => all.map((place) => place.filter((one) => one !== id)).filter((place) => place.length);
    assert.deepEqual(without(now), without(was), "Nobody else moved");
    const [at, other] = [id, by].map((one) => now.findIndex((place) => place.includes(one)));
    if (side === "over" || side === "under") {
      assert.equal(at, other, "It's in that place");
      assert.equal(now[at].indexOf(id) - now[at].indexOf(by), side === "over" ? -1 : 1);
      assert.equal(spanOf(edits.placeWith(live.rows, id)[0]), spanOf(to[0]), "which is as wide as it was");
    } else {
      assert.equal(at - other, side === "before" ? -1 : 1, "It's beside that place");
      assert.equal(now[at].length, 1);
      assert.equal(spanOf(panelIn(live.rows, id)), spanOf(own[0]), "as wide as where it was");
    }
  };
  const theirs = () => {
    const all = on.json();
    const panel = pick(all.panels);
    const what = chance();
    if (!panel || what < 0.2) all.panels.splice(Math.floor(chance() * (all.panels.length + 1)), 0, some(`t${++made}`));
    else if (what < 0.35) {
      all.panels.splice(all.panels.indexOf(panel), 1);
      said.theirs.delete(panel.id);
      said.mine.delete(panel.id);
    } else if (what < 0.5) {
      all.panels.splice(all.panels.indexOf(panel), 1);
      all.panels.splice(Math.floor(chance() * (all.panels.length + 1)), 0, panel);
    } else if (what < 0.6) all.title = `Title ${++turn}`;
    else {
      panel.data = { ...panel.data, theirs: ++turn };
      said.theirs.set(panel.id, turn);
    }
    on.theirs(chance() < 0.5 ? JSON.stringify(all) : JSON.stringify(all, null, 2) + "\n");
  };
  const check = () => {
    sound(live.rows);
    const { panels, ...head } = on.json();
    assert.deepEqual(panels, panelsIn(live.rows).map((panel) => ({ ...panel })), "The file has the panels as they are");
    assert.deepEqual(head, headIn(live.rows));
    for (const [who, all] of Object.entries(said))
      for (const [id, value] of all) assert.equal(panelIn(live.rows, id)?.data[who], value, `${who} in ${id}`);
    readDashboard(JSON.stringify({ ...head, panels }));
  };
  for (let i = 0; i < steps; i++) {
    const what = chance();
    if (what < 0.6) mine();
    else if (what < 0.75) theirs();
    else {
      // What was undone isn't there any more, and may be there again.
      if (chance() < 0.6) live.undo();
      else live.redo();
      on.hear();
      said.mine.clear();
      for (const { id, data } of panelsIn(live.rows)) if (data.mine) said.mine.set(id, data.mine);
      for (const id of [...said.theirs.keys()]) if (!live.rows.has(pathOf(id))) said.theirs.delete(id);
    }
    check();
  }
  assert.deepEqual(on.said, []);
  return { rows: live.rows, order: live.rows.get(ORDER) };
}

/* ---------- what's typed in a panel ---------- */

const schemas = new URL("../../../schemas/", import.meta.url);
const ajv = new Ajv2020({ strict: false });
ajv.addFormat("uri", /^[a-z][a-z0-9+.-]*:\S+$/i);
const read = (name) => JSON.parse(readFileSync(new URL(name, schemas), "utf8"));
const widget = ajv.compile(read("widget.schema.json"));
/** What's wrong with a panel, by the schema: undefined when nothing is. */
export const unfit = (panel) => (widget(panel) ? undefined : ajv.errorsText(widget.errors));

function dice(seed) {
  let n = seed >>> 0;
  const roll = () => {
    n = (n + 0x6d2b79f5) >>> 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const some = (n) => Math.floor(roll() * n);
  return { some, one: (list) => list[some(list.length)] };
}
const KINDS = widget.schema.$defs.chart.properties.kind.enum;
const MOMENTS = ["2027-01-04", "2027-1-9", "2027-02-01T09:30", "2026-12-30", "soon", "2027-02-31"];
const TYPED = ["", "0", "12", "-3.5", "1,200", "007", "$4", "9%", "Rye", "a b", "1e3", "true", "—", "3 "];
/** What a chart can't say, that its schema can't tell: the same as the validator looks for. */
function problems(data) {
  const out = [];
  const loops = (next) => [...next.keys()].some((from) => {
    const been = new Set();
    const all = [...next.get(from)];
    while (all.length) {
      const name = all.pop();
      if (name === from) return true;
      if (!been.has(name)) all.push(...(next.get(name) ?? []));
      been.add(name);
    }
    return false;
  });
  const grouped = (pairs) => {
    const next = new Map();
    for (const [from, to] of pairs) next.set(from, [...(next.get(from) ?? []), ...to]);
    return next;
  };
  const all = (of) => (values.chartKind(data) && charts.formOf(data) === of ? charts.entriesOf(data, of) : []);
  for (const { min, q1, median, q3, max } of all("boxes")) if (min > q1 || q1 > median || median > q3 || q3 > max) out.push("A box that doesn't go up");
  const id = (part) => part.id || String(part.name);
  const ids = new Set(all("parts").map(id));
  for (const part of all("parts")) if (part.in !== undefined && !ids.has(part.in)) out.push(`${part.name} is in ${part.in}, and there's no such part`);
  if (loops(grouped(all("parts").map((part) => [id(part), part.in === undefined ? [] : [part.in]])))) out.push("A part that's in itself");
  if (loops(grouped(all("flows").flatMap(({ from, to }) => (from && to ? [[String(from), [String(to)]]] : []))))) out.push("A flow that leads back");
  const names = new Set(all("spans").map(({ name }) => String(name)));
  const day = (value, end) => Date.parse(value.length > 10 ? value : `${value}T${end ? "23:59:59" : "00:00"}`);
  for (const { start, end } of all("spans")) if (end && day(end, true) < day(start)) out.push(`It ends on ${end}, before ${start}`);
  if (data.kind !== "gantt") return out;
  for (const { after = [] } of all("spans")) if (after.some((name) => !names.has(String(name)))) out.push(`After ${after}, of ${[...names]}`);
  if (loops(grouped(all("spans").map(({ name, after = [] }) => [String(name), after.map(String)])))) out.push("One that comes after itself");
  return out;
}
/** Tables, charts, lists, and boxes with arrows, changed at random by what somebody types. -> what went wrong. */
export function typedIn(seed, steps = 40) {
  const { some, one } = dice(seed);
  const wrong = [];
  const TYPES = {
    // Some have more than their columns say.
    table: () => ({ columns: ["A", "B", "C"], rows: some(2) ? [["x", 1, { status: "ok", text: "y" }], ["z", 2]] : [{ A: "x", B: 1, more: 1 }, { A: "z", C: { meter: 40 }, more: 2 }], sort: "-B", formats: { B: { kind: "number", decimals: 1 } }, match: { f: "A" }, per: { f: { x: { rows: [["x", 5, 6]] } } } }),
    chart: () => (some(3) ? { kind: "bar", x: ["a", "b"], series: [{ name: "one", values: [1, 2] }, { name: "two", values: [3] }], markers: [{ x: "a", label: "m" }] } : { kind: "scatter", series: [{ name: "g", points: [{ x: 1, y: 2 }, { x: 3, y: 4, label: "p" }] }] }),
    list: () => ({ items: ["plain", { text: "b", status: "warn", sub: "s" }] }),
    diagram: () => ({ nodes: [{ title: "A" }, { id: "b", title: "B" }], edges: [{ from: "A", to: "b" }] }),
  };
  const type = one(Object.keys(TYPES));
  let data = TYPES[type]();
  // What rows have that isn't shown, in the order that they're in.
  const more = () => (type === "table" ? values.rowsOf(data).flatMap((row) => row.more ?? []) : []);
  const [had, rows] = [more().length, type === "table" ? values.rowsOf(data).filter((row) => row.more) : []];
  let dropped = 0;
  const at = (n) => some(Math.max(1, n));
  const ops = {
    table() {
      const [w, h] = [values.columnsOf(data).length, values.rowsOf(data).length];
      const c = at(w);
      const r = at(h + 1);
      const words = values.rowsOf(data).map((_, n) => values.columnsOf(data).map((_, k) => values.cellWords(values.cellAt(data, n, k))));
      const same = (now, map) => {
        for (const [n, row] of words.entries())
          for (const [k, says] of row.entries()) {
            const to = map(n, k);
            const is = to && values.cellWords(values.cellAt(now, ...to));
            if (to && is !== says) wrong.push(`Cell ${n},${k} said ${says}, and says ${is} at ${to}`);
          }
        return now;
      };
      const moved = (from, to) => (i) => (i === from ? to : i + (i > from ? -1 : 0) + ((i > from ? i - 1 : i) >= to ? 1 : 0));
      return one([
        () => {
          const typed = one(TYPED);
          const now = values.typeCell(data, r, c, typed);
          if (!now) return data;
          const is = values.cellAt(now, r, c);
          if (values.kindOf(is) !== "meter" && values.cellWords(is) !== typed) wrong.push(`Typed ${typed}, and it says ${values.cellWords(is)}`);
          return same(now, (n, k) => (n === r && k === c ? undefined : [n, k]));
        },
        () => same(values.addRow(data, r), (n, k) => [n < r ? n : n + 1, k]),
        () => {
          const gone = at(h);
          if (h && values.rowsOf(data)[gone].more) dropped++;
          return h ? same(values.dropRow(data, gone), () => undefined) : data;
        },
        () => {
          const name = one(["A", "B", "New", "", "Left"]);
          const now = values.nameColumn(data, c, name);
          if (!now && !values.columnsOf(data).some((has, k) => k !== c && has === name)) wrong.push(`${name} is no other column`);
          return now ? same(now, (n, k) => [n, k]) : data;
        },
        () => same(values.addColumn(data, c), (n, k) => [n, k < c ? k : k + 1]),
        () => (w > 1 ? same(values.dropColumn(data, c), (n, k) => (k === c ? undefined : [n, k < c ? k : k - 1])) : data),
        () => {
          const to = at(w);
          return same(values.moveColumn(data, c, to), (n, k) => [n, moved(c, to)(k)]);
        },
        () => (r < h ? values.withCell(data, r, c, values.asKind(values.cellAt(data, r, c), one(["words", "ok", "bad", "meter"]))) : data),
        () => values.fillTable(data, some(3) ? r : -1, c, [["p", "1"], ["q", "2"]]),
      ])();
    },
    chart() {
      const form = charts.formOf(data);
      const other = () => charts.asChart(data, one(KINDS));
      if (form === "dots") {
        const n = values.pointsOf(data).length;
        const r = at(n + 1);
        const field = one(values.dotFields(data).slice(1));
        return one([
          () => {
            const value = values.typedDot(field, one(TYPED));
            return value === undefined ? data : values.withPoint(data, r, { [field]: value });
          },
          () => values.withPoint(data, r, { label: one(TYPED) }),
          () => values.dropDot(data, r),
          () => values.regroup(data, r, one(["g", "h", "i"])),
          () => values.fillDots(data, r, some(3), [["g", "1", "2", "3"], ["", "x", "4", "y"]]),
          other,
        ])();
      }
      if (form !== "numbers") {
        const all = charts.entriesOf(data, form);
        const r = at(all.length + 1);
        const column = one(charts.columnsFor(data, form));
        const names = all.map(({ name, from }) => String(name ?? from));
        return one([
          () => {
            const typed = one([...TYPED, ...MOMENTS, ...names, "1, 2, 30"]);
            const value = charts.typedEntry(data, form, r, column, typed);
            if (value === undefined) return data;
            const now = charts.withEntry(data, form, r, column.key, value);
            const says = charts.saysOf(now, form, r, column);
            if (column.is === "words" && says !== typed) wrong.push(`Typed ${typed}, and it says ${says}`);
            return now;
          },
() => {
            // What others go by is called something else.
            const [first] = charts.columnsFor(data, form);
            const i = at(all.length);
            const value = charts.typedEntry(data, form, i, first, one([...TYPED, ...names]));
            return all.length && value !== undefined ? charts.withEntry(data, form, i, first.key, value) : data;
          },
          () => charts.addEntry(data, form, r),
          () => charts.dropEntry(data, form, r),
          () => (r < all.length ? charts.moveEntry(data, form, r, at(all.length)) : data),
          () => charts.fillEntries(data, form, r, some(3), [["Part", "Value", "To"], ["p", "1", "2027-01-02"], ["q", "2", "p"]]),
          other,
        ])();
      }
      const n = values.lengthOf(data);
      const many = values.seriesOf(data).length;
      const s = at(many);
      const r = at(n + 1);
      return charts.fitted(one([
        () => (many ? values.withValue(data, r, s, one([null, 1, 2.5, -4])) : data),
        () => values.withLabel(data, r, one(TYPED)),
        () => values.addSeries(data, at(many + 1), "new"),
        () => (many > 1 ? values.dropSeries(data, s) : data),
        () => (many > 1 ? values.moveSeries(data, s, at(many)) : data),
        () => values.addPoint(data, r),
        () => (r < n ? charts.dropPoint(data, r) : data),
        () => (r < n ? values.movePoint(data, r, at(n)) : data),
        () => (r < values.labelsOf(data).length ? values.withMarker(data, values.labelsOf(data)[r], one(["", "m", undefined])) : data),
        () => (many ? values.fillChart(data, some(3) ? r : -1, at(3), [["", "n1", "n2"], ["l", "4", "x"]]) : data),
        other,
        other,
      ])());
    },
    list() {
      const n = values.itemsOf(data).length;
      const i = at(n + 1);
      return one([
        () => values.withItem(data, i, { text: one(TYPED) }),
        () => (i < n ? values.withItem(data, i, { [one(["sub", "label"])]: one(TYPED) }) : data),
        () => (i < n ? values.withItem(data, i, { status: one(["ok", "bad", undefined]) }) : data),
        () => values.addItem(data, i, { text: "x" }, { text: "y" }),
        () => (i < n ? values.dropItem(data, i) : data),
        () => (i < n ? values.moveItem(data, i, at(n)) : data),
      ])();
    },
    diagram() {
      const [n, m] = [values.boxesOf(data).length, values.arrowsOf(data).length];
      const [i, j] = [at(n), at(m)];
      const names = values.boxesOf(data).map(values.boxId);
      return one([
        () => values.addBox(data, "new"),
        () => (n ? values.withBox(data, i, { title: one(TYPED) }) : data),
        () => (n ? values.withBox(data, i, { state: one(["on", undefined]) }) : data),
        () => (n ? values.dropBox(data, i) : data),
        () => (n ? values.moveBox(data, i, at(n)) : data),
        () => (n ? values.addArrow(data, one(names), one(names)) : data),
        () => (m ? values.withArrow(data, j, { label: one(TYPED) }) : data),
        () => (m ? values.dropArrow(data, j) : data),
      ])();
    },
  };
  for (let step = 0; step < steps && !wrong.length; step++) {
    const was = JSON.stringify(data);
    data = ops[type]();
    const said = unfit({ id: "a", type, data });
    if (said) wrong.push(said);
    if (rows.length && more().length !== had - dropped) wrong.push(`Rows lost what isn't shown of them: ${more()}`);
    // The rows for a filter's value have the same columns.
    if (type === "table" && data.per.f.x.rows[0].length > values.columnsOf(data).length) wrong.push(`${data.per.f.x.rows[0]} isn't in ${values.columnsOf(data)}`);
    if (type === "diagram") {
      const names = values.boxesOf(data).map(values.boxId);
      if (new Set(names).size < names.length || names.includes("")) wrong.push(`Boxes that are called ${names}`);
      for (const { from, to } of values.arrowsOf(data)) if (!names.includes(from) || !names.includes(to)) wrong.push(`An arrow from ${from} to ${to}, of ${names}`);
    }
    if (type === "chart") for (const problem of problems(data)) wrong.push(problem);
    if (type === "chart" && charts.formOf(data) === "numbers" && values.seriesOf(data).some(({ values: all = [] }) => all.length > values.labelsOf(data).length)) wrong.push("A number that has no label");
    if (wrong.length) wrong.push(`${was} -> ${JSON.stringify(data)}`);
  }
  return wrong.map((said) => `${type} ${seed}: ${said}`);
}

/* ---------- a letter at a time ---------- */

const WORDS = ["Rye", "12.5", "Price per kg", "0,125", "Left (g)", "300", "1,200", "a", "Buns", ""];
/** Words typed letter by letter, somewhere in a panel, are what they'd be if they came at once. -> what's wrong. */
export function lettered(seed) {
  const { some, one } = dice(seed);
  const table = (rows) => ({ type: "table", data: { columns: ["Price", "Cost", "Left"], rows, sort: "-Price", match: { team: "Cost" }, per: { team: { West: { rows: [["w", 5, 6]] } } } } });
  const panels = [
    { id: "t", ...table([[1, 9, 3], [2, "8", { meter: 35 }], ["a", { status: "ok", text: "fine" }]]) },
    { id: "o", ...table([{ Price: 1, Cost: 9, Left: 3, more: 1 }, { Price: 2, Cost: 8, more: 2 }]) },
    { id: "c", type: "chart", data: { kind: "bar", x: ["Mon", "Tue"], series: [{ name: "a", values: [1, 2] }], markers: [{ x: "Tue", label: "Rain" }], target: { value: 5, label: "Goal" }, per: { team: { West: { unit: "kg" } } } } },
    { id: "l", type: "tasks", data: { items: [{ text: "Order", done: true, note: "soon" }, "Bake"] } },
    { id: "d", type: "diagram", data: { nodes: [{ title: "A" }, { title: "B" }], edges: [{ from: "A", to: "B" }] } },
    { id: "team", type: "filter", data: { values: ["West", "East"], all: "All" } },
  ];
  const params = some(2) ? { team: "West" } : {};
  const [r, c, k] = [some(4), some(3), some(3)];
  const at = [
    ["t", "say", (typed) => (data) => values.typeCell(data, r, c, typed) ?? data],
    ["o", "say", (typed) => (data) => values.typeCell(data, r, c, typed) ?? data],
    ["t", "whole", (typed) => (data) => values.nameColumn(data, c, typed) ?? data],
    ["o", "whole", (typed) => (data) => values.nameColumn(data, c, typed) ?? data],
    ["c", "say", (typed) => (data) => values.withLabel(data, k, typed)],
    ["c", "say", (typed) => (data) => ({ ...data, target: values.withFields(data.target, { label: typed }) })],
    ["c", "say", (typed) => (data) => values.withFields(data, { unit: typed })],
    ["l", "say", (typed) => (data) => values.withItem(data, k, { text: typed })],
    ["d", "say", (typed) => (data) => values.withBox(data, k % 2, { title: typed })],
    ["team", "choice", (typed) => (rows) => edits.withChoice(rows, "team", k, typed)],
  ];
  const [id, how, make] = one(at);
  const word = one(WORDS);
  const run = (all) => {
    const on = board(panels, params, { params: { team: "West" } });
    for (const typed of all) {
      if (how === "choice") on.board.change(make(typed), "choice");
      else on.board[how](id, make(typed), "typed");
      if (some(3) === 0) on.hear();
    }
    const now = on.now();
    on.board.undo();
    on.hear();
    return [now, on.now() === on.text];
  };
  const [now, back] = run([...word].map((_, n) => word.slice(0, n + 1)).concat(word ? [] : ["x", ""]));
  const [once] = run([word]);
  const wrong = [];
  if (now !== once) wrong.push(`letter by letter it's\n${now}and at once\n${once}`);
  if (!back) wrong.push("one undo doesn't take it back");
  const mine = JSON.parse(now).panels.find((panel) => panel.id === id);
  if (unfit(mine)) wrong.push(unfit(mine));
  return wrong.map((said) => `${seed}, “${word}” in ${id} (${at.findIndex((one) => one[2] === make)}, ${r} ${c} ${k}, ${JSON.stringify(params)}): ${said}`);
}

/* ---------- two in one panel ---------- */

/** What two make of one list and of one table: all that each did is in both. -> what isn't. */
export function together(seed) {
  const { some, one } = dice(seed);
  const wrong = [];
  let made = 0;
  // Lines that are each another one, and grow by what each types.
  const line = (i) => `line ${"abcdefghi"[i]} ${"xyz"[i % 3].repeat(4 + i)}`;
  const rootOf = (says) => /^(?:line .|\w+ new \d+)/.exec(says)[0];
  const marks = (says) => says?.match(/ (?:me|them)\d+/g) ?? [];
  const lines = Array.from({ length: some(9) }, (_, i) => line(i));
  const changed = (who) => {
    const out = [...lines];
    for (let k = some(4); k >= 0; k--) {
      const i = some(out.length + 1);
      const what = some(5);
      if (what === 0) out.splice(i, 0, `${who} new ${++made}`);
      else if (i === out.length) continue;
      else if (what === 1) out.splice(i, 1);
      else if (what === 2) out.splice(some(out.length), 0, out.splice(i, 1)[0]);
      else out[i] += ` ${who}${++made}`;
    }
    return out;
  };
  const [mine, theirs] = [changed("me"), changed("them")];
  const now = both(lines, mine, theirs);
  const find = (all, root) => all.find((says) => rootOf(says) === root);
  for (const root of new Set([...lines, ...mine, ...theirs].map(rootOf))) {
    const [was, a, b, is] = [lines, mine, theirs, now].map((all) => find(all, root));
    const there = was ? a !== undefined && b !== undefined : true;
    if (there !== (is !== undefined)) wrong.push(`${root} is ${there ? "lost" : "there again"}`);
    if (there && String([...marks(a), ...marks(b)].sort()) !== String(marks(is).sort())) wrong.push(`${is} isn't all of ${a} and ${b}`);
  }
  if (new Set(now.map(rootOf)).size !== now.length) wrong.push("One is there twice");
  if (String([...both(lines, now, theirs)].sort()) !== String([...now].sort())) wrong.push("It's another one when it's done again");
  if (wrong.length) wrong.push(JSON.stringify({ lines, mine, theirs, now }));

  // A table whose first column says which row it is, and whose names say which column.
  const names = ["id", "one", "two", "three"];
  const table = { columns: names, rows: Array.from({ length: 2 + some(6) }, (_, r) => names.map((name, c) => (c ? `${name} of ${r}` : `row number ${r}`))) };
  const does = (who) => {
    let data = table;
    const said = new Map();
    const gone = new Set();
    for (let k = some(3); k >= 0; k--) {
      const [w, h] = [values.columnsOf(data).length, values.rowsOf(data).length];
      const [r, c] = [some(h), 1 + some(w - 1)];
      const what = some(8);
      if (what < 3 && h) {
        const key = `${values.cellAt(data, r, 0)}, ${values.columnsOf(data)[c]}`;
        said.set(key, `${who}${++made}`);
        data = values.typeCell(data, r, c, said.get(key));
      } else if (what === 3) {
        data = values.typeCell(values.addRow(data, r), r, 0, `${who} row ${++made}`);
        said.set(`${values.cellAt(data, r, 0)}, id`, values.cellAt(data, r, 0));
      } else if (what === 4 && h > 1) {
        gone.add(values.cellAt(data, r, 0));
        data = values.dropRow(data, r);
      } else if (what === 5 && h) data = values.moveRow(data, r, some(h));
      else if (what === 6) data = values.addColumn(data, c, `${who} column ${++made}`);
      else if (what === 7) data = values.moveColumn(data, c, 1 + some(w - 1));
    }
    return { data, said, gone };
  };
  const [a, b] = [does("me"), does("them")];
  const all = both(table, a.data, b.data);
  const at = (row, name) => {
    const r = all.rows.findIndex((cells) => cells[0] === row);
    return r < 0 ? undefined : (all.rows[r][all.columns.indexOf(name)] ?? "");
  };
  const lost = [];
  const goes = (row) => a.gone.has(row) || b.gone.has(row);
  for (const [row, ...cells] of table.rows)
    for (const [c, says] of [row, ...cells].entries()) {
      const key = `${row}, ${names[c]}`;
      const should = goes(row) ? undefined : (b.said.get(key) ?? a.said.get(key) ?? says);
      if (at(row, names[c]) !== should) lost.push(`${key} says ${at(row, names[c])}, not ${should}`);
    }
  for (const { said } of [a, b])
    for (const [key, says] of said) {
      const [row, name] = key.split(", ");
      if (/^(?:me|them)/.test(key) && at(row, name) !== says && !goes(row)) lost.push(`${key} says ${at(row, name)}, not ${says}`);
    }
  for (const { data } of [a, b]) for (const name of values.columnsOf(data)) if (all.columns.filter((one) => one === name).length !== 1) lost.push(`${name} isn't there once`);
  if (new Set(all.rows.map(([id]) => id)).size !== all.rows.length) lost.push("One row is there twice");
  if (lost.length) lost.push(JSON.stringify({ table, mine: a.data, theirs: b.data, now: all }));
  return [...wrong, ...lost].map((says) => `${seed}: ${says}`);
}

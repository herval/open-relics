// What two people change in one row at once. Some of them an app takes whole, as it does a sheet's tabs with their charts:
// whoever writes last may not have had what the other wrote, and that's put in again.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GONE } from "../dist/editor/rows.js";
import { Waiting, withMissing, withoutOld } from "../dist/editor/waiting.js";
import { isLoose, SHAPE } from "../dist/editor/workbook/book.js";

const series = { s1: { "#": "a0", values: "B3:B8", color: "blue" } };
const one = { "#": "a0", id: "one", title: "One", kind: "bar", at: "F1:I9", series };
const shape = (charts) => ({ tabs: { t: { "#": "a0", name: "T", ...(charts && { charts }) } } });
const was = shape({ one });
const as = (to) => shape({ one: { ...one, ...to } });
const ours = (before, now) => ({ was: before, now, again: new Map() });
const missing = (theirs, list, since, shown) => withMissing(theirs, list, SHAPE, isLoose, since, shown);

test("what somebody wrote over who hadn't seen it is there again, beside what they changed", () => {
  const mine = ours(was, as({ title: "Mine" }));
  assert.deepEqual(missing(as({ kind: "line" }), [mine]), as({ title: "Mine", kind: "line" }));
  // They had it, and changed it: that's theirs to do. So is what they changed where nothing of ours is.
  const theirs = as({ title: "Theirs" });
  assert.equal(missing(theirs, [mine]), theirs);
  assert.deepEqual(
    missing(was, [mine, ours(as({ title: "Mine" }), as({ title: "Mine", kind: "line" }))]),
    as({ title: "Mine", kind: "line" }),
  );
});

test("what's written over again and again is left as somebody wants it", () => {
  const mine = ours(was, as({ title: "Mine" }));
  for (const title of ["Mine", "Mine", "One", "One"]) assert.deepEqual(missing(was, [mine]), as({ title }));
});

test("a chart is there whole, or not at all", () => {
  const two = { ...one, "#": "a1", id: "two", title: "Two" };
  const made = ours(was, shape({ one, two }));
  assert.deepEqual(missing(was, [made]), shape({ one, two }));
  // With what ours made of it since, which is still on its way.
  const later = { ...two, title: "Later" };
  const since = [ours(shape({ one, two }), shape({ one, two: later }))];
  assert.deepEqual(missing(was, [made], since), shape({ one, two: later }));
  // They took it out, or the last one of its series, while ours gave it a color.
  const red = as({ series: { s1: { ...series.s1, color: "red" } } });
  assert.deepEqual(missing(shape(), [ours(was, red)]), shape());
  const s2 = { "#": "a1", values: "C3:C8" };
  const other = as({ series: { s2 } });
  assert.equal(missing(other, [ours(was, red)]), other);
  assert.deepEqual(missing(shape(), [ours(was, as({ series: { ...series, s2 } }))]), shape());
});

test("what one of ours took out isn't back because somebody hadn't seen that", () => {
  assert.deepEqual(missing(was, [ours(was, shape())]), shape());
  // Whatever else they changed meanwhile, and whatever else ours did.
  const two = { ...one, "#": "a1", id: "two" };
  const less = ours(shape({ one, two }), shape({ two: { ...two, title: "Mine" } }));
  assert.deepEqual(
    missing(shape({ one, two: { ...two, title: "Mine", kind: "line" } }), [less]),
    shape({ two: { ...two, title: "Mine", kind: "line" } }),
  );
});

test("what an app shows from before one of ours that's on its way is no news", () => {
  const set = (to) => ({ tabs: { t: { charts: { one: to } } } });
  const without = (to, list, is, came) => withoutOld(set(to), list, is, SHAPE, isLoose, came);
  const mine = as({ title: "Mine" });
  assert.deepEqual(without({ title: "One", kind: "line" }, [ours(was, mine)], mine), set({ kind: "line" }));
  const theirs = set({ title: "Theirs" });
  assert.equal(withoutOld(theirs, [ours(was, mine)], mine, SHAPE, isLoose), theirs);
  // The one before the last has been shown, and the last is on its way: what was before both of them is old.
  const last = as({ title: "Last" });
  assert.deepEqual(without({ title: "One" }, [ours(mine, last)], last, [ours(was, mine)]), {});
  // Nor is what's in a chart that ours took out.
  assert.deepEqual(without({ kind: "line" }, [ours(was, shape())], shape()), {});
});

test("one that takes out all the colors there are takes out no others, while it's on its way", () => {
  const path = "t/r1";
  const row = (styles) => new Map([[path, { at: "a0", cells: {}, ...(styles && { styles }) }]]);
  const waiting = new Waiting(
    () => false,
    () => false,
    isLoose,
  );
  waiting.add({ [path]: { set: { styles: GONE } } }, 1, 0, row({ a: { fill: "teal" } }));
  const theirs = (styles) => waiting.theirs({ [path]: { set: { styles } } }, row(), () => undefined)[path].set;
  assert.deepEqual(theirs({ a: { fill: "teal", color: "red" }, b: { fill: "blue" } }), {
    styles: { a: { color: "red" }, b: { fill: "blue" } },
  });
  assert.deepEqual(theirs({ a: { fill: "green" } }), {});
  // It has come where none of those are there any more.
  waiting.settle(row({ a: { fill: "teal", color: "red" } }));
  assert(waiting.some);
  waiting.settle(row({ a: { color: "red" } }));
  assert(!waiting.some);
  // There were none.
  waiting.add({ [path]: { set: { styles: GONE } } }, 2, 1, row({}));
  assert.deepEqual(theirs({ a: { fill: "teal" } }), { styles: { a: { fill: "teal" } } });
});

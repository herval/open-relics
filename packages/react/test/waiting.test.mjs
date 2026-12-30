// What two people change in one row at once. Some of them an app takes whole, as it does a sheet's tabs with their charts:
// whoever writes last may not have had what the other wrote, and that's put in again.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GONE } from "../dist/editor/rows.js";
import { Waiting, withMissing, withoutOld } from "../dist/editor/waiting.js";
import { isLoose, SHAPE } from "../dist/editor/workbook/book.js";
import { isKept } from "../dist/editor/workbook/refs.js";

const series = { s1: { "#": "a0", values: "B3:B8", color: "blue" } };
const one = { "#": "a0", id: "one", title: "One", kind: "bar", at: "F1:I9", series };
const shape = (charts) => ({ tabs: { t: { "#": "a0", name: "T", ...(charts && { charts }) } } });
const was = shape({ one });
const as = (to) => shape({ one: { ...one, ...to } });
const ours = (before, now) => ({ was: before, now, again: new Map() });
const missing = (theirs, list, since, shown, here) =>
  withMissing(theirs, list, SHAPE, isLoose, since, shown, here, isKept);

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
  // Then it isn't what an older one of ours had there either: a color, that ours took off, and that they gave a fill.
  const column = (style) => ({ tabs: { t: { columns: { a: { "#": "a0", ...(style && { style }) } } } } });
  const [none, red] = [column(), column({ color: "red" })];
  const both = [ours(none, red), ours(red, none)];
  for (const now of [none, none, red]) assert.deepEqual(missing(red, both), now);
  assert.deepEqual(missing(none, both, [], column({ fill: "teal" }), red), none);
  // Where the app shows ours all the same, it's ours again.
  assert.deepEqual(missing(red, both, [], none, red), none);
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

test("what goes in again is as it is by now", () => {
  const two = { ...one, "#": "a1", id: "two" };
  const made = ours(was, shape({ one, two }));
  const again = (theirs, list, here) => missing(theirs, list, [], theirs, here);
  // A row that it names is gone since, and it has another title.
  const later = { ...two, title: "Theirs", series: { s1: { ...series.s1, values: "B3:B7" } } };
  assert.deepEqual(again(was, [made], shape({ one, two: later })), shape({ one, two: later }));
  // Somebody took it out.
  assert.equal(again(was, [made], was), was);
  assert.deepEqual(again(was, [ours(was, shape())], as({ title: "Theirs" })), as({ title: "Theirs" }));
  // They had all of ours: what changed after that is theirs.
  const [mine, blue] = [as({ title: "Mine" }), as({ title: "Blue" })];
  assert.deepEqual(again(was, [ours(was, mine), ours(mine, was)], blue), was);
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

test("a chart that ours took out stays out, though the tab's last one goes right after it", () => {
  const two = { ...one, "#": "a1", id: "two" };
  const [both, last] = [shape({ one, two }), shape({ two })];
  const less = () => ours(both, last);
  const left = (...all) => Object.keys(missing(...all).tabs.t.charts ?? {});
  // There's no list of charts then, or one with nothing in it, which may go later.
  const empty = shape({});
  for (const none of [shape(), empty]) {
    assert.deepEqual(left(both, [less()], [ours(last, none)]), ["two"]);
    assert.deepEqual(left(both, [less(), ours(last, none)], [], both, none), []);
    assert.deepEqual(left(last, [ours(last, shape())], [], last, none), []);
  }
  assert.deepEqual(left(both, [less(), ours(last, empty)], [ours(empty, shape())], both, shape()), []);
});

test("what somebody has had something else in the place of isn't back once they take that back", () => {
  const [mine, next, theirs] = ["Mine", "Next", "Theirs"].map((title) => as({ title }));
  assert.equal(missing(was, [ours(was, mine)], [], was, theirs), was);
  assert.equal(missing(was, [ours(was, mine), ours(mine, next)], [], was, theirs), was);
  assert.deepEqual(missing(was, [ours(was, mine), ours(mine, next)], [], was, next), next);
  // Which cells a chart is of says so in other words as rows go: that's still ours.
  const [some, fewer] = ["\u00abb.r3:b.r8\u00bb", "\u00abb.r3:b.r7\u00bb"].map((values) =>
    as({ series: { s1: { ...series.s1, values } } }),
  );
  assert.deepEqual(missing(was, [ours(was, some)], [], was, fewer), fewer);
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

test("ours goes over what somebody else wrote there while it was on its way, once the app shows that", () => {
  const start = () =>
    new Waiting(
      () => true,
      () => false,
      isLoose,
    );
  const rows = (now) => new Map([[SHAPE, now]]);
  const title = (to) => ({
    [SHAPE]: { set: { tabs: { t: { charts: { one: to === GONE ? GONE : { title: to } } } } } },
  });
  const [mine, theirs] = [as({ title: "Mine" }), as({ title: "Theirs" })];
  // Ours is the second that's made here, and theirs comes before the app has it.
  const crossed = () => {
    const waiting = start();
    waiting.add(title("Mine"), 2, 1, rows(was));
    assert.deepEqual(
      waiting.theirs(title("Theirs"), rows(mine), () => undefined),
      title("Theirs"),
    );
    return waiting;
  };
  const waiting = crossed();
  assert.deepEqual(waiting.over(1, rows(theirs), rows(theirs)), {}); // the one before it has come
  assert.deepEqual(waiting.over(2, rows(mine), rows(theirs)), title("Mine"));
  assert.deepEqual(waiting.over(2, rows(mine), rows(theirs)), {}); // that was that
  // Somebody wrote over it by then, and here's the same as there.
  assert.deepEqual(crossed().over(2, rows(as({ title: "Later" })), rows(theirs)), {});
  assert.deepEqual(crossed().over(2, rows(mine), rows(mine)), {});
  // The chart is gone here, or there's something newer of ours.
  assert.deepEqual(crossed().over(2, rows(mine), rows(shape())), {});
  for (const to of ["Newer", GONE]) {
    const waiting = crossed();
    waiting.add(title(to), 3, 2, rows(theirs));
    assert.deepEqual(waiting.over(2, rows(mine), rows(to === GONE ? shape() : as({ title: to }))), {}, String(to));
  }
  const anew = crossed();
  anew.clear();
  assert(!anew.some);
  assert.deepEqual(anew.over(2, rows(mine), rows(theirs)), {});

  // A color that's put there goes over theirs, but not back into a style that ours has taken out since.
  const styled = (style) => ({ tabs: { t: { columns: { a: { "#": "a0", ...(style && { style }) } } } } });
  const style = (to) => ({ [SHAPE]: { set: { tabs: { t: { columns: { a: { style: to } } } } } } });
  const colors = start();
  colors.add(style({ color: "red" }), 1, 0, rows(styled()));
  colors.theirs(style({ color: "blue" }), rows(styled({ color: "red" })), () => undefined);
  colors.add(style(GONE), 2, 1, rows(styled({ color: "blue" })));
  assert.deepEqual(colors.over(1, rows(styled({ color: "red" })), rows(styled())), {});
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

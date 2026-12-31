import assert from "node:assert/strict";
import test from "node:test";
import { boardFrom, ends, pageOf, pagesOf, stacked } from "../dist/board.js";
import {
  pageAdded,
  pageCopied,
  pageMoved,
  pageNamed,
  pageNext,
  pagePut,
  pageRemoved,
} from "../dist/editor/frame/board/pages.js";
import { sceneOf } from "../dist/editor/frame/board/scene.js";
import { Store } from "../dist/editor/frame/board/store.js";
import { editors } from "../dist/editor/kinds.js";
import { validate } from "./packages.mjs";
import { alone, numbers, together } from "./two.mjs";

const kind = editors.find(({ name }) => name === "whiteboard");
// A letter is as wide as another here: how words are set out isn't what's tested.
globalThis.document ??= {
  createElement: () => ({ getContext: () => ({ font: "", measureText: (t) => ({ width: t.length * 8 }) }) }),
};

const shape = (x, more) => ({ type: "shape", x, y: 0, w: 100, h: 80, ...more });
const filesOf = (rows, order = []) => ({
  "board.json": JSON.stringify({ v: 1, title: "Pages", order }, null, 2) + "\n",
  "rows.json": JSON.stringify(rows, null, 2) + "\n",
});
const boardIn = (files) =>
  boardFrom(
    new Map([["board.json", JSON.parse(files["board.json"])], ...Object.entries(JSON.parse(files["rows.json"]))]),
  );
// Its pages in order, each with those under it.
const names = (b) => {
  const all = pagesOf(b);
  const of = (under) =>
    all.filter((p) => p.under === under).map((p) => (of(p.id).length ? [p.name, of(p.id)] : p.name));
  return of("");
};
const saidOf = (patch) => patch["board/pages"]?.set.pages;

test("a page is added, called something, moved and copied, and each is what's said of it alone", () => {
  const { store, undone, files } = alone(kind, Store, filesOf({ "elements/a": shape(0) }, ["a"]));
  const { id, patch } = pageAdded(store.now);
  assert.match(id, /^[a-z][a-z0-9]{0,23}$/);
  assert.deepEqual(saidOf(patch), { [id]: { name: "Page 2", at: 1 } });
  store.edit(patch);
  // The first change makes the row. The first page has nothing said of it still.
  assert.deepEqual(store.rows.get("board/pages"), { pages: { [id]: { name: "Page 2", at: 1 } } });
  assert.deepEqual(names(store.now), ["Page 1", "Page 2"]);

  assert.deepEqual(saidOf(pageNamed(store.now, id, "  Refunds,\n and  returns ")), {
    [id]: { name: "Refunds, and returns" },
  });
  assert.deepEqual([pageNamed(store.now, id, " "), pageNamed(store.now, id, "Page 2")], [{}, {}]);
  const long = saidOf(pageNamed(store.now, id, "a".repeat(119) + "😀"))[id].name;
  assert.equal(long, "a".repeat(119), "No longer than a name may be, and with no half of a letter");
  store.edit(pageNamed(store.now, id, "Refunds"));

  // To before the first one, which said nowhere where it is.
  assert.deepEqual(saidOf(pageMoved(store.now, id, 0)), { p1: { at: 2 } });
  store.edit(pageMoved(store.now, id, 0));
  assert.deepEqual(names(store.now), ["Refunds", "Page 1"]);
  assert.deepEqual(
    [pageMoved(store.now, id, 0), pageMoved(store.now, "p1", 5), pageMoved(store.now, "none", 1)],
    [{}, {}, {}],
  );
  store.edit(pageAdded(store.now).patch);
  store.edit(pageMoved(store.now, "p1", 2));
  assert.deepEqual(names(store.now), ["Refunds", "Page 3", "Page 1"]);
  const between = pageMoved(store.now, "p1", 1);
  assert.deepEqual(
    Object.keys(saidOf(between)),
    ["p1"],
    "Between two others it's the only one that's said to be elsewhere",
  );
  store.edit(between);
  assert.deepEqual(names(store.now), ["Refunds", "Page 1", "Page 3"]);
  // Another one that's new isn't called as one is.
  store.edit(pageNamed(store.now, "p1", "Page 4"));
  assert.equal(saidOf(pageAdded(store.now).patch)[pagesOf(store.now).at(-1).id], undefined);
  assert.equal(Object.values(saidOf(pageAdded(store.now).patch))[0].name, "Page 5");
  assert.deepEqual(undone(), files);
});

test("a copy of a page has all that's on it, joined and locked and over one another as there", () => {
  const start = filesOf(
    {
      "board/pages": {
        v: 1,
        pages: { p1: { name: "One", at: 0 }, p2: { name: "Two", at: 1, parent: "p1" }, p3: { name: "Three", at: 1 } },
      },
      "elements/box": { type: "container", x: -20, y: -40, w: 400, h: 200, text: "All" },
      "elements/a": shape(0, { locked: true, later: { kept: 1 } }),
      "elements/b": shape(200, { groups: ["g"] }),
      "elements/c": shape(210, { groups: ["g"] }),
      "elements/ab": { type: "arrow", from: "a", to: "b", label: "then" },
      "elements/other": shape(0, { page: "p2" }),
      "elements/across": { type: "arrow", from: "a", to: "other" },
    },
    ["b", "c", "box"],
  );
  const { store, undone, redone } = alone(kind, Store, start);
  const { id, patch } = pageCopied(store.now, "p1");
  assert.deepEqual(saidOf(patch), { [id]: { name: "One copy", at: 0.5 } });
  assert.ok(store.edit(patch));
  const b = store.now;
  assert.deepEqual(names(b), [["One", ["Two"]], "One copy", "Three"], "What's under it isn't copied");
  const on = (page) =>
    stacked(b)
      .filter((x) => pageOf(b, x) === page)
      .map((x) => b.elements.get(x));
  const said = ({ type, x, text, label, locked, later }) => ({ type, x, text, label, locked, later });
  assert.deepEqual(
    on(id).map(said),
    on("p1")
      .filter((d) => d.to !== "other")
      .map(said),
  );
  const [arrow] = on(id).filter((d) => d.type === "arrow");
  assert.deepEqual([b.elements.get(arrow.from).x, b.elements.get(arrow.to).x], [0, 200]);
  const groups = on(id).flatMap((d) => d.groups ?? []);
  assert.ok(groups.length === 2 && groups[0] === groups[1] && groups[0] !== "g", "A group of its own");
  assert.equal(Object.values(saidOf(pageCopied(b, id).patch))[0].name, "One copy 2");
  const now = JSON.stringify([...store.rows]);
  assert.deepEqual(undone(), start);
  redone();
  assert.equal(JSON.stringify([...store.rows].sort()), JSON.stringify(JSON.parse(now).sort()));

  // One too many for a whiteboard isn't copied in part.
  const many = Object.fromEntries(Array.from({ length: 1600 }, (_, i) => [`elements/n${i}`, shape(i)]));
  const full = alone(kind, Store, filesOf(many));
  assert.equal(full.store.edit(pageCopied(full.store.now, "p1").patch), false);
  assert.match(full.said[0], /up to 3,000 elements/);
  assert.equal(pagesOf(full.store.now).length, 1);
});

test("the pages under one that's deleted come up to where it was, and its elements are kept", () => {
  const page = (at, parent, more) => ({
    name: more?.name ?? `${parent ?? ""}${at}`,
    at,
    ...(parent ? { parent } : {}),
    ...more,
  });
  const start = filesOf({
    "board/pages": {
      pages: {
        a: page(1),
        b: page(2),
        c: page(3),
        b1: page(1, "b"),
        b2: page(2, "b"),
        b3: page(3, "b", { gone: true }),
        x: page(1, "b1"),
      },
    },
    "elements/onb": shape(0, { page: "b" }),
    "elements/onx": shape(0, { page: "x" }),
  });
  const { store, undone } = alone(kind, Store, start);
  assert.deepEqual(names(store.now), ["Page 1", "1", ["2", [["b1", ["b11"]], "b2"]], "3"]);
  store.edit(pageRemoved(store.now, "b"));
  assert.deepEqual(names(store.now), ["Page 1", "1", ["b1", ["b11"]], "b2", "3"]);
  const { pages } = store.rows.get("board/pages");
  assert.deepEqual(pages.b, { name: "2", at: 2, gone: true });
  assert.deepEqual(
    [pages.b1.parent, pages.b2.parent, pages.b3.parent, pages.x.parent],
    [undefined, undefined, "b", "b1"],
  );
  assert.deepEqual(store.rows.get("elements/onb"), shape(0, { page: "b" }));
  assert.deepEqual([pageOf(store.now, "onb"), pageOf(store.now, "onx")], [null, "x"]);
  // The first page is always there.
  assert.deepEqual(pageRemoved(store.now, "p1"), {});
  store.edit(pageRemoved(store.now, "b1"));
  assert.deepEqual(names(store.now), ["Page 1", "1", "b11", "b2", "3"]);
  assert.deepEqual(undone(), start);
  // Whoever was on it is on the one before it.
  const all = pagesOf(boardIn(start));
  const left = (...ids) => all.filter((p) => !ids.includes(p.id));
  assert.deepEqual([pageNext(all, left("b"), "b"), pageNext(all, left("a", "p1"), "a")], ["a", "b"]);
});

test("what's put on another page takes its arrows along, and lets go of what stays", () => {
  const rows = {
    "board/pages": { pages: { p2: { name: "Two", at: 1 } } },
    "elements/box": { type: "container", x: -20, y: -40, w: 160, h: 200, text: "In it" },
    "elements/a": shape(0),
    "elements/b": shape(300),
    "elements/c": shape(600),
    "elements/lock": shape(900, { locked: true }),
    "elements/held": shape(1200),
    "elements/ab": { type: "arrow", from: "a", to: "b", toSide: "left" },
    "elements/bc": { type: "arrow", from: "b", to: "c" },
    "elements/free": { type: "arrow", from: "a", to: [0, 300] },
    "elements/loose": { type: "arrow", from: [20, 20], to: [60, 60] },
    "elements/still": { type: "arrow", from: "held", to: "c", locked: true },
  };
  const start = filesOf(rows);
  const put = (ids, page = "p2") => {
    const { store, undone, files } = alone(kind, Store, start);
    store.edit(pagePut(sceneOf(store.now, "p1"), ids, page));
    const b = store.now;
    const where = Object.fromEntries([...b.elements.keys()].map((id) => [id, pageOf(b, id)]));
    // No arrow is between two pages, where nobody would see it.
    for (const [id, d] of b.elements) for (const e of ends(d)) assert.equal(pageOf(b, e), where[id], `${id} to ${e}`);
    const now = Object.fromEntries(b.elements);
    assert.deepEqual(undone(), files);
    return { where, now, moved: Object.keys(where).filter((id) => where[id] === "p2") };
  };
  // A section with all that's in it, and an arrow that goes nowhere else. One to what stays is there, from where it was.
  const all = put(["box"]);
  assert.deepEqual(all.moved, ["box", "a", "free", "loose"]);
  assert.deepEqual([all.now.ab.from, all.now.ab.to, all.now.ab.toSide], [[100, 40], "b", "left"]);
  assert.deepEqual(put(["a", "b"]).moved, ["a", "b", "ab", "free"]);
  assert.deepEqual(put(["a", "b"]).now.bc.from, [400, 40]);
  // One that's picked itself goes, without what isn't.
  const one = put(["ab"]);
  assert.deepEqual(
    [one.moved, one.now.ab.from, one.now.ab.to, one.now.ab.toSide],
    [["ab"], [100, 40], [300, 40], undefined],
  );
  // What's locked stays, and what that joins.
  assert.deepEqual(put(["lock", "held", "still"]).moved, []);
  // Back on the first page, which an element says nothing of.
  const back = alone(kind, Store, filesOf({ ...rows, "elements/there": shape(0, { page: "p2" }) }));
  back.store.edit(pagePut(sceneOf(back.store.now, "p2"), ["there"], "p1"));
  assert.deepEqual(back.store.rows.get("elements/there"), shape(0));
});

test("two who both make the first page have both of them, whoever takes theirs back", () => {
  for (const app of ["state", "server", "rows"])
    for (let seed = 1; seed <= 60; seed++) {
      const start = filesOf({ "elements/a": shape(0) }, ["a"]);
      const { people, chance, turn, settle } = together(kind, Store, start, app, seed);
      const said = `${app}, ${seed}`;
      const made = people.map(({ store }, i) => {
        const { id, patch } = pageAdded(store.now);
        for (let n = Math.floor(chance() * 6); n > 0; n--) turn();
        store.edit(patch);
        store.edit(pageNamed(store.now, id, `Of ${i}`));
        if (i) store.edit(pageNamed(store.now, "p1", "First"));
        return id;
      });
      for (let n = Math.floor(chance() * 30); n > 0; n--) turn();
      for (const { store } of people)
        assert.ok(
          made.every((id, i) => people[i].store !== store || store.now.pages[id]),
          said,
        );
      settle();
      for (const { store } of people)
        assert.deepEqual(new Set(names(store.now)), new Set(["First", "Of 0", "Of 1"]), said);
      // What the other one put on it keeps a page.
      const [one, other] = people;
      const kept = chance() < 0.5;
      if (kept) other.store.edit({ "elements/e5": { put: shape(9, { page: made[0] }) } });
      settle();
      while (one.store.undoes) one.store.undo();
      settle();
      for (const { store } of people) {
        assert.deepEqual(names(store.now).length, kept ? 3 : 2, said);
        assert.ok(store.now.pages[made[1]], said);
        if (kept) assert.equal(pageOf(store.now, "e5"), made[0], said);
      }
    }
});

// Whatever somebody does with pages and what's on them, by chance.
const act = (store, chance, own = () => true, name = "") => {
  const pick = (list) => list[Math.floor(chance() * list.length)];
  const b = store.now;
  const all = pagesOf(b).map((p) => p.id);
  const mine = all.filter(own);
  const here = pick(all);
  const on = [...b.elements.keys()].filter((id) => pageOf(b, id) === here && own(id));
  const what = chance();
  if (what < 0.12) return store.edit(pageAdded(b).patch);
  if (what < 0.25) return mine.length && store.edit(pageNamed(b, pick(mine), `${name}${Math.floor(chance() * 1e6)}`));
  if (what < 0.4) return mine.length && store.edit(pageMoved(b, pick(mine), Math.floor(chance() * all.length)));
  if (what < 0.45) return store.edit(pageCopied(b, here).patch);
  if (what < 0.52) return mine.length && store.edit(pageRemoved(b, pick(mine)));
  if (what < 0.62)
    return (
      on.length &&
      store.edit(
        pagePut(
          sceneOf(b, here),
          on.filter(() => chance() < 0.6),
          pick(all),
        ),
      )
    );
  if (what < 0.75) {
    const id = `e${name}${Math.floor(chance() * 1e9).toString(36)}`;
    const page = here === "p1" ? {} : { page: here };
    const join = on.filter((id) => b.elements.get(id).type === "shape");
    const data =
      join.length > 1 && chance() < 0.5
        ? { type: "arrow", from: join[0], to: join.at(-1), ...page }
        : shape(Math.floor(chance() * 900), { ...page, ...(chance() < 0.1 ? { locked: true } : {}) });
    return store.edit({ [`elements/${id}`]: { put: data } });
  }
  if (what < 0.8) return on.length && store.edit({ [`elements/${pick(on)}`]: null });
  return what < 0.93 ? store.undo() : store.redo();
};
// What an arrow joins is on one page, always.
const wrong = (b) =>
  [...b.elements].flatMap(([id, d]) => {
    const pages = new Set(ends(d).flatMap((x) => (b.elements.has(x) ? [pageOf(b, x)] : [])));
    return pages.size > 1 ? [id] : [];
  });

test("whatever's done with pages is right, and undone it's the same bytes", () => {
  const rows = {
    "board/pages": {
      pages: { p2: { name: "Two", at: 1 }, p3: { name: "Three", at: 1.5, parent: "p2" }, p4: { at: 2 } },
    },
    "elements/a": shape(0),
    "elements/b": shape(200, { groups: ["g"] }),
    "elements/ab": { type: "arrow", from: "a", to: "b" },
    "elements/c": shape(0, { page: "p3" }),
    "elements/odd": { type: "hologram", spin: 3, page: "p2" },
  };
  // One that has none said yet too.
  const starts = [
    filesOf(rows, ["a", "b"]),
    filesOf({ "elements/a": shape(0), "elements/b": shape(300) }),
    filesOf({}),
  ];
  const made = [];
  for (let seed = 1; seed <= 90; seed++) {
    const start = starts[seed % 3];
    const one = alone(kind, Store, start);
    const chance = numbers(seed);
    for (let i = 0; i < 40; i++) {
      act(one.store, chance);
      const b = one.store.now;
      assert.deepEqual(wrong(b), [], `${seed}, after ${i}`);
      assert.ok(pagesOf(b).some((p) => p.id === "p1"));
    }
    one.redone();
    // What's drawn is what's kept.
    assert.deepEqual(names(boardIn(one.files)), names(one.store.now), String(seed));
    made.push(one.files);
    const last = one.files;
    assert.deepEqual(one.undone(), start, String(seed));
    assert.deepEqual(names(boardIn(one.redone())), names(boardIn(last)), String(seed));
  }
  validate(...made);
});

test("two people change a whiteboard's pages at once, and each one's are as they left them", () => {
  const start = filesOf({
    "board/pages": { pages: { one1: { name: "One's", at: 1 }, two1: { name: "Two's", at: 2 } } },
    "elements/eone1": shape(0, { page: "one1" }),
    "elements/etwo1": shape(0, { page: "two1" }),
  });
  for (const app of ["state", "server", "rows"])
    for (let seed = 1; seed <= 60; seed++) {
      const { people, chance, turn, settle } = together(kind, Store, start, app, seed);
      const said = `${app}, ${seed}`;
      const pages = [new Set(["one1"]), new Set(["two1"])];
      const own = (i) => (id) => pages[i].has(id) || id.startsWith(["eone", "etwo"][i]);
      const left = [{}, {}];
      for (let n = 0; n < 60; n++) {
        const i = chance() < 0.5 ? 0 : 1;
        if (chance() < 0.4) {
          const { store } = people[i];
          const had = new Set(Object.keys(store.now.pages));
          act(store, chance, own(i), ["one", "two"][i]);
          for (const id of Object.keys(store.now.pages)) if (!had.has(id) && id !== "p1") pages[i].add(id);
          left[i] = Object.fromEntries([...pages[i]].map((id) => [id, store.now.pages[id]]));
        } else turn();
      }
      settle();
      for (const [i, { store }] of people.entries()) {
        const { pages: now } = store.now;
        assert.deepEqual(names(store.now), names(people[1 - i].store.now), said);
        for (const [id, page] of Object.entries(left[i])) {
          // Where the others beside it are numbered anew, that's said of it too.
          assert.deepEqual({ ...now[id], at: 0 }, { ...page, at: 0 }, `${said}: ${id}`);
        }
        assert.deepEqual(wrong(store.now), [], said);
      }
    }
});

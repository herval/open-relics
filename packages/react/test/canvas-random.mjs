// Two people who do anything at all to one canvas: one in the editor, the other to its files, taking turns in an order that
// a number decides.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import { readCanvas } from "../dist/canvas.js";
import { boardAt, idIn, idsIn, modelOf, noteAt, ORDERS, rowIn } from "../dist/editor/canvas/codec.js";
import * as edits from "../dist/editor/canvas/edits.js";
import { Store } from "../dist/editor/canvas/store.js";
import { orderIn } from "../dist/editor/rows.js";
import { open as opened } from "./editor-open.mjs";

/** A canvas that's open. */
export const open = (files) => opened("canvas", Store, files);

const schema = JSON.parse(readFileSync(new URL("../../../schemas/canvas.schema.json", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false });
const fits = ajv.compile(schema);
/** What's so of any canvas that was changed here. */
export function sound(files, said = "") {
  const raw = JSON.parse(files["canvas.json"]);
  assert.ok(fits(raw), `${said}${ajv.errorsText(fits.errors)}`);
  const model = readCanvas(files["canvas.json"]);
  for (const { id } of model.screens) assert.equal(typeof files[id], "string", `${said}${id} is a screen and no file`);
  if (raw.boards && raw.order) assert.deepEqual([...new Set(raw.order)], raw.order.filter((id) => raw.boards[id]), `${said}The order names each screen once, and nothing else`);
  return model;
}
const boxes = (rows) => new Map(edits.thingsOf(modelOf(rows)).map(({ path, x, y, w, h, page }) => [path, { x, y, w, h, page }]));
const page = (words) => `<!doctype html>\n<title>${words}</title>\n<h1>${words}</h1>\n`;

/** `listed`: its screens and notes are lists. `alone`: nobody else is there, and all's undone at the end, and done again. */
export function random(seed, { listed, alone } = {}, steps = 40) {
  let n = seed * 7919 + 13;
  const chance = () => (n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = (list) => list[Math.floor(chance() * list.length)];
  const some = (list, most = 3) => list.filter(() => chance() < most / Math.max(most, list.length));
  const px = (most) => Math.round(chance() * most);
  // A place of its own, or only some of one.
  const placed = () => ({ ...(chance() < 0.6 && { x: px(2000) - 500 }), ...(chance() < 0.7 && { y: px(900) - 200 }), ...(chance() < 0.7 && { w: 200 + px(800), h: 200 + px(800) }) });
  let made = 0;
  const ids = Array.from({ length: 5 }, (_, i) => `screens/s${i}.html`);
  const pages = chance() < 0.5 ? undefined : [{ id: "one", name: "One" }, { id: "two", name: "Two", "x-mine": 1 }];
  const on = pages && (() => (chance() < 0.3 ? { page: "two" } : {}));
  const boards = ids.map((file) => [file, { ...placed(), ...on?.(), ...(chance() < 0.5 && { title: file }), theirs: 0 }]);
  // Names that are numbers are in an order of their own.
  const numbered = chance() < 0.3;
  const notes = Array.from({ length: 5 }, (_, i) => [numbered && i !== 2 ? `${(i * 3) % 7}` : `n${i}`, { text: `Note ${i}`, x: px(900), y: px(900), ...on?.(), ...(chance() < 0.4 && { kind: pick(["title1", "rect", "section"]) }), theirs: 0 }]);
  const first = {
    title: "Canvas",
    ...(pages && { pages }),
    ...(listed
      ? { artboards: boards.map(([file, board]) => ({ file, ...board })), annotations: notes.map(([, note]) => note) }
      : { boards: Object.fromEntries(boards), ...(chance() < 0.6 && { order: ids.filter(() => chance() < 0.9) }), notes: Object.fromEntries(notes) }),
    // Which says nothing beside a list.
    ...(listed && chance() < 0.2 && { order: ids.slice(2) }),
    ...(chance() < 0.3 && { launch: { view: "focused", file: pick(ids) } }),
  };
  const start = { "canvas.json": JSON.stringify(first, null, 2) + "\n", "index.html": page("Home"), ...Object.fromEntries(ids.map((id) => [id, page(id)])) };
  const editor = open(start);
  const { live } = editor;
  assert.deepEqual(editor.all(), start, "Nothing's written again for being open");

  const said = { mine: new Map(), theirs: new Map() };
  // What each of them typed in a note, or in what a screen is called: mine after what's there, and theirs before it.
  const typed = new Map();
  const type = (path, field, word) => typed.set(word, { path, field });
  const textOf = (path, field) => rowIn(live.rows, path)[field] ?? "";
  // What the notes say that the other one put there.
  const notedBy = new Set();
  const isSaid = (text) => modelOf(live.rows).annotations.some(({ data }) => new RegExp(`${text}(?!\\d)`).test(data.text));
  const gone = (paths) => {
    for (const path of paths) said.mine.delete(path), said.theirs.delete(path);
    for (const [word, { path }] of typed) if (paths.includes(path)) typed.delete(word);
    for (const text of notedBy) if (!isSaid(text)) notedBy.delete(text);
  };
  // A note whose name is a number may have got another one, as it's under another now.
  const named = (changes, was, places) => {
    for (const [path, change] of Object.entries(changes)) {
      if (change !== null || !path.startsWith(noteAt(""))) continue;
      const [to] = Object.entries(changes).find(([to, change]) => change?.put && !was.has(to) && change.put === was.get(path)) ?? [];
      if (!to) continue;
      for (const all of [...Object.values(said), places]) if (all.has(path)) all.set(to, all.get(path)), all.delete(path);
      for (const one of typed.values()) if (one.path === path) one.path = to;
    }
  };
  let turn = 0;
  // All but these are where they were.
  const others = (was, but) => {
    for (const [path, box] of boxes(live.rows)) if (was.has(path) && !but.includes(path)) assert.deepEqual(box, was.get(path), `${path} stays where it is`);
  };
  const mine = () => {
    const { rows } = live;
    const model = modelOf(rows);
    const things = edits.thingsOf(model);
    const here = pick(model.pages).id;
    const those = some(things.filter(({ page }) => page === here)).map(({ path }) => path);
    const [path] = those;
    const was = boxes(rows);
    const files = Object.keys(editor.all());
    const { edit } = editor;
    const editing = (changes) => (named(changes, rows, was), edit(changes));
    const does = [
      function move() {
        const to = new Map(those.map((path) => [path, { x: px(2000) - 500, y: px(900) }]));
        assert.ok(editor.edit(edits.placed(rows, to)));
        const now = boxes(live.rows);
        for (const [path, box] of to) assert.deepEqual({ ...now.get(path) }, { ...was.get(path), ...box });
        others(was, those);
      },
      function size() {
        if (path === undefined) return;
        editor.edit(edits.placed(rows, new Map([[path, { w: 5 + px(600), h: 5 + px(600) }]])));
        others(was, [path]);
      },
      function row() {
        editor.edit(edits.inRow(rows, those));
        others(was, those);
      },
      function field() {
        turn++;
        editor.edit(edits.change(rows, those, { mine: turn, bold: chance() < 0.5 || undefined }));
        for (const path of those) said.mine.set(path, turn);
        others(was, []);
      },
      function add() {
        const { path, changes } = edits.addNote(rows, here, { ...edits.NEW[pick(["sticky", "title1", "rect", "section"])], text: `Mine ${++made}`, x: px(900), y: px(900) });
        editing(changes);
        assert.equal(boxes(live.rows).get(path).page, here);
        others(was, [path]);
      },
      function screen() {
        const beside = pick(model.screens.filter(({ page }) => page === here));
        const name = edits.freeName(`Mine ${++made}`, []);
        const file = edits.fileFor(name, beside?.id, files);
        const box = edits.nextPlace(model, here, { w: 390, h: 844 });
        editor.edit(edits.addScreen(rows, { file, name, page: here, box, after: beside?.id, html: edits.blankScreen(name, 844, beside && live.rows.get(beside.id)) }));
        assert.deepEqual(boxes(live.rows).get(boardAt(file)), { ...box, page: here });
        others(was, [boardAt(file)]);
      },
      function copy() {
        const to = pick(model.pages).id;
        const { changes, made } = edits.pasted(rows, edits.taken(rows, those), to, files);
        editing(changes);
        assert.equal(made.length, those.length);
        const now = boxes(live.rows);
        made.forEach((path) => assert.equal(now.get(path).page, to));
        others(was, made);
      },
      function remove() {
        editor.edit(edits.removed(rows, those));
        for (const path of those) assert.ok(!live.rows.has(path) && !live.rows.has(idIn(path, "boards") ?? ""));
        gone(those);
        others(was, those);
      },
      function order() {
        const one = pick(model.screens);
        if (one) editor.edit(edits.nudged(rows, one.id, pick([1, -1])));
        others(was, []);
      },
      function stack() {
        const top = chance() < 0.5;
        const { changes, made } = edits.stacked(rows, those, top);
        editing(changes);
        others(was, []);
        assert.deepEqual(edits.stacked(live.rows, made, top).changes, {}, "They're there");
      },
      function pages() {
        const what = pick(["add", "name", "move", "to", "remove"]);
        if (what === "add") editor.edit(edits.addPage(rows).changes);
        else if (what === "name") editor.edit(edits.namePage(rows, here, `Page of mine ${++made}`));
        else if (what === "move") editor.edit(edits.movePage(rows, here, pick([1, -1])));
        else if (what === "to") {
          const to = pick(model.pages).id;
          editor.edit(edits.toPage(rows, those, to));
          for (const path of those) assert.equal(boxes(live.rows).get(path).page, to);
          return others(was, those);
        } else if (model.pages.length > 1) {
          const with_ = things.filter(({ page }) => page === here).map(({ path }) => path);
          editor.edit(edits.removePage(rows, here));
          gone(with_);
          for (const path of with_) assert.ok(!live.rows.has(path));
        }
        others(was, []);
      },
      function words() {
        if (path === undefined) return;
        const field = path.startsWith("canvas.json/notes/") ? "text" : "title";
        const word = ` m${++made}.`;
        editor.edit(edits.change(rows, [path], { [field]: `${textOf(path, field)}${word}` }));
        type(path, field, word);
      },
      function html() {
        const one = pick(model.screens);
        if (one) editor.edit({ [one.id]: { put: `${live.rows.get(one.id)}<p>Mine ${++made}</p>\n` } }, "typing");
      },
      function head() {
        editor.edit(chance() < 0.5 ? edits.entitled(`Mine ${++made}`) : edits.opensAt(rows, pick([null, ...model.screens.map(({ id }) => id)])));
        others(was, []);
      },
    ];
    pick(does)();
  };
  const theirs = () => {
    const files = { ...editor.all() };
    const raw = JSON.parse(files["canvas.json"]);
    const changed = {};
    const screens = listed ? raw.artboards : Object.entries(raw.boards);
    const at = Math.floor(chance() * screens.length);
    const [file, board] = !screens.length ? [] : listed ? [screens[at].file, screens[at]] : screens[at];
    const all = listed ? raw.annotations : Object.entries(raw.notes);
    const nth = Math.floor(chance() * all.length);
    const [id, note] = !all.length ? [] : listed ? [undefined, all[nth]] : all[nth];
    const does = [
      function move() {
        if (board) Object.assign(board, { x: px(900), y: px(900) });
      },
      function field() {
        if (!board) return;
        board.theirs = ++turn;
        said.theirs.set(boardAt(file), turn);
      },
      function noted() {
        // A list's have no names to say which one it is.
        if (!note || listed) return;
        note.theirs = ++turn;
        said.theirs.set(noteAt(id), turn);
      },
      function words() {
        const [row, path, field] = chance() < 0.5 ? [board, board && boardAt(file), "title"] : [listed ? undefined : note, note && noteAt(id), "text"];
        if (!row) return;
        const word = `t${++made}. `;
        row[field] = `${word}${row[field] ?? ""}`;
        type(path, field, word);
      },
      function add() {
        const name = `screens/t${++made}.html`;
        changed[name] = page(name);
        if (listed) raw.artboards.splice(px(raw.artboards.length), 0, { file: name, w: 300, h: 300 });
        else {
          raw.boards[name] = { w: 300, h: 300 };
          if (raw.order && chance() < 0.7) raw.order.splice(px(raw.order.length), 0, name);
        }
      },
      function addNote() {
        const text = `Theirs ${++made}`;
        const at = px(all.length);
        if (listed) raw.annotations.splice(at, 0, { text, x: px(900), y: px(900) });
        else raw.notes[`t${made}`] = { text, x: px(900), y: px(900) };
        notedBy.add(text);
      },
      function remove() {
        if (!board) return;
        gone([boardAt(file)]);
        changed[file] = undefined;
        if (listed) raw.artboards.splice(at, 1);
        else delete raw.boards[file];
        if (raw.order) raw.order = raw.order.filter((name) => name !== file);
        if (raw.launch?.file === file) delete raw.launch;
      },
      function order() {
        const list = listed ? raw.artboards : raw.order;
        if (list?.length) list.splice(px(list.length - 1), 0, ...list.splice(px(list.length - 1), 1));
      },
      function name() {
        raw.title = `Theirs ${++made}`;
      },
      function pages() {
        raw.pages = [...(raw.pages ?? []), { id: `t${++made}`, name: `Theirs ${made}` }];
      },
    ];
    pick(does)();
    editor.theirs(chance() < 0.5 ? JSON.stringify(raw) : JSON.stringify(raw, null, 2) + "\n", changed);
  };
  const check = (what) => {
    const files = editor.all();
    const { raw: _, annotations, ...model } = sound(files, `${what}: `);
    const { raw: __, annotations: noted, ...rows } = modelOf(live.rows);
    assert.deepEqual(model, rows, `${what}: The file has its screens as they are`);
    assert.deepEqual(annotations.map(({ id: _, ...note }) => note), noted.map(({ id: _, ...note }) => note), `${what}: and its notes`);
    for (const [at, part] of ORDERS) assert.deepEqual([...orderIn(live.rows, at)].sort(), idsIn(live.rows, part).sort());
    for (const text of notedBy) assert.ok(isSaid(text), `${what}: "${text}" is there still`);
    for (const [word, { path, field }] of typed) assert.ok(textOf(path, field).includes(word), `${what}: "${word}" is in the ${field} of ${path}: ${textOf(path, field)}`);
    for (const [who, all] of Object.entries(said)) for (const [path, value] of all) assert.equal(rowIn(live.rows, path)[who], value, `${what}: ${who} in ${path}`);
  };
  const same = (files) => Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
  for (let i = 0; i < steps; i++) {
    const what = chance();
    if (alone || what < 0.6) mine();
    else if (what < 0.8) theirs();
    else {
      // What was undone isn't there any more, and may be there again.
      const back = chance() < 0.6;
      if (back) live.undo();
      else live.redo();
      editor.hear();
      // One that was taken out is again.
      if (!back) gone([]);
      said.mine.clear();
      for (const part of ["boards", "notes"])
        for (const id of idsIn(live.rows, part)) {
          const path = part === "boards" ? boardAt(id) : noteAt(id);
          if (rowIn(live.rows, path).mine) said.mine.set(path, rowIn(live.rows, path).mine);
        }
      for (const path of [...said.theirs.keys()]) if (!live.rows.has(path)) said.theirs.delete(path);
      for (const [word, { path, field }] of typed) if (!live.rows.has(path) || (word.startsWith(" m") && !textOf(path, field).includes(word))) typed.delete(word);
    }
    check(`Step ${i}`);
  }
  assert.deepEqual(editor.said, []);
  if (!alone) return;
  const end = editor.all();
  let back = 0;
  while (live.undoes) live.undo(), back++;
  editor.hear();
  assert.deepEqual(same(editor.all()), same(start), "All undone, it's as it was");
  for (; back; back--) live.redo();
  editor.hear();
  assert.deepEqual(JSON.parse(editor.now()), JSON.parse(end["canvas.json"]), "And all done again");
}

// The agent skills in skills/: that agents can load each one, and that the package each one shows is valid.
//   npm test

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { preview, rowsOf } from "./dash-preview.mjs";
import { SKILLS, example, shown, stale } from "./skills.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = mkdtempSync(join(tmpdir(), "open-relics-skills-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

test("each type the validator knows has a skill", () => {
  const list = /const MARKERS = \[([\s\S]*?)\n\];/.exec(readFileSync(join(root, "scripts/validate.mjs"), "utf8"))[1];
  const types = [...list.matchAll(/\["[^"]+", "([^"]+)"\]/g)].map((m) => (m[1] === "model" ? "3d-model" : m[1]));
  assert.ok(types.length >= 10);
  assert.deepEqual(Object.keys(SKILLS).sort(), [...types, "page", "live-block"].sort());
  const folders = readdirSync(join(root, "skills"), { withFileTypes: true }).filter((f) => f.isDirectory()).map((f) => f.name);
  assert.deepEqual(folders.sort(), Object.keys(SKILLS).map((type) => `open-relics-${type}`).sort());
});

test("their copies of the schemas, the scripts and the shared part are in step", () => {
  const { write, remove } = stale();
  assert.deepEqual([...write, ...remove], [], "node scripts/skills.mjs writes them again");
});

test("the scripts do their work through a linked folder, as an installer leaves a skill", () => {
  const link = join(tmp, "linked"), folder = join(root, "scripts");
  symlinkSync(folder, link, "junction");
  const run = (at, script) => spawnSync(process.execPath, [join(at, script), ...(script === "skills.mjs" ? ["--check"] : [])], { encoding: "utf8", timeout: 20000 });
  // Those that are also imported, so they ask whether they're what was run. Not this file, which would run itself.
  const scripts = readdirSync(folder).filter((f) => /^[\w-]+\.mjs$/.test(f) && readFileSync(join(folder, f), "utf8").includes("import.meta.url === pathToFileURL("));
  assert.ok(scripts.length >= 8);
  for (const script of scripts) {
    const straight = run(folder, script), linked = run(link, script);
    assert.ok(straight.stdout + straight.stderr, script);
    assert.deepEqual([linked.status, linked.stdout, linked.stderr], [straight.status, straight.stdout, straight.stderr], script);
  }
});

test("a dashboard's preview has a file's rows as a host gives them", () => {
  assert.deepEqual(rowsOf('\uFEFFday,"class, or all",seats\r\nSat,"Bread ""A""\nand B",12\r\nSun,,0\r\n,,\r\n'), {
    columns: ["day", "class, or all", "seats"],
    rows: [{ day: "Sat", "class, or all": 'Bread "A"\nand B', seats: "12" }, { day: "Sun", "class, or all": null, seats: "0" }],
  });
  assert.deepEqual(rowsOf("day;seats\nSat;1,5\n").rows, [{ day: "Sat", seats: "1,5" }]);
  assert.deepEqual(rowsOf("day\tseats, all\nSat\t3", "\t").rows, [{ day: "Sat", "seats, all": "3" }]);
});

test("a dashboard's preview has the package's own files and rows someone gives it, and no others", () => {
  const dir = join(tmp, "preview"), write = (path, text) => writeFileSync(join(tmp, path), text);
  mkdirSync(join(dir, "data"), { recursive: true });
  const says = (path) => write("preview/dashboard.json", JSON.stringify({ title: "Two", layout: "html", datasets: { own: { source: { kind: "file", path } }, asked: { source: { kind: "query", source: "postgres", lang: "sql", text: "select 1" } } } }));
  write("preview/index.html", '<!doctype html><html><head lang="en"><title>Two</title></head><body></body></html>');
  write("preview/data/own.csv", "word\n</script><b>\n");
  write("secret.csv", "word\nsecret\n");
  says("data/own.csv");
  const alone = preview(dir), given = preview(dir, { asked: join(tmp, "secret.csv") });
  assert.deepEqual([alone.bare, given.bare], [["asked"], []]);
  assert.match(given.page, /secret/);
  // What a file says can't end the script it's in.
  assert.equal(alone.page.match(/<\/script>/g).length, 1);
  assert.match(alone.page, /^<!doctype html><html><head lang="en"><meta charset="utf-8">/);
  assert.throws(() => preview(dir, { other: join(tmp, "secret.csv") }), /no dataset "other"/);
  says("../secret.csv");
  assert.throws(() => preview(dir), /isn't in the package/);
});

for (const type of Object.keys(SKILLS)) {
  const name = `open-relics-${type}`, skill = join(root, "skills", name), text = readFileSync(join(skill, "SKILL.md"), "utf8");

  // agentskills.io/specification
  test(`${name} is one an agent can load`, () => {
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text)[1];
    const fields = Object.fromEntries(front.split("\n").map((line) => /^([a-z-]+): (.+)$/.exec(line).slice(1)));
    for (const k of Object.keys(fields)) assert.ok(["name", "description", "license", "compatibility"].includes(k), k);
    assert.equal(fields.name, name);
    assert.match(name, /^(?!.*--)[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/);
    assert.ok(fields.description.length <= 1024, `${fields.description.length} characters: 1,024 at most`);
    assert.ok((fields.compatibility || "").length <= 500);
    // Values with no quotes: these would end them, or start a comment.
    for (const v of Object.values(fields)) assert.ok(!/: | #|^[\s"'[{>|*&!%@`]/.test(v), v);
    assert.ok(text.split("\n").length < 500);
  });

  test(`${name} names files it has, and its JSON parses`, () => {
    const files = [...text.matchAll(/\]\((?!https?:)([^)#\s]+)\)/g)].map((m) => m[1]).filter((p) => /^(references|scripts|assets)\//.test(p));
    for (const [, p] of text.matchAll(/^node (scripts\/[\w-]+\.mjs)/gm)) files.push(p);
    for (const p of files) assert.ok(existsSync(join(skill, p)), p);
    for (const [, body] of text.matchAll(/^```json\n([\s\S]*?)\n```$/gm)) JSON.parse(body);
  });

  test(`what ${name} shows is valid`, () => {
    const dirs = shown(type).map((_, i) => join(tmp, `${type}-${i}`));
    assert.ok(dirs.length);
    dirs.forEach((dir, i) => assert.ok(example(type, dir, i).length));
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(root, "scripts/validate.mjs"), ...dirs], { encoding: "utf8" });
    const said = stdout + stderr;
    assert.equal(status, 0, said);
    assert.doesNotMatch(said, /kept, unknown/);
  });
}

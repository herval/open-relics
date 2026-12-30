#!/usr/bin/env node
// Keeps the agent skills in skills/ in step with the rest of the repository. An installed skill is one folder, so each
// has copies of the schemas and scripts it names, and of the part they all end with (skills/every-package.md).
//
//   node scripts/skills.mjs           writes the copies
//   node scripts/skills.mjs --check   writes nothing: says which aren't what they're copies of

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = (...path) => readFileSync(join(root, ...path), "utf8");

// The schemas of each type's files. relic.json's and those they refer to come along.
export const SKILLS = {
  doc: ["doc"],
  page: ["rows"],
  canvas: ["canvas"],
  slides: ["deck"],
  sheet: ["sheet", "sheet-row"],
  whiteboard: ["board", "rows"],
  dashboard: ["dashboard"],
  "live-block": ["live-state"],
  quiz: ["quiz"],
  motion: ["motion"],
  "design-system": ["design-system"],
  "3d-model": ["model"],
};
const SCRIPTS = { dashboard: ["dash-preview.mjs"], "design-system": ["tokens-css.mjs", "agents-md.mjs"] };
// What each says to run on a package that's written, so that it's whole.
const FINISH = { "design-system": [["tokens-css.mjs"], ["agents-md.mjs"]], "3d-model": [["model-build.mjs", "--viewer"], ["model-stress.mjs"]] };
const PART = /(<!-- every package -->\n)[\s\S]*?(<!-- \/every package -->)/;

/** What each copy should be, by its path in skills/. */
export function copies() {
  const out = {}, shared = from("skills", "every-package.md").trim();
  for (const [type, schemas] of Object.entries(SKILLS)) {
    const skill = `open-relics-${type}`, taken = new Set();
    const take = (name) => {
      if (taken.has(name)) return;
      taken.add(name);
      const text = (out[`${skill}/references/${name}.schema.json`] = from("schemas", `${name}.schema.json`));
      for (const [, other] of text.matchAll(/"\$ref":\s*"([\w-]+)\.schema\.json/g)) take(other);
    };
    ["relic", ...schemas].forEach(take);
    for (const s of SCRIPTS[type] || []) out[`${skill}/scripts/${s}`] = from("scripts", s);
    const text = from("skills", skill, "SKILL.md");
    if (!PART.test(text)) throw new Error(`skills/${skill}/SKILL.md has no <!-- every package --> … <!-- /every package --> to fill`);
    out[`${skill}/SKILL.md`] = text.replace(PART, (_, open, close) => `${open}\n${shared}\n\n${close}`);
  }
  return out;
}

/** The copies that aren't what they should be, and files beside them that are copies of nothing. */
export function stale() {
  const due = copies(), is = (p) => (existsSync(join(root, "skills", p)) ? from("skills", p) : null);
  const left = Object.keys(SKILLS).flatMap((type) => ["references", "scripts"].flatMap((folder) => {
    const at = `open-relics-${type}/${folder}`;
    return existsSync(join(root, "skills", at)) ? readdirSync(join(root, "skills", at)).map((f) => `${at}/${f}`).filter((p) => !(p in due)) : [];
  }));
  return { write: Object.keys(due).filter((p) => is(p) !== due[p]), remove: left, due };
}

/** The packages a skill shows, each under a heading "A small …": their files, [path, body]. */
export function shown(type) {
  const text = from("skills", `open-relics-${type}`, "SKILL.md");
  // Each file is a line with its path, then a fenced block.
  return text.slice(0, text.indexOf("<!-- every package -->")).split(/^## A small [^\n]*\n/m).slice(1).map((small) => [...small.matchAll(/^`([^`\n]+)`:\n\n(`{3,})[^\n]*\n([\s\S]*?)\n\2$/gm)].map((m) => [m[1], m[3]]));
}

/** Writes into dir the first package a skill shows, or another, and does with it what the skill says to. Gives its paths. */
export function example(type, dir, which = 0) {
  const skill = join(root, "skills", `open-relics-${type}`), files = shown(type)[which];
  for (const [path, body] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), `${body}\n`);
  }
  if (existsSync(join(skill, "assets"))) cpSync(join(skill, "assets"), dir, { recursive: true });
  for (const [tool, ...how] of FINISH[type] || []) {
    const r = spawnSync(process.execPath, [join(SCRIPTS[type]?.includes(tool) ? skill : root, "scripts", tool), dir, ...how], { encoding: "utf8" });
    if (r.status) throw new Error(`${tool}: ${r.stdout}${r.stderr}`);
  }
  return files.map((f) => f[0]);
}

if (existsSync(process.argv[1] || "") && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { write, remove, due } = stale(), check = process.argv.includes("--check");
  for (const p of write) {
    if (check) { console.log(`✗ skills/${p} isn't what it's a copy of`); continue; }
    mkdirSync(dirname(join(root, "skills", p)), { recursive: true });
    writeFileSync(join(root, "skills", p), due[p]);
    console.log(`wrote skills/${p}`);
  }
  for (const p of remove) {
    if (!check) rmSync(join(root, "skills", p));
    console.log(check ? `✗ skills/${p} is a copy of nothing` : `removed skills/${p}`);
  }
  if (!write.length && !remove.length) console.log(`✓ ${Object.keys(SKILLS).length} skills are in step`);
  else if (check) { console.log("node scripts/skills.mjs writes them again"); process.exit(1); }
}

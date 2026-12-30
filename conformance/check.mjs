// Holds what a host makes of each package here against what the case's expect.json says it has to come to.
// README.md says what a host is asked, and what each field of an expect.json means.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { looker } from "./picture.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const isObj = (value) => !!value && typeof value === "object" && !Array.isArray(value);
export const levels = ["Reader", "Editor", "Host"];

/** Every file of a folder, by its path in it. */
export function filesOf(folder) {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile());
  const paths = files.map((one) => join(one.parentPath, one.name).slice(folder.length + 1).split("\\").join("/"));
  return Object.fromEntries(paths.sort().map((path) => [path, readFileSync(join(folder, path))]));
}
/** A folder with these files, among the system's temporary ones. The same files have the same one, so runs don't pile up. */
export function folderOf(files) {
  const all = Object.entries(files);
  const hash = createHash("sha256");
  for (const [path, body] of all) hash.update(`${path}\0${Buffer.byteLength(body)}\0`).update(body);
  const folder = join(tmpdir(), "open-relics", hash.digest("hex").slice(0, 24));
  for (const [path, body] of all) {
    const [to, spare] = [join(folder, path), `${folder}.${process.pid}`];
    if (existsSync(to) && statSync(to).size === Buffer.byteLength(body)) continue;
    mkdirSync(dirname(to), { recursive: true });
    // Put there whole, since another run may be at the same folder.
    writeFileSync(spare, body);
    renameSync(spare, to);
  }
  return folder;
}

/** The cases, as { name, folder, expect }[]: `folder` has the package. */
export async function cases() {
  const at = join(here, "design-system");
  const names = readdirSync(at).filter((name) => existsSync(join(at, name, "expect.json"))).sort();
  return Promise.all(
    names.map(async (name) => {
      const expect = JSON.parse(readFileSync(join(at, name, "expect.json"), "utf8"));
      const own = join(at, name, "package");
      if (expect.package) return { name, expect, folder: join(here, "..", expect.package) };
      if (existsSync(own)) return { name, expect, folder: own };
      const { files, expect: more } = await import(join(at, name, "make.mjs"));
      return { name, expect: { ...expect, ...more }, folder: folderOf(files) };
    }),
  );
}

/** The themes a case has looks for. Each has those of the first, where it says no other. */
const themed = ({ looks = {} }) =>
  Object.entries(looks).map(([theme, own], i, [[, first]]) => [theme, i ? { ...first, ...own } : own]);

// What went wrong, in one line. "" is nothing.
const line = (all) => all.slice(0, 4).join("; ") + (all.length > 4 ? `; ${all.length - 4} more` : "");
const show = (value) => JSON.stringify(value) ?? "nothing";

// ---------- read: what a host makes of a package, as plain facts ----------

// Only the fields that the case names. "" and 0 are none.
function differs(is, due) {
  if (Array.isArray(due)) return !Array.isArray(is) || is.length !== due.length || due.some((one, i) => differs(is[i], one));
  if (isObj(due)) return !isObj(is) || Object.keys(due).some((key) => differs(is[key], due[key]));
  return (is || null) !== (due || null);
}
const facts = ["title", "themes", "components", "pictures"];
// A token goes by its path or by its name in CSS.
const bare = (text) => ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

async function read(host, { folder, expect }) {
  const is = await host.read(folder);
  const wrong = {};
  for (const key of facts)
    if (key in expect && differs(is[key], expect[key])) wrong[key] = `${show(is[key])}, not ${show(expect[key])}`;
  if (expect.problems) {
    const { problems = [] } = is;
    const [said, due] = [problems.map(bare), expect.problems.map(bare)];
    // That there's no tokens.css may be said, and a host that writes one has no need to.
    const may = existsSync(join(folder, "tokens.css")) ? due : [...due, bare("tokens.css")];
    const unsaid = expect.problems.filter((_, i) => !said.some((problem) => problem.includes(due[i])));
    const untrue = problems.filter((_, i) => !may.some((name) => said[i].includes(name)));
    wrong.problems = line([...unsaid.map((name) => `it doesn't name ${name}`), ...untrue.map((problem) => `it finds ${show(problem)}`)]);
  }
  return wrong;
}

// ---------- open: what a host draws ----------

// Runs in each frame of a page. An element to look at has the class "check", and its name is the class after that, since a
// class is what a host keeps when it draws with no frame. It's held against a twin beside it that says the same in plain
// CSS, so a host may write a color or a length any way that comes to it. Answers what's wrong by name, "" for nothing.
function inFrame({ looks, scripts }) {
  const marked = [], roots = [document];
  for (const root of roots)
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) roots.push(el.shadowRoot);
      if (el.classList.contains("check")) marked.push(el);
    }
  const probe = document.createElement("i");
  document.documentElement.append(probe);
  // Every color in the same numbers, which are past 0 and 1 for one that sRGB hasn't got.
  const plain = (says) =>
    says.replace(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/g, (color) => {
      probe.style.color = `color(from ${color} srgb r g b / alpha)`;
      const { color: out } = getComputedStyle(probe);
      return out.includes("/") ? out : out.replace(")", " / 1)");
    });
  const parts = (says) => plain(says).split(/(-?\d*\.?\d+(?:e[-+]?\d+)?)/);
  const same = (a, b) => {
    const [one, other] = [parts(a), parts(b)];
    const near = (x, y) => Math.abs(x - y) <= Math.max(0.003, Math.abs(y) * 0.001);
    return one.length === other.length && one.every((part, i) => part === other[i] || (i % 2 === 1 && near(part, other[i])));
  };
  function wrong(el, says) {
    const twin = el.cloneNode(false);
    twin.classList.remove("check");
    const due = document.createElement("i").style;
    due.cssText = says;
    if (!due.length) return `the case's own CSS can't be read: ${says}`;
    for (const name of due) twin.style.setProperty(name, due.getPropertyValue(name), "important");
    el.after(twin);
    const [is, has] = [getComputedStyle(el), getComputedStyle(twin)];
    const off = [...due].find((name) => !same(is.getPropertyValue(name), has.getPropertyValue(name)));
    const said = off ? `${off} is ${is.getPropertyValue(off)}, not ${has.getPropertyValue(off)}` : "";
    twin.remove();
    return said;
  }
  const found = {};
  for (const el of marked) {
    const all = [...el.classList], name = all[all.indexOf("check") + 1];
    if (Object.hasOwn(looks, name)) found[name] ||= wrong(el, looks[name]);
    // One that a script of the package has tried says how it went.
    if (scripts.includes(name) && /^(?:pass|fail)$/.test(all.at(-1)))
      found[name] ||= all.at(-1) === "pass" ? "" : el.textContent.replace(/^.*?: /, "");
  }
  probe.remove();
  // A stylesheet, and anything else that isn't shown, would give its words here as well.
  const shown = roots.flatMap((root) => (root === document ? [document.body] : [...root.children])).filter((el) => el?.checkVisibility());
  return { found, words: shown.map((el) => el.innerText).join("\n") };
}

// Unfolds what's folded, and goes one screen further in whatever scrolls: a host may draw a part only when somebody comes to
// it. Answers whether it got any further.
function onward() {
  for (const el of document.querySelectorAll("details")) el.open = true;
  return [...document.querySelectorAll("*")].filter((el) => {
    if (el !== document.scrollingElement && !/auto|scroll/.test(getComputedStyle(el).overflowY)) return false;
    const was = el.scrollTop;
    el.scrollTop += el.clientHeight;
    return el.scrollTop > was;
  }).length > 0;
}

const flat = (text) => text.replace(/\s+/g, " ").toLowerCase();

/**
 * What's wrong with a page, once it's all there and stays so, or once it has had its time: some seconds at its end.
 * `stray`: scripts that needn't run. What one that does run finds has to be right. `pictured`: looks at a picture of it.
 */
async function seen(page, { looks = {}, runs = [], stray = [], words = [], names = [] }, pictured) {
  const found = {};
  let [unsaid, unnamed, steady] = [words, names, 0];
  const least = Date.now() + (stray.length ? 2500 : 0);
  for (let turn = 1, until = Date.now() + 6000; ; turn++, await page.waitForTimeout(150)) {
    const now = {};
    for (const frame of page.frames()) {
      const one = await frame.evaluate(inFrame, { looks, scripts: [...runs, ...stray] }).catch(() => undefined);
      if (!one) continue;
      for (const [name, wrong] of Object.entries(one.found)) now[name] ||= wrong;
      const [said, named] = [flat(one.words), bare(one.words)];
      unsaid = unsaid.filter((word) => !said.includes(flat(word)));
      unnamed = unnamed.filter((name) => !named.includes(bare(name)));
    }
    Object.assign(found, now);
    const off = [...Object.keys(looks), ...runs].filter((name) => found[name] !== "");
    const undrawn = Object.entries((await pictured?.()) ?? {}).filter(([, wrong]) => wrong);
    steady = off.length + unsaid.length + unnamed.length + undrawn.length ? 0 : steady + 1;
    if ((steady >= 3 && Date.now() > least) || Date.now() > until) {
      const said = (name) => `${name}: ${found[name] ?? "it isn't there"}`;
      return {
        looks: line(off.filter((name) => name in looks).map(said)),
        runs: Object.fromEntries(off.filter((name) => runs.includes(name)).map((name) => [name, found[name] ?? "it isn't there"])),
        sandbox: line(stray.filter((name) => found[name]).map(said)),
        words: line(unsaid.map((word) => `it doesn't say "${word}"`)),
        names: line(unnamed.map((name) => `it doesn't name ${name}`)),
        drawn: line(undrawn.map(([name, wrong]) => `${name}: ${wrong}`)),
      };
    }
    // A screen has the time of three looks, to draw what's on it. What's in a picture is all on the first.
    if (turn % 3 || pictured) continue;
    const further = await Promise.all(page.frames().map((frame) => frame.evaluate(onward).catch(() => false)));
    if (further.some(Boolean) && turn < 200) until = Date.now() + 6000;
  }
}

/** Goes to what a host answered, an address or a whole page. */
async function visit(browser, { url, html }, theme, wanted) {
  const { drawn, absent } = wanted;
  const colorScheme = /dark/i.test(theme) ? "dark" : "light";
  const context = await browser.newContext({ viewport: { width: 1200, height: drawn ? 1000 : 4000 }, colorScheme });
  // Something of the host's own, which no preview may read.
  await context.addInitScript(() => {
    try {
      if (self !== top) return;
      localStorage.setItem("host", "kept");
      document.cookie = "host=kept";
    } catch {
      /* A page with no address has neither. */
    }
  });
  try {
    const page = await context.newPage();
    // A page that's given whole gets an address, since a sandboxed frame needs one round it.
    const at = "http://host.test/";
    if (html !== undefined) await page.route(at, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }));
    // The address that's in the packages: what's at it is somebody else's, and nothing is.
    const strays = {};
    page.on("request", (request) => request.url().includes("open-relics.invalid") && (strays[request.url()] = "it's asked for, on the web"));
    await page.goto(url ?? at);
    if (!drawn) return await seen(page, wanted);
    const look = await looker(context);
    return await seen(page, wanted, async () => ({ ...(await look(page, { drawn, absent })), ...strays }));
  } finally {
    await context.close();
  }
}

/** The themes to open a case in, and what to look at in each. The words are the same in all of them. */
function visits(expect) {
  const { words, names, runs, never, drawn, absent } = expect;
  // Those with no markup of their own have a picture in place of looks.
  if (drawn) return Object.keys(drawn).map((theme) => ({ theme, drawn: drawn[theme], absent }));
  const all = themed(expect);
  if (!all.length && (words || names || runs)) all.push([expect.themes?.[0] ?? "light", undefined]);
  return all.map(([theme, looks], i) => ({ theme, looks, runs, ...(!i && { words, names, never }) }));
}
async function open(host, { folder, expect, claims }, browser) {
  const all = visits(expect).map(async ({ theme, looks, words, names, never, drawn, absent, runs = [] }) => {
    // A Reader needn't run anything. One that does is held to the sandbox too.
    const isHost = claims.includes("Host"), stray = never && [...never, ...(isHost ? [] : runs)];
    const off = await visit(browser, await host.open(folder, theme), theme, { looks, words, names, stray, drawn, absent, runs: isHost ? runs : [] });
    const ran = Object.entries(off.runs).map(([name, why]) => [`${name} in ${theme}`, why]);
    const { words: unsaid, names: unnamed, sandbox } = off;
    return { [`looks in ${theme}`]: off.looks, [`drawn in ${theme}`]: off.drawn, ...Object.fromEntries(ran), ...(words && { words: unsaid }), ...(names && { names: unnamed }), ...(never && { sandbox }) };
  });
  return Object.assign({}, ...(await Promise.all(all)));
}

// ---------- write: the package once a host has taken it in, or changed it ----------

/** What two JSON values don't have the same, as paths. */
function changed(was, is, path = []) {
  if (isObj(was) && isObj(is))
    return [...new Set([...Object.keys(was), ...Object.keys(is)])].flatMap((key) => changed(was[key], is[key], [...path, key]));
  if (Array.isArray(was) && Array.isArray(is) && was.length === is.length)
    return was.flatMap((one, i) => changed(one, is[i], [...path, String(i)]));
  return JSON.stringify(was) === JSON.stringify(is) ? [] : [path];
}
function json(body) {
  try {
    return JSON.parse(Buffer.from(body).toString("utf8"));
  } catch {
    return undefined;
  }
}
const text = (files, path) => Buffer.from(files[path] ?? "").toString("utf8");

async function write(host, { folder, expect }, browser) {
  const { agents, change } = expect;
  const [was, is] = [filesOf(folder), await host.write(folder, change)];
  const wrong = {};
  // AGENTS.md follows from the names of the parts, and tokens.css from the tokens.
  const follows = (path) => path === "AGENTS.md" || (change && (path === "tokens.css" || path.endsWith(".json")));
  const lost = Object.keys(was).filter((path) => !follows(path) && !(is[path] && Buffer.from(is[path]).equals(was[path])));
  wrong["other files"] = line(lost.map((path) => `${path} is ${is[path] ? "changed" : "gone"}`));
  if (agents) {
    const words = text(is, "AGENTS.md");
    const lacks = agents.has.filter((word) => !words.includes(word)).map((word) => `it lacks ${show(word)}`);
    const theirs = agents.lacks.filter((word) => words.includes(word)).map((word) => `it has ${show(word)}, which is theirs`);
    wrong["AGENTS.md"] = is["AGENTS.md"] ? line([...lacks, ...theirs]) : "there's none";
  }
  if (!change) return wrong;
  const token = change.token.split(".").join(" ");
  const others = Object.keys(was).filter((path) => path.endsWith(".json")).flatMap((path) => {
    const all = changed(json(was[path]), json(is[path] ?? "")).map((keys) => keys.join(" "));
    // Who changed it last is said in the marker.
    const own = (keys) => ` ${keys} `.includes(` ${token} `) || (path === "design-system.json" && /^lastChange\b/.test(keys));
    return all.filter((keys) => !own(keys)).map((keys) => `${path}: ${keys || "all of it"}`);
  });
  wrong["other values"] = line(others);
  const args = [join(here, "../scripts/validate.mjs"), folderOf(is)];
  const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: "utf8" });
  const said = stdout.match(/(?<=^ {4})(?!kept).+/gm) ?? [];
  wrong["a valid package"] = line(said.length || !status ? said : [stderr.trim() || "it can't be checked"]);
  // A preview of its own, with the tokens.css that was written.
  const drawn = themed(change).map(async ([theme, looks]) => {
    const html = `<!doctype html><html data-theme="${theme}"><style>${text(is, "tokens.css")}</style>${text(is, change.preview)}`;
    wrong[`tokens.css in ${theme}`] = (await visit(browser, { html }, theme, { looks })).looks;
  });
  await Promise.all(drawn);
  return wrong;
}

// ---------- all of them ----------

/** What a case asks of each of a host's functions, as [level, what][]. */
function asked(expect) {
  const { keeps, agents, change } = expect;
  const edits = change ? ["other values", "a valid package", ...Object.keys(change.looks).map((theme) => `tokens.css in ${theme}`)] : [];
  return {
    read: [...facts, "problems"].filter((key) => key in expect).map((key) => ["Reader", key]),
    open: visits(expect).flatMap(({ theme, looks, words, names, never, drawn, runs = [] }) => [
      ...(looks ? [["Reader", `looks in ${theme}`]] : []),
      ...(drawn ? [["Reader", `drawn in ${theme}`]] : []),
      ...(words ? [["Reader", "words"]] : []),
      ...(names ? [["Reader", "names"]] : []),
      ...(never ? [["Reader", "sandbox"]] : []),
      ...runs.map((name) => ["Host", `${name} in ${theme}`]),
    ]),
    write: [
      ...(keeps ? [["Reader", "other files"]] : []),
      ...(agents ? [["Host", "AGENTS.md"]] : []),
      ...edits.map((what) => ["Editor", what]),
    ],
  };
}
const functions = { read, open, write };

/** One case on one host, as { level, what, wrong }[]: `wrong` is "" for what's right, and null for what couldn't be tried. */
export async function check(host, { expect, folder }, browser) {
  const claims = host.levels[expect.type ?? "design-system"] ?? [];
  const all = Object.entries(asked(expect)).map(async ([ask, items]) => {
    const mine = items.filter(([level]) => claims.includes(level));
    if (!mine.length) return [];
    const say = (wrong) => mine.map(([level, what]) => ({ level, what, wrong: wrong(what) }));
    if (!host[ask]) return say(() => null);
    try {
      const wrong = await functions[ask](host, { expect, folder, claims }, browser);
      return say((what) => wrong[what] ?? "");
    } catch (e) {
      return say(() => String(e?.message ?? e).split("\n")[0]);
    }
  });
  return (await Promise.all(all)).flat();
}

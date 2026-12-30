#!/usr/bin/env node
// Holds a host against what the spec asks of one, for design systems so far. README.md says how to write its few lines.
//
//   node conformance/run.mjs conformance/hosts/react.mjs            a host written in JavaScript
//   node conformance/run.mjs "python3 my_host.py"                   any other, as a command
//   node conformance/run.mjs conformance/hosts/react.mjs themes     only the cases named
//
// Needs Chrome. CHROME_PATH names another Chromium.

import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { cases, check, levels } from "./check.mjs";

/** A host that's a command. What it's asked goes after its own words, and it answers in JSON. */
function command(words) {
  function ask(...asked) {
    const { status, stdout, stderr } = spawnSync("sh", ["-c", `${words} "$@"`, "sh", ...asked], { encoding: "utf8", maxBuffer: 1 << 28 });
    if (status !== 0) throw Error(stderr.trim().split("\n").at(-1) || `${asked[0]} didn't work`);
    return JSON.parse(stdout);
  }
  const { can = ["read", "open", "write"], ...about } = ask("about");
  const functions = {
    read: (folder) => ask("read", folder),
    open: (folder, theme) => ask("open", folder, theme),
    write(folder, change) {
      const files = Object.entries(ask("write", folder, ...(change ? [JSON.stringify(change)] : [])));
      return Object.fromEntries(files.map(([path, body]) => [path, typeof body === "string" ? body : Buffer.from(body.base64, "base64")]));
    },
  };
  return { ...about, ...Object.fromEntries(can.map((name) => [name, functions[name]])) };
}

const [at, ...only] = process.argv.slice(2);
if (!at) {
  console.error("Which host? node conformance/run.mjs conformance/hosts/react.mjs");
  process.exit(2);
}
const host = /\.m?js$/.test(at) ? (await import(pathToFileURL(resolve(at)).href)).default : command(at);
const all = await cases();
const unknown = only.filter((name) => !all.some((one) => one.name === name));
if (unknown.length) {
  console.error(`No case is called ${unknown.join(", ")}. There are ${all.map(({ name }) => name).join(", ")}.`);
  process.exit(2);
}

// The React package has the browser that its tests use.
const { chromium } = createRequire(new URL("../packages/react/package.json", import.meta.url))("playwright-core");
const { CHROME_PATH: executablePath } = process.env;
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
const results = [];
const left = all.filter(({ name }) => !only.length || only.includes(name));
// A few at a time: each waits for pages far more than it works.
async function next() {
  for (let one; (one = left.shift()); )
    for (const result of await check(host, one, browser)) results.push({ ...result, key: `${one.name}: ${result.what}` });
}
try {
  await Promise.all(Array.from({ length: 4 }, next));
} finally {
  await browser.close();
}

const { misses = {} } = host;
const missed = ({ key }) => Object.keys(misses).find((miss) => key.startsWith(miss));
console.log(host.name);
for (const level of levels) {
  const mine = results.filter((result) => result.level === level).sort((a, b) => (a.key < b.key ? -1 : 1));
  const [tried, wrong] = [mine.filter(({ wrong }) => wrong !== null), mine.filter(({ wrong }) => wrong)];
  const more = mine.length > tried.length ? `, and ${mine.length - tried.length} not tried` : "";
  console.log(`  ${level.padEnd(8)}${mine.length ? `${tried.length - wrong.length} of ${tried.length}${more}` : "not claimed"}`);
  for (const result of wrong) console.log(`    ${missed(result) ? "–" : "✗"} ${result.key}: ${misses[missed(result)] ?? result.wrong}`);
}
// What a host says that it misses has to be missing still.
const found = Object.keys(misses).filter((miss) => {
  const mine = results.filter(({ key }) => key.startsWith(miss));
  return mine.length && !mine.some(({ wrong }) => wrong);
});
for (const miss of found) console.log(`  "${miss}" isn't missed any more: take it out of misses.`);
process.exitCode = found.length || results.some((result) => result.wrong && !missed(result)) ? 1 : 0;

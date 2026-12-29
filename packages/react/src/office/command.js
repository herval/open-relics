#!/usr/bin/env node
// Makes a Word file from a doc, or a PowerPoint file from slides. The files stay on this computer: slides are laid out by
// the Chrome that's installed, in a page of this command's own.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { inflateRawSync } from "node:zlib";
import { decodeFiles } from "../decode.js";
import { docToDocx } from "./docx.js";

const USAGE = `Usage: open-relics-export <package> [file] [--page a4|letter] [--force]

Makes a Word file (.docx) from a doc, or a PowerPoint file (.pptx) from slides.

  <package>  The package's folder, or a .relic or .zip of it.
  [file]     Where to write. Left out, the title in this folder.
  --page     The paper of a Word file.
  --force    Write over a file that's there.

Slides need Chrome, Chromium, Edge or Brave. CHROME_PATH says which, if it isn't found.`;

const MOST = 256 * 1024 * 1024;
const kinds = { "deck.json": ".pptx", "doc.md": ".docx" };
// The types that come before a doc's or a deck's file, and those that have no Office file yet.
const others = {
  "canvas.json": "canvas",
  "sheet.json": "sheet",
  "board.json": "whiteboard",
  "dashboard.json": "dashboard",
};
const order = ["canvas.json", "deck.json", "sheet.json", "board.json", "dashboard.json", "doc.md"];
/** Words that may come from a package, without the signs that steer a terminal. */
const plain = (words) => words.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ");
const isHidden = (name) => name.startsWith(".") || name === "node_modules" || name === "__MACOSX";

function readFolder(folder, prefix = "", files = {}) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (isHidden(entry.name)) continue;
    const path = join(folder, entry.name);
    if (entry.isDirectory()) readFolder(path, prefix + entry.name + "/", files);
    else if (entry.isFile()) files[prefix + entry.name] = readFileSync(path);
  }
  return files;
}

function readZip(data) {
  const broken = Error("Not a ZIP");
  // What's in it is listed at its end.
  let end = data.length - 22;
  while (end >= 0 && data.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw broken;
  const files = {};
  let room = MOST;
  let at = data.readUInt32LE(end + 16);
  for (let i = data.readUInt16LE(end + 10); i > 0; i--) {
    if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) throw broken;
    const how = data.readUInt16LE(at + 10);
    const packed = data.readUInt32LE(at + 20);
    const [name, extra, note] = [28, 30, 32].map((n) => data.readUInt16LE(at + n));
    const start = data.readUInt32LE(at + 42);
    const path = data.toString("utf8", at + 46, at + 46 + name);
    at += 46 + name + extra + note;
    if (path.endsWith("/") || path.split("/").some(isHidden)) continue;
    const from = start + 30 + data.readUInt16LE(start + 26) + data.readUInt16LE(start + 28);
    const raw = data.subarray(from, from + packed);
    if (how !== 0 && how !== 8) throw broken;
    files[path] = how ? inflateRawSync(raw, { maxOutputLength: Math.max(1, room) }) : raw;
    room -= files[path].length;
  }
  // A folder that was zipped from outside has its name before every path.
  const [top] = Object.keys(files)[0]?.split("/") ?? [];
  const wrapped =
    !order.some((marker) => files[marker]) && Object.keys(files).every((path) => path.startsWith(top + "/"));
  return wrapped
    ? Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path.slice(top.length + 1), bytes]))
    : files;
}

function read(path) {
  if (!existsSync(path)) throw Error(`There's no ${path}.`);
  // A folder that isn't a package can hold anything, so it isn't read.
  if (statSync(path).isDirectory())
    return order.some((marker) => existsSync(join(path, marker))) ? readFolder(path) : {};
  const data = readFileSync(path);
  try {
    return readZip(data);
  } catch (error) {
    const isLarge = error.code === "ERR_BUFFER_TOO_LARGE";
    throw Error(`${path} ${isLarge ? "holds more than 256 MB" : "isn't a ZIP that can be read"}.`);
  }
}

function findChrome() {
  const { env, platform } = process;
  if (env.CHROME_PATH) return env.CHROME_PATH;
  let places;
  if (platform === "darwin") {
    const names = ["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser"];
    places = names.flatMap((name) =>
      ["/", homedir()].map((at) => join(at, `Applications/${name}.app/Contents/MacOS/${name}`)),
    );
  } else if (platform === "win32") {
    const names = [
      "Google/Chrome/Application/chrome",
      "Microsoft/Edge/Application/msedge",
      "BraveSoftware/Brave-Browser/Application/brave",
    ];
    const roots = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(Boolean);
    places = names.flatMap((name) => roots.map((at) => join(at, name + ".exe")));
  } else {
    const names = [
      "google-chrome",
      "google-chrome-stable",
      "chromium",
      "chromium-browser",
      "microsoft-edge",
      "brave-browser",
    ];
    places = names.flatMap((name) => (env.PATH ?? "").split(":").map((at) => join(at, name)));
  }
  return places.find((place) => existsSync(place));
}

/** Has Chrome open a page of ours, which makes the file and sends it back. */
async function inChrome(chrome, files, page) {
  const key = randomUUID();
  const profile = mkdtempSync(join(tmpdir(), "open-relics-"));
  const input = Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, bytes.toString("base64")]));
  // Nothing that a package names is fetched, but for the letters of Google Fonts.
  const policy =
    "default-src 'none'; script-src 'self'; connect-src 'self'; img-src data: blob:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com";
  const served = {
    "": [
      "text/html",
      '<!doctype html><meta charset="utf-8"><title>Open Relics</title><body style="margin:0"><script type="module" src="page.js"></script>',
    ],
    "page.js": ["text/javascript", readFileSync(new URL("command-page.js", import.meta.url))],
    package: ["application/json", JSON.stringify({ input, page })],
  };
  const server = createServer();
  let browser;
  let tries = 3;
  try {
    const answer = await new Promise((done, fail) => {
      server.on("error", fail);
      server.on("request", (request, response) => {
        const name = request.url.startsWith(`/${key}/`) ? request.url.slice(key.length + 2) : undefined;
        if (name === "") tries = 0;
        if (name === "done" && request.method === "POST") {
          const pieces = [];
          request.on("data", (piece) => pieces.push(piece));
          request.on("end", () => {
            response.end();
            done(Buffer.concat(pieces));
          });
          return;
        }
        const [type, body] = served[name] ?? [];
        if (!type) return void response.writeHead(404).end();
        response
          .writeHead(200, { "content-type": type + "; charset=utf-8", "content-security-policy": policy })
          .end(body);
      });
      server.listen(0, "127.0.0.1", () => {
        const flags = [
          "--headless=new",
          "--user-data-dir=" + profile,
          "--window-size=1920,1080",
          "--no-first-run",
          "--no-default-browser-check",
          "--disable-extensions",
          "--disable-sync",
          "--disable-background-networking",
          // In a container everything runs as root, which Chrome only does without its own sandbox.
          ...(process.platform === "linux" && process.getuid() === 0 ? ["--no-sandbox"] : []),
        ];
        const start = () => {
          browser = spawn(chrome, [...flags, `http://127.0.0.1:${server.address().port}/${key}/`], { stdio: "ignore" });
          browser.on("error", () => fail(Error(`${chrome} doesn't start.`)));
          browser.on("exit", () => {
            // One that never opened the page is started again: it can happen when several start at once.
            if (--tries > 0) start();
            else fail(Error(`${basename(chrome)} closed before the file was ready.`));
          });
        };
        start();
      });
      setTimeout(() => fail(Error(`${basename(chrome)} didn't answer in two minutes.`)), 120_000).unref();
    });
    const line = answer.indexOf(10);
    const { error, ...about } = JSON.parse(answer.toString("utf8", 0, line));
    if (error) throw Error(error);
    return { ...about, bytes: answer.subarray(line + 1) };
  } finally {
    tries = 0;
    server.close();
    server.closeAllConnections?.();
    if (browser?.pid && browser.exitCode === null) {
      const closed = new Promise((done) => browser.once("exit", done));
      browser.kill();
      await Promise.race([closed, new Promise((done) => setTimeout(done, 3000).unref())]);
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const without = {
  picture: "Pictures that can't be read",
  icon: "Icons that aren't drawn",
  live: "Live parts, with their title in their place",
  diagram: "Diagrams, as their source",
  formula: "Formulas, as their source",
  media: "Sound and video, as their name",
  attachment: "Attached files, as their name",
  font: "Fonts to install where it's opened",
};

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { page: { type: "string" }, force: { type: "boolean" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) return console.log(USAGE);
  const [from, to] = positionals;
  if (!from || positionals.length > 2 || (values.page && !/^(?:a4|letter)$/.test(values.page))) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const bytes = read(resolve(from));
  const marker = order.find((name) => bytes[name]);
  const kind = kinds[marker];
  if (!kind)
    throw Error(
      marker
        ? `This is a ${others[marker]}. Only docs and slides become Office files.`
        : `${from} has no doc.md or deck.json.`,
    );
  const given = to && extname(to).toLowerCase();
  const isFolder = to && existsSync(to) && statSync(to).isDirectory();
  if (given && given !== kind && !isFolder)
    throw Error(`${kind === ".pptx" ? "Slides become" : "A doc becomes"} a ${kind} file, not ${given}.`);

  const { files, assetUrl } = decodeFiles(bytes);
  let made = kind === ".docx" ? await docToDocx(files, { assetUrl, page: values.page }) : undefined;
  // A doc's pictures that Word doesn't know, such as WebP, are drawn again by a browser.
  if (!made || made.lost.some((each) => each.kind === "picture")) {
    const chrome = findChrome();
    if (chrome)
      made = await inChrome(chrome, bytes, values.page).catch((error) => {
        // A doc is there already, all but those pictures.
        if (!made) throw error;
        return made;
      });
    else if (!made)
      throw Error("Slides are laid out by Chrome, Chromium, Edge or Brave. Install one, or name it in CHROME_PATH.");
  }
  const path = resolve(isFolder ? join(to, made.name) : to ? (given ? to : to + kind) : made.name);
  if (existsSync(path) && !values.force)
    throw Error(`${path} is there already. Name another file, or add --force to write over it.`);
  writeFileSync(path, made.bytes);
  console.log(`Wrote ${path} (${Math.ceil(made.bytes.length / 1024)} KB)`);
  for (const [kind, words] of Object.entries(without)) {
    const names = made.lost.filter((each) => each.kind === kind).map((each) => each.name);
    if (names.length) console.log(`  ${words}: ${plain(names.join(", "))}`);
  }
}

main().catch((error) => {
  console.error(plain(error.message));
  process.exitCode = 1;
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { decodeFiles } from "@open-relics/react";
import { docToDocx } from "@open-relics/react/docx";
import { deckToPptx } from "@open-relics/react/pptx";
import { zip } from "../dist/office/zip.js";
import { openOffice } from "./office-file.mjs";

const examples = fileURLToPath(new URL("../../../examples/", import.meta.url));
const dot = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
/** The body of a doc's Word file, and all of the file. */
async function word(doc, more = {}, options = {}) {
  const input = { "doc.md": doc, ...more };
  const { files, assetUrl } = decodeFiles(
    Object.fromEntries(Object.entries(input).map(([path, value]) => [path, Buffer.from(value)])),
  );
  const made = await docToDocx(files, { assetUrl, page: "a4", ...options });
  const parts = openOffice(made.bytes);
  const xml = parts.get("word/document.xml");
  const paragraphs = xml.match(/<w:p>.*?<\/w:p>/g) ?? [];
  return { ...made, parts, xml, find: (words) => paragraphs.find((p) => said(p).includes(words)) ?? "" };
}
const said = (xml) =>
  Array.from(xml.matchAll(/<[wm]:t(?: [^>]*)?>([^<]*)/g), ([, words]) => words)
    .join("")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

test("a doc becomes a Word file with Word's own headings, tables, notes and formulas", async () => {
  const at = join(examples, "doc");
  const read = (path) => readFileSync(join(at, path), "utf8");
  const more = Object.fromEntries(
    readdirSync(at, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath ?? entry.path, entry.name).slice(at.length + 1))
      .map((path) => [path, read(path)]),
  );
  const made = await word(read("doc.md"), more);
  assert.equal(made.name, "Launch plan.docx");
  assert.deepEqual(made.lost, [
    { kind: "diagram", name: "flowchart LR" },
    { kind: "attachment", name: "files/budget.csv" },
  ]);
  assert.match(made.find("Launch plan"), /<w:pStyle w:val="Heading1"\/>/);
  assert.match(made.find("Steps"), /<w:pStyle w:val="Heading2"\/>.*<w:jc w:val="center"\/>/);
  assert.match(made.find("Write the spec"), /<w14:checked w14:val="1"\/>/);
  assert.match(made.find("Extract the packages"), /<w14:checked w14:val="0"\/>/);
  assert.match(made.xml, /<w:date w:fullDate="2027-01-15T00:00:00Z">/);
  assert.match(made.xml, /<w:tblStyle w:val="RelicTable"\/>/);
  assert.match(made.xml, /<w:footnoteReference w:id="1"\/>/);
  assert.match(made.parts.get("word/footnotes.xml"), /At the blended rate of 120 dollars an hour/);
  assert.match(made.xml, /<m:nary>/);
  // Every tab, each on a page of its own.
  assert.match(made.find("2026-12-21"), /spec 1\.0 drafted/);
  assert.equal(made.xml.match(/<w:pageBreakBefore\/>/g).length, 1);
  assert.match(made.xml, /<w:pgSz w:w="11906" w:h="16838"\/>/);
});

test("the same doc always makes the same file", async () => {
  const [a, b] = [await word("# One\n\nTwo"), await word("# One\n\nTwo")];
  assert.deepEqual(a.bytes, b.bytes);
  assert.equal(a.name, "One.docx");
  const letter = await word("Words", {}, { page: "letter" });
  assert.match(letter.xml, /<w:pgSz w:w="12240" w:h="15840"\/>/);
});

test("lists keep their depth, and each numbered one its own start", async () => {
  const { find, parts } = await word(
    "1. One\n2. Two\n   - Inside\n\nBetween\n\n5. Five\n6. Six\n\n- > Why?\n  - Because\n",
  );
  const list = (words) => /<w:ilvl w:val="(\d)"\/><w:numId w:val="(\d+)"\/>/.exec(find(words)).slice(1).map(Number);
  assert.deepEqual(
    [list("One"), list("Two"), list("Inside")],
    [
      [0, 2],
      [0, 2],
      [1, 1],
    ],
  );
  assert.deepEqual(
    [list("Five"), list("Six")],
    [
      [0, 3],
      [0, 3],
    ],
  );
  const starts = parts.get("word/numbering.xml").matchAll(/<w:startOverride w:val="(\d+)"\/>/g);
  assert.deepEqual(
    Array.from(starts, ([, n]) => n),
    ["1", "5"],
  );
  // What a toggle folds away is there to read.
  assert.match(find("Why?"), /<w:b\/>/);
  assert.deepEqual(list("Because"), [1, 1]);
});

test("links go to the web, to a heading or to a tab, and nowhere else", async () => {
  const doc =
    "# Plan\n\n[Web](https://example.com/?a=1&b=2) [Mail](mailto:a@example.com) [Below](#the-end) [Tab](tabs/more.md) [Script](javascript:alert(1)) [File](files/a.csv)\n\n## The end\n";
  const tabs = [{ id: "more", title: "More", file: "tabs/more.md" }];
  const { xml, parts, lost, find } = await word(doc, {
    "doc.json": JSON.stringify({ tabs }),
    "tabs/more.md": "Other words",
    "files/a.csv": "1,2",
  });
  const relations = parts.get("word/_rels/document.xml.rels");
  assert.match(relations, /Target="https:\/\/example\.com\/\?a=1&amp;b=2" TargetMode="External"/);
  assert.match(relations, /Target="mailto:a@example\.com"/);
  assert.equal(relations.match(/TargetMode="External"/g).length, 2);
  assert.match(find("[Script](javascript:alert(1))"), /Below/);
  const anchors = Array.from(xml.matchAll(/<w:hyperlink w:anchor="(\w+)"/g), ([, name]) => name);
  assert.equal(anchors.length, 2);
  for (const name of anchors) assert.match(xml, new RegExp(`<w:bookmarkStart w:id="\\d+" w:name="${name}"/>`));
  assert.deepEqual(lost, [{ kind: "attachment", name: "files/a.csv" }]);
});

test("table cells keep their width, color and what they're merged over", async () => {
  const { xml } = await word(
    '| A | B | C |\n| --- | :---: | ---: |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n{: widths="100,200,80" fills="1,0:green" spans="1,2:1x2 2,0:2x1"}\n',
  );
  const rows = xml.match(/<w:tr>.*?<\/w:tr>/g);
  assert.equal(rows.length, 3);
  assert.match(xml, /<w:tblGrid><w:gridCol w:w="1500"\/><w:gridCol w:w="3000"\/><w:gridCol w:w="1200"\/><\/w:tblGrid>/);
  assert.match(rows[0], /<w:tblHeader\/>/);
  assert.match(rows[1], /<w:shd [^>]*w:fill="[\dA-F]{6}"/);
  assert.match(xml, /<w:gridSpan w:val="2"\/>/);
  assert.match(xml, /<w:vMerge w:val="restart"\/>.*<w:vMerge\/>/);
  for (const row of rows) {
    const wide = [...row.matchAll(/<w:tc>.*?<\/w:tc>/g)].map(([cell]) =>
      Number(/gridSpan w:val="(\d+)"/.exec(cell)?.[1] ?? 1),
    );
    assert.equal(
      wide.reduce((sum, n) => sum + n),
      3,
    );
  }
});

test("merged cells that overlap share the room, first come first served", async () => {
  const { xml } = await word(
    '| A | B | C |\n| - | - | - |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n| 7 | 8 | 9 |\n{: spans="1,0:2x2 1,1:2x2 2,2:9x9"}\n',
  );
  const rows = xml.match(/<w:tr>.*?<\/w:tr>/g).map((row) =>
    row.match(/<w:tc>.*?<\/w:tc>/g).map((cell) => {
      const wide = Number(/gridSpan w:val="(\d+)"/.exec(cell)?.[1] ?? 1);
      return said(cell) + wide + (/<w:vMerge w:val="restart"/.test(cell) ? "v" : /<w:vMerge\/>/.test(cell) ? "^" : "");
    }),
  );
  assert.deepEqual(rows, [
    ["A1", "B1", "C1"],
    ["12v", "31"],
    ["2^", "61v"],
    ["71", "81", "1^"],
  ]);
});

test("a label keeps its color, by name or its own, and has a light one where it says none", async () => {
  const { find } = await word(
    "```choices\nState: Late:red | Own:#3b1466 | Plain\n```\n\n[[State: Late]]\n\n[[State: Own]]\n\n[[State: Plain]]",
  );
  const shade = (label) => /<w:shd [^>]*w:fill="([^"]*)"/.exec(find("State: " + label))?.[1];
  assert.deepEqual(["Late", "Own", "Plain"].map(shade), ["FFD5CE", "3B1466", "E7EFF1"]);
});

test("a note in a note is said there, since Word has none, and a note doesn't take a space away", async () => {
  const { xml, parts, find } = await word(
    "One [^1] and two.\n\n[^1]: See [^2] and [^1] here.\n[^2]: The second, with [^2] itself.\n[^3]: Nothing points here.\n",
  );
  assert.equal(said(find("One")), "One  and two.");
  assert.equal(xml.match(/<w:footnoteReference /g).length, 1);
  assert.match(said(parts.get("word/footnotes.xml")), /See \(The second, with {2}itself\.\) and 1 here/);
});

test("a table of contents lists the headings that are there, a toggle's own too", async () => {
  const { xml, find } = await word(
    "```toc\n```\n\n# Top\n\n- > ## Folded\n  - Because.\n\n[Go](#folded) and [^1]\n\n[^1]: Words\n\n    ### In a note\n",
  );
  const listed = Array.from(xml.matchAll(/<w:pStyle w:val="TOC\d"\/>.*?<\/w:p>/g), ([entry]) => said(entry));
  assert.deepEqual(listed, ["Top", "Folded"]);
  const names = Array.from(xml.matchAll(/<w:bookmarkStart w:id="\d+" w:name="(\w+)"/g), ([, name]) => name);
  for (const [, anchor] of xml.matchAll(/w:anchor="(\w+)"/g)) assert.ok(names.includes(anchor), anchor);
  assert.match(find("Go"), /<w:hyperlink w:anchor="/);
});

test("a formula is Word's own, money is money, and one it can't write keeps its source", async () => {
  const { xml, lost, find } = await word(
    "Half is $\\frac{1}{2}$ of $x_i^2$.\n\n```math\n\\sqrt{a+b}\n```\n\n```math\n\\nope{x}\n```\n\nIt costs $5 today.\n",
  );
  assert.match(xml, /<m:f>.*?<m:num>.*?<m:den>/);
  assert.match(xml, /<m:sSubSup>/);
  assert.match(xml, /<m:oMathPara><m:oMath><m:rad>/);
  assert.match(find("\\nope{x}"), /<w:pStyle w:val="Code"\/>/);
  assert.match(find("It costs"), /\$5 today/);
  assert.deepEqual(lost, [{ kind: "formula", name: "\\nope{x}" }]);
});

test("a picture goes in as it is, and what only a browser can read is said to be missing", async () => {
  const doc = "![A dot](files/dot.png){width=48}\n\n![Photo](files/photo.webp)\n\n![Opens](files/opens.html)\n";
  const more = { "files/dot.png": dot, "files/photo.webp": "RIFF", "files/opens.html": "<p>12</p>" };
  const { xml, parts, lost, find } = await word(doc, more);
  assert.deepEqual(parts.get("word/media/image1.png"), dot);
  assert.match(xml, /<wp:extent cx="457200" cy="457200"\/>/);
  assert.match(xml, /descr="A dot"/);
  assert.match(find("Photo"), /<w:i\/>/);
  assert.deepEqual(lost, [
    { kind: "picture", name: "files/photo.webp" },
    { kind: "live", name: "files/opens.html" },
  ]);
});

test("a host can draw what a file can't hold", async () => {
  const asked = [];
  const drawBlock = async (kind, source) => {
    asked.push([kind, source]);
    return new Blob([dot]);
  };
  const doc = "```mermaid\nflowchart LR\n  a --> b\n```\n\n![Opens](files/opens.html)\n";
  const { xml, lost } = await word(doc, { "files/opens.html": "<p>12</p>" }, { drawBlock });
  assert.deepEqual(asked, [
    ["mermaid", "flowchart LR\n  a --> b"],
    ["live", "<p>12</p>"],
  ]);
  assert.equal(xml.match(/<a:blip /g).length, 2);
  assert.doesNotMatch(xml, /flowchart/);
  // Its picture is there, but nothing in it moves.
  assert.deepEqual(lost, [{ kind: "live", name: "files/opens.html" }]);
});

test("words keep their direction, their signs and nothing that breaks XML", async () => {
  const { xml, find } = await word('مرحبا بالعالم\n\nA < b && c > "d" \u0007 co\u00adoperate 🎉\n');
  assert.match(xml, /<w:bidi\/>.*?<w:rtl\/>/);
  assert.equal(said(find("A < b")), "A < b && c > &quot;d&quot;  cooperate 🎉");
  assert.match(find("A < b"), /<w:softHyphen\/>/);
});

test("slides need a page to be measured in", async () => {
  await assert.rejects(deckToPptx({ "deck.json": "{}" }), /call this in a browser/);
  await assert.rejects(deckToPptx({ "doc.md": "" }), /deck\.json/);
  await assert.rejects(docToDocx({ "deck.json": "{}" }), /doc\.md/);
});

const folder = mkdtempSync(join(tmpdir(), "open-relics-office-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const command = fileURLToPath(new URL("../dist/office/command.js", import.meta.url));
function run(args, env = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [command, ...args], {
    cwd: folder,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { status, stdout, stderr };
}

test("the command writes a Word file, and never over one that's there", () => {
  const first = run([join(examples, "doc")]);
  assert.equal(first.stderr, "");
  assert.match(first.stdout, /^Wrote .*Launch plan\.docx \(\d+ KB\)\n {2}Diagrams, as their source: flowchart LR\n/);
  const at = join(folder, "Launch plan.docx");
  assert.match(openOffice(readFileSync(at)).get("word/document.xml"), /Launch plan/);

  writeFileSync(at, "Mine");
  const again = run([join(examples, "doc")]);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /is there already/);
  assert.equal(readFileSync(at, "utf8"), "Mine");
  assert.equal(run([join(examples, "doc"), "Launch plan", "--force", "--page", "letter"]).status, 0);
  assert.match(openOffice(readFileSync(at)).get("word/document.xml"), /<w:pgSz w:w="12240"/);
});

test("a doc is made without a picture that only Chrome reads, when Chrome doesn't start", async () => {
  const files = [
    ["doc.md", "# Mine\n\n![Photo](files/photo.webp)\n\n```mermaid\npie\u001b[2J\n```"],
    ["files/photo.webp", "RIFF"],
  ];
  writeFileSync(join(folder, "photo.relic"), await zip(files));
  const { status, stdout, stderr } = run(["photo.relic", "photo.docx"], { CHROME_PATH: join(folder, "no-chrome") });
  assert.deepEqual([status, stderr], [0, ""]);
  assert.match(stdout, /Pictures that can't be read: files\/photo\.webp/);
  assert.match(stdout, /Diagrams, as their source: pie \[2J/, "What steers a terminal isn't printed");
});

test("Chrome is started again when it closed before it opened the page", { skip: process.platform === "win32" }, () => {
  const chrome = join(folder, "chrome");
  const pretend = `#!${process.execPath}
    const { existsSync, writeFileSync } = require("node:fs");
    const address = process.argv.at(-1);
    if (existsSync(__filename + ".tried"))
      fetch(address).then(() => fetch(address + "done", { method: "POST", body: '{"lost":[]}\\nslides' }));
    else writeFileSync(__filename + ".tried", "");`;
  writeFileSync(chrome, pretend, { mode: 0o755 });
  const { status, stderr } = run([join(examples, "slides"), "again.pptx"], { CHROME_PATH: chrome });
  assert.deepEqual([status, stderr], [0, ""]);
  assert.equal(readFileSync(join(folder, "again.pptx"), "utf8"), "slides");
});

test("the command reads a zipped package, with or without its folder", async () => {
  const packages = {
    "plain.relic": [
      ["doc.md", "# Plain"],
      ["files/dot.png", dot],
    ],
    "folder.zip": [
      ["plan/doc.md", "# Folder"],
      ["plan/files/dot.png", dot],
      ["__MACOSX/plan/._doc.md", "x"],
    ],
  };
  for (const [name, files] of Object.entries(packages)) {
    writeFileSync(join(folder, name), await zip(files));
    const { status, stderr } = run([name, name + ".docx"]);
    assert.equal(stderr, "");
    assert.equal(status, 0);
    assert.match(openOffice(readFileSync(join(folder, name + ".docx"))).get("word/document.xml"), /Plain|Folder/);
  }
});

test("the command says why there's no file", async () => {
  const packed = await zip([["doc.md", "# Mine"]]);
  writeFileSync(join(folder, "words.relic"), "Only words, and enough of them to be as long as the end of a ZIP.");
  writeFileSync(join(folder, "empty.relic"), "");
  writeFileSync(join(folder, "cut.relic"), packed.subarray(20));
  const far = Buffer.from(packed);
  far.writeUInt32LE(0xfffffff0, far.length - 22 + 16);
  writeFileSync(join(folder, "far.relic"), far);
  const cases = [
    ...["words", "empty", "cut", "far"].map((name) => [
      [name + ".relic", "a.docx"],
      1,
      /isn't a ZIP that can be read\.$/m,
    ]),
    [[], 2, /^Usage: /],
    [[join(examples, "doc"), "a.docx", "--page", "a5"], 2, /^Usage: /],
    [[join(examples, "doc"), "a.pptx"], 1, /A doc becomes a \.docx file/],
    [[join(examples, "sheet"), "a.docx"], 1, /This is a sheet/],
    [[join(examples, "page"), "a.docx"], 1, /has no doc\.md or deck\.json/],
    [["nowhere", "a.docx"], 1, /There's no .*nowhere/],
    [[join(examples, "slides"), "a.pptx"], 1, /doesn't start/, { CHROME_PATH: join(folder, "no-chrome") }],
    // Node doesn't know Chrome's options, so it closes at once.
    [[join(examples, "slides"), "a.pptx"], 1, /closed before the file was ready/, { CHROME_PATH: process.execPath }],
  ];
  for (const [args, status, words, env] of cases) {
    const got = run(args, env);
    assert.equal(got.status, status, args.join(" "));
    assert.match(got.stderr, words);
  }
  for (const name of ["a.docx", "a.pptx"]) assert.equal(existsSync(join(folder, name)), false);
});

// Slides as PowerPoint files, which only a browser can lay out.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { openOffice } from "./office-file.mjs";

const dot = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const deck = {
  "deck.json": JSON.stringify({ title: "One of each", order: ["words", "shapes"], size: "16:9" }),
  "deck.css": `:root { --ink: #112233 }
    h1, p, td, th, li { font-family: Arial, sans-serif; color: var(--ink); margin: 0 }
    .card { position: absolute; left: 100px; top: 300px; width: 600px; height: 200px; padding: 40px;
      box-sizing: border-box; border: 4px solid #c00; border-radius: 24px; background: #fee }
    .glow { position: absolute; left: 800px; top: 300px; width: 400px; height: 200px;
      background: linear-gradient(90deg, #00f, #0f0) }
    table { position: absolute; left: 100px; top: 600px; width: 800px; border-collapse: collapse }
    td, th { border: 2px solid #999; padding: 10px }`,
  "slides/words.html": `<section id="words" data-transition="fade">
    <h1 style="font-size: 80px">Words &amp; <em>signs</em></h1>
    <p style="font-size: 32px">Go to <a href="#shapes">the shapes</a> or <a href="https://example.com/?a=1&amp;b=2">the
      site</a>.</p>
    <ol style="font-size: 32px"><li>One</li><li class="fragment">Two</li></ol>
    <table style="font-size: 28px"><tr><th colspan="2">Both</th></tr>
      <tr><td>Left</td><td style="background: #def">Right</td></tr></table>
    <aside>Say this <b>slowly</b>.</aside></section>`,
  "slides/shapes.html": `<section id="shapes" style="background: #f8f8f8">
    <div class="card"><p style="font-size: 36px">In a card</p></div>
    <div class="glow"></div>
    <x-connector x1="700" y1="400" x2="800" y2="400" style="border: 4px solid #333"></x-connector>
    <img src="media/dot.png" alt="A dot" style="position: absolute; left: 1400px; top: 300px; width: 200px">
    <img src="media/gone.png" alt="Gone">
    <svg viewBox="0 0 100 50" style="position: absolute; left: 1000px; top: 700px; width: 300px; height: 150px">
      <path d="M0 50 L50 0 L100 50 Z" fill="#0a0"/><text x="50" y="45" font-size="10">Peak</text></svg></section>`,
  "media/dot.png": dot,
};
// What makes a number that isn't one, or a sign XML can't hold, and with it a file that PowerPoint calls damaged.
const awkward = {
  "deck.json": '{"order":["a"],"title":"Awkward"}',
  "deck.css": "p { font-family: Arial; margin: 0; font-size: 40px }",
  "slides/a.html": `<section id="a"><p>Before&#7;</p>
    <p style="font-size: 0">Nothing</p>
    <div style="transform: scale(0)"><p>Squashed</p><svg width="90" height="90"><text x="9" y="9">No</text></svg></div>
    <img src="media/dot.png" alt="No room" style="box-sizing: border-box; width: 20px; height: 20px; padding: 40px">
    <div style="width: 0; height: 90px; background: radial-gradient(circle at 50% 50%, red, transparent 60%)"></div>
    <div style="width: 90px; height: 90px; background: url(media/dot.png); background-size: 0"></div>
    <svg viewBox="0 0 100 100" width="90" height="90"><path d="l50 50" stroke="red"/>
      <path d="M0 0L50 0 50 50Z L0 90 90 90Z M5 5" fill="blue"/><polygon points="9,9" fill="red"/></svg>
    <table><tr><td>1</td><td rowspan="3">2</td></tr><tr><td colspan="9">3</td></tr><tr><td rowspan="0">4</td></tr></table>
    <div style="position: absolute; left: 0; top: 9000000px; width: 90px; height: 90px; background: red"></div>
    <p>After</p><aside>Say&#7; this &amp; &#xfffe;that</aside></section>`,
  "media/dot.png": dot,
};
// Text that no single text box can hold as it is, and boxes that CSS makes from more than one.
const long = "Words that go on for a while, so that they run over a few lines. ".repeat(4).trim();
const placed = {
  "deck.json": '{"order":["a"],"title":"Placed"}',
  "deck.css": `section > * { position: absolute; margin: 0; font: 30px/40px Arial }
    .drop::first-letter { float: left; font-size: 90px; line-height: 80px }`,
  "slides/a.html": `<section id="a">
    <div style="left: 100px; top: 100px; width: 640px; columns: 2; column-gap: 40px; column-rule: 4px solid #f00">${long}</div>
    <div style="left: 800px; top: 100px; width: 640px">
      <div style="float: left; width: 240px; height: 80px; background: #ccc"></div>${long}</div>
    <p class="drop" style="left: 100px; top: 500px; width: 640px">Once upon a time</p>
    <p style="left: 800px; top: 500px; zoom: .5">Half</p>
    <p style="left: 800px; top: 600px; scale: 2">Twice</p>
    <p style="left: 1000px; top: 600px; writing-mode: vertical-rl; transform: rotate(180deg)">Side</p>
    <div style="left: 100px; top: 800px; width: 200px; height: 100px; border: 10px solid transparent; background:
      linear-gradient(#fff, #fff) padding-box, linear-gradient(90deg, #f00, #00f) border-box">Framed</div>
    <div style="left: 400px; top: 800px; width: 100px; height: 50px; outline: 6px solid #0f0; outline-offset: 4px"></div>
    <i style="left: 600px; top: 800px; width: 50px; height: 50px; background: red; mask: url(media/dot.png)"></i>
    <i style="left: 600px; top: 900px; width: 50px; height: 50px; background: red; filter: drop-shadow(0 8px 20px #000)"></i>
    <ol style="left: 800px; top: 800px; width: 400px; columns: 2"><li>a</li><li>b</li><li>c</li><li>d</li></ol>
    <div style="left: 1300px; top: 500px">
      <ol><li>e<ol><li>f</li><li>g</li></ol></li><li>h</li></ol><ol><li>i</li></ol></div>
    <pre style="left: 1300px; top: 800px; font-family: monospace; tab-size: 90px">if x:\n\tgo()</pre>
    <div style="left: 100px; top: 950px; width: 200px; height: 90px; background: #eef; isolation: isolate">Over
      <img src="media/dot.png" alt="Behind" style="position: absolute; left: 0; z-index: -1; width: 90px"></div></section>`,
  "media/dot.png": dot,
};
const base64 = (files) =>
  Object.fromEntries(Object.entries(files).map(([path, value]) => [path, Buffer.from(value).toString("base64")]));
const said = (xml) => Array.from(xml.matchAll(/<a:t>([^<]*)/g), ([, words]) => words).join("|");
const all = (xml, pattern) => Array.from(xml.matchAll(pattern), ([, found]) => found);

/** What the deck above comes to, whoever made the file. */
function checkDeck(bytes) {
  const parts = openOffice(bytes);
  assert.equal([...parts.keys()].filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path)).length, 2);
  const [words, shapes] = [1, 2].map((n) => parts.get(`ppt/slides/slide${n}.xml`));

  // Words stay words, with a title, links, numbers and a table that are PowerPoint's own.
  assert.match(
    said(words),
    /^Words &amp; \|signs\|Go to \|the shapes\| or \|the site\|\.\|One\|Two\|Both\|Left\|Right$/,
  );
  const [title] = words.match(/<p:sp>.*?<\/p:sp>/);
  assert.match(title, /<p:ph type="title"\/>/);
  assert.match(title, /sz="4000" b="1" i="1".*\+mj-lt/);
  assert.match(words.slice(words.indexOf(title) + title.length), /sz="1600".*\+mn-lt/);
  const relations = parts.get("ppt/slides/_rels/slide1.xml.rels");
  assert.match(relations, /Target="slide2\.xml"/);
  assert.match(relations, /Target="https:\/\/example\.com\/\?a=1&amp;b=2" TargetMode="External"/);
  assert.equal(words.match(/<a:buAutoNum type="arabicPeriod"\/>/g).length, 2, "Two items of one list");
  assert.match(words, /<a:tc gridSpan="2">.*<a:tc hMerge="1">/);
  assert.match(words, /<a:solidFill><a:srgbClr val="DDEEFF"\/><\/a:solidFill><\/a:tcPr>/);

  // One click for the second line, a fade to come in, and the notes beside it.
  assert.equal(words.match(/nodeType="clickEffect"/g).length, 1);
  assert.match(words, /<p:transition[^>]*><p:fade\/>/);
  assert.match(said(parts.get("ppt/notesSlides/notesSlide1.xml")), /Say this slowly\./);

  // Shapes are where they were, at 6350 of Office's units to a pixel.
  assert.match(shapes, /<p:bgPr><a:solidFill><a:srgbClr val="F8F8F8"\/>/);
  assert.match(
    shapes,
    /<a:off x="647700" y="1917700"\/><a:ext cx="3784600" cy="1244600"\/><\/a:xfrm><a:prstGeom prst="roundRect">/,
  );
  assert.match(shapes, /<a:off x="5080000" y="1905000"\/>.*?<a:gradFill [^>]*>.*?<a:lin ang="0"/);
  assert.match(
    shapes,
    /<p:cxnSp>.*?<a:off x="4445000" y="2540000"\/><a:ext cx="635000" cy="0"\/>.*?<a:tailEnd type="triangle"\/>/,
  );
  assert.match(shapes, /<p:grpSp>.*<a:custGeom>.*Peak.*<\/p:grpSp>/);
  assert.match(said(shapes), /In a card/);
  // The one picture is the one the slide has: nothing else was flattened into one.
  assert.deepEqual(all(shapes, /<p:pic>.*?descr="([^"]*)"/g), ["A dot"]);
  assert.deepEqual(
    [...parts.keys()].filter((path) => path.startsWith("ppt/media/")),
    ["ppt/media/image1.png"],
  );
  assert.deepEqual(parts.get("ppt/media/image1.png"), dot);
}

/** Where the slide above has what's on it, in its own pixels. */
function checkPlaces(bytes) {
  const parts = openOffice(bytes);
  const theme = parts.get("ppt/theme/theme1.xml");
  // A color that's one of the theme's is written by its name there.
  const slide = parts.get("ppt/slides/slide1.xml").replace(/<a:schemeClr val="(\w+)"/g, (_, name) => {
    const entry = name.replace("bg", "lt").replace("tx", "dk");
    return `<a:srgbClr val="${new RegExp(`<a:${entry}><a:srgbClr val="(\\w+)"`).exec(theme)[1]}"`;
  });
  const shapes = slide.match(/<p:(sp|cxnSp|pic)>.*?<\/p:\1>/g).map((xml) => {
    const box = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(xml).slice(1);
    return { xml, words: said(xml), box: box.map((n) => Math.round(n / 6350)) };
  });
  const at = (x, y) => shapes.find(({ box }) => box[0] === x && (y === undefined || box[1] === y));
  const saying = (words) => shapes.find((shape) => shape.words === words);
  const texts = shapes.filter(({ words }) => words);

  // A text goes on in a box of its own in the next column, and under what floats beside it.
  const [first, second] = [100, 440].map((x) => texts.find(({ box }) => box[0] === x && box[1] < 200));
  assert.equal(`${first.words} ${second.words}`, long);
  assert.equal(first.box[1], second.box[1]);
  assert.match(at(420).xml, /<p:cxnSp>.*FF0000/);
  const [beside, under] = [1040, 800].map((x) => texts.find(({ box }) => box[0] === x && box[1] < 300));
  assert.equal(`${beside.words} ${under.words}`, long);
  assert.ok(under.box[1] >= beside.box[1] + 75, "The lines under it start where those beside it end");

  assert.match(saying("O").xml, / sz="4500"/);
  assert.ok(saying("nce upon a time").box[0] > 150);
  assert.match(saying("Half").xml, / sz="750"/);
  assert.match(saying("Twice").xml, / sz="3000"/);
  assert.match(saying("Side").xml, /<a:xfrm rot="10800000">.*<a:bodyPr vert="vert"/);

  assert.deepEqual(at(100, 800).box, [100, 800, 200, 100]);
  assert.match(at(100, 800).xml, /<a:gradFill .*FF0000.*0000FF/);
  assert.deepEqual(saying("Framed").box, [110, 810, 180, 80]);
  assert.match(saying("Framed").xml, /<\/a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"/);
  assert.deepEqual(at(393).box, [393, 793, 114, 64]);
  assert.match(at(393).xml, /<a:ln w="38100".*00FF00/);
  assert.match(at(600, 800).xml, /^<p:pic>/);
  assert.match(at(600, 900).xml, /<a:outerShdw blurRad="254000" dist="50800" dir="5400000"/);
  // PowerPoint counts a list's items, from the number that each column of it starts with, and those in it by themselves.
  const items = Array.from(slide.matchAll(/<a:p><a:pPr([^>]*)>(?:(?!<\/a:p>).)*?<a:buAutoNum ([^>]*)\/>.*?<a:t>(.)/g));
  assert.deepEqual(
    items.map(([, at, how, name]) => name + (/lvl="(\d)"/.exec(at)?.[1] ?? 0) + (/startAt="(\d)"/.exec(how)?.[1] ?? 1)),
    ["a01", "b01", "c03", "d03", "e01", "f11", "g11", "h01", "i01"],
  );
  assert.ok(saying("i"), "A list after another is a text box of its own");
  assert.match(saying("if x:|\tgo()").xml, / defTabSz="571500"/);
  // What's behind the words of a box isn't behind the box.
  const [ground, behind, over] = ['val="EEEEFF"', 'descr="Behind"', ">Over<"].map((xml) => slide.indexOf(xml));
  assert.ok(ground > 0 && ground < behind && behind < over, `${[ground, behind, over]}`);
}

export async function officeTest(browser) {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import { decodeFiles } from "@open-relics/react";
        import { deckToPptx } from "@open-relics/react/pptx";
        window.make = async (all) => {
          const { files, assetUrl } = decodeFiles(all);
          const { name, bytes, lost } = await deckToPptx(files, { assetUrl });
          return { name, lost, data: btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")) };
        };
      `,
    },
    bundle: true,
    write: false,
  });
  const page = await browser.newPage({ offline: true });
  const unexpected = [];
  page.on("pageerror", (e) => unexpected.push(e.message));
  page.on("request", (r) => /^(data|blob):/.test(r.url()) || unexpected.push(r.url()));
  await page.setContent("<style>p { color: red; font-size: 90px }</style><main>The app</main>");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const before = await page.evaluate(() => document.documentElement.outerHTML);
  const make = async (files) => {
    const made = await page.evaluate((files) => window.make(files), base64(files));
    return { ...made, bytes: Buffer.from(made.data, "base64") };
  };

  const each = await make(deck);
  assert.equal(each.name, "One of each.pptx");
  assert.deepEqual(each.lost, [{ kind: "picture", name: "media/gone.png" }]);
  checkDeck(each.bytes);
  assert.ok((await make(deck)).bytes.equals(each.bytes), "The same deck makes the same file");

  checkPlaces((await make(placed)).bytes);
  const odd = openOffice((await make(awkward)).bytes);
  assert.equal(said(odd.get("ppt/slides/slide1.xml")), "Before|1|2|3|4|After");
  assert.match(said(odd.get("ppt/notesSlides/notesSlide1.xml")), /^Say this &amp; that$/);

  const from = fileURLToPath(new URL("../../../examples/slides/", import.meta.url));
  const paths = ["deck.json", ...readdirSync(join(from, "slides")).map((name) => "slides/" + name)];
  const example = await make(Object.fromEntries(paths.map((path) => [path, readFileSync(join(from, path))])));
  assert.deepEqual([example.name, example.lost], ["Q3 plan.pptx", []]);
  const parts = openOffice(example.bytes);
  assert.equal(said(parts.get("ppt/slides/slide1.xml")), "Planning|Q3 plan|Three bets, one quarter.");
  assert.equal(parts.get("ppt/slides/slide2.xml").match(/nodeType="clickEffect"/g).length, 2);

  // The app's page is left as it was, and its styles stay out of the slides.
  assert.equal(await page.evaluate(() => document.documentElement.outerHTML), before);
  assert.deepEqual(unexpected, []);
  await page.close();

  const folder = mkdtempSync(join(tmpdir(), "open-relics-slides-"));
  try {
    for (const [path, value] of Object.entries(deck)) {
      mkdirSync(dirname(join(folder, "deck", path)), { recursive: true });
      writeFileSync(join(folder, "deck", path), value);
    }
    const command = fileURLToPath(new URL("../dist/office/command.js", import.meta.url));
    const printed = execFileSync(process.execPath, [command, "deck", "Mine"], { cwd: folder, encoding: "utf8" });
    assert.match(printed, /^Wrote .*Mine\.pptx \(\d+ KB\)\n {2}Pictures[^:]*: media\/gone\.png\n$/);
    checkDeck(readFileSync(join(folder, "Mine.pptx")));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  console.log("Slides as PowerPoint files, from a page and from the command, passed");
}

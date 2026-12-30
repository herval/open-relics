// Slides changed at random, in a page (layout-browser.mjs has it opened): each time the file says what's seen, and has what
// wasn't changed as it was written. What goes on a slide comes off it again, and two people at once keep what each did.
import * as change from "../dist/editor/frame/deck/change.js";
import { laidOff, laidOut, LAYOUTS, layoutOf, seen } from "../dist/editor/frame/deck/layouts.js";
import { deckFrom } from "../dist/editor/frame/deck/rules.js";
import { pulled } from "../dist/editor/frame/deck/parts.js";
import { lookOf } from "../dist/editor/frame/deck/slide.js";
import { sectionOf, withInner } from "../dist/editor/frame/deck/source.js";
import { rewritten, Store } from "../dist/editor/frame/deck/store.js";
import { editors } from "../dist/editor/kinds.js";
import { numbers, together } from "./two.mjs";

const {
  anew,
  boxed,
  instead,
  markupOf,
  setAside,
  styleWith,
  tagWith,
  takenBack,
  traded,
  twice,
  unboxed,
  withAttrs,
  withMore,
  withStyle,
  without,
} = change;
const kind = editors.find(({ name }) => name === "slides");
const check = (is, what) => {
  if (!is) throw new Error(what);
};
const look = (files) =>
  lookOf(deckFrom(new Map(Object.entries(files).map(([path, x]) => [path, path === "deck.json" ? JSON.parse(x) : x]))));

/** How a tag and a style are written, with what was in them as it was. */
export function written() {
  const all = [
    [tagWith("<IMG SRC=a ALT=b>", "alt", "c"), '<IMG SRC=a ALT="c">'],
    [tagWith("<img src='a' />", "alt", 'An "a"'), `<img src='a' alt="An &quot;a&quot;" />`],
    [tagWith("<img alt=>", "style", "a: b"), '<img alt="" style="a: b">'],
    [tagWith("<img alt>", "alt", "c"), '<img alt="c">'],
    [tagWith("<br/>", "class", "a"), '<br class="a"/>'],
    [tagWith("<p class='a' id=b>", "class", "c"), "<p class='c' id=b>"],
    [tagWith("<p class='a'>", "class", "it's"), `<p class="it's">`],
    [tagWith("<p title='style=\"x\"'>", "style", "a: b"), `<p title='style="x"' style="a: b">`],
    // Only the first of two counts.
    [tagWith("<p id=a b id=c>", "id", null), "<p b>"],
    [styleWith("", { left: "3px", top: "0" }), "left: 3px; top: 0"],
    [styleWith("color:red;", { left: "3px" }), "color:red;left:3px;"],
    [styleWith("LEFT: 2px; color: red", { left: null }), "color: red"],
    [styleWith("left: 2px", { left: null }), null],
    [styleWith("background: url('a;left:b.png')", { left: "2px" }), "background: url('a;left:b.png'); left: 2px"],
    [styleWith("content: 'it\\'s; '; left: 1px", { left: "2px" }), "content: 'it\\'s; '; left: 2px"],
  ];
  for (const [is, to] of all) check(is === to, `${is} instead of ${to}`);
}

/** A copy has ids of its own, and what it names by them is in it. */
export function copied() {
  const chart = `<svg id="chart" viewBox="0 0 90 90" role="img" aria-labelledby="name more"><title id=name>Sales</title><desc id='more'>By month</desc>
    <defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient><linearGradient id="g2" xlink:href="#g"/>
      <clipPath id="c-1"><rect id="r" width="9" height="9"/></clipPath><marker id="m"><path d="M0 0L9 9"/></marker></defs>
    <style>#r { fill: url(#g) } .a { stroke: url("#g2") }</style>
    <use href="#r" fill="url(#g)" style="stroke: url('#g2'); marker-end: url(&quot;#m&quot;)"/>
    <path class="a" d="M0 0L9 9" clip-path="url( #c-1 )" marker-end='url("#m")' stroke="#g"/><a href="#s2">#g</a></svg>`;
  const slide = `<section id="s">\n  ${chart}\n  <p id="g-2">After it</p>\n</section>`;
  const names = (el) => [el, ...el.querySelectorAll("*")].flatMap((x) => x.id || []);
  // What each names, by where that is in the drawing.
  const named = (el) =>
    [el, ...el.querySelectorAll("*")].flatMap((x) =>
      [...x.attributes, ...(x.localName === "style" ? [{ name: "", value: x.textContent }] : [])].flatMap(
        ({ name, value }) => {
          const all = name.startsWith("aria-")
            ? value.split(" ")
            : [...value.matchAll(/#([\w-]+)/g)].map(([, id]) => id);
          if (name === "id" || name === "stroke") return [];
          return all.map((id) => [...el.querySelectorAll("*")].findIndex((x) => x.id === id));
        },
      ),
    );
  let html = slide;
  const section = sectionOf(html);
  const svg = section.querySelector("svg");
  const was = named(svg);
  check(was.length === 13 && was.filter((at) => at < 0).length === 1, `It names ${was}`);
  for (let i = 0; i < 3; i++) html = twice(html, section, svg);
  const now = sectionOf(html);
  check(now.isEqualNode(section), `The file isn't what's seen\n${html}`);
  const all = [...now.querySelectorAll("svg")];
  const ids = names(now);
  check(all.length === 4 && new Set(ids).size === ids.length, `An id twice: ${ids}`);
  for (const one of all) check(String(named(one)) === String(was), `It names ${named(one)}, not ${was}\n${html}`);
  check(html.startsWith(slide.slice(0, slide.indexOf("</svg>"))), `The first one is another one\n${html}`);
  check(
    all.every((one) => one.querySelector("path.a").getAttribute("stroke") === "#g"),
    "What only looks like one",
  );
  // Taken out and put in again, it's the same.
  const back = sectionOf(slide);
  const own = markupOf(slide, back, back.querySelector("svg"));
  const less = without(slide, back, back.querySelector("svg"));
  check(own === chart, `Written anew: ${own}`);
  check(withMore(less, back, anew(own, back), null) === slide, "Cut and pasted, it isn't the same");
}

/** What somebody has dragged goes back to its place in each layout, and to where it was dragged without. */
export async function dragged() {
  const items = Array.from({ length: 8 }, (_, i) => `<li>Item ${i + 1}</li>`).join("");
  const cards = Array.from({ length: 4 }, (_, i) => `<div>Card ${i + 1}</div>`).join("");
  for (const body of [
    `<ul style="position: relative; left: 300px; top: 200px">${items}</ul>`,
    `<div style="display: flex; position: relative; left: 300px; top: 200px">${cards}</div>`,
  ]) {
    const files = {
      "deck.json": '{ "v": 1, "order": ["s"] }\n',
      "slides/s.html": `<section id="s">\n  <h2>Heading</h2>\n  ${body}\n</section>\n`,
    };
    const all = look(files);
    let n = 0;
    for (const layout of Object.keys(LAYOUTS)) {
      const now = await laidOut(all, files["slides/s.html"], 1, layout);
      if (!now) continue;
      n++;
      const { style } = sectionOf(now).querySelector("ul,h2 ~ div,[data-or-box] > div:not([data-or-box])");
      check(!style.left && !style.top, `Out of its place in ${layout}: ${style.cssText}`);
      check(laidOff(now) === files["slides/s.html"], `Not as it was after ${layout}`);
    }
    check(n >= 3, `Only ${n} layouts`);
  }
}

const NINE = {
  "deck.json": '{ "v": 1, "order": ["s"] }\n',
  "slides/s.html": `<section id="s">
  <h2 data-n="1">1 a heading</h2>
  <p data-n="2">2 some words</p>
  <ul data-n="3">
    <li data-n="4">4 rope</li>
    <li data-n="5">5 lamp</li>
    <li data-n="6">6 chart</li>
  </ul>
  <p data-n="7">7 some more words</p>
  <h3 data-n="8">8 another heading</h3>
  <p data-n="9">9</p>
</section>
`,
};
/**
 * Two people in one slide who both move its parts and type in them, a list's items too. In every third one there are two
 * columns now and then.
 */
export async function moved(seed) {
  const [id, files, layouts] = ["s", NINE, seed % 3 === 0];
  const path = `slides/${id}.html`;
  const app = seed % 2 ? "state" : "server";
  const on = together(kind, Store, files, app, seed);
  const all = look(files);
  const typed = new Map();
  for (let i = 0; i < 40; i++) {
    const who = Math.floor(on.chance() * 2);
    const { store } = on.people[who];
    const html = store.rows.get(path);
    const section = sectionOf(html);
    const parts = [...section.querySelectorAll("[data-n]")];
    const el = on.pick(parts);
    const beside = [el.previousElementSibling, el.nextElementSibling].filter((x) => x?.dataset.n);
    if (layouts && on.chance() < 0.15) {
      const own = laidOff(html);
      const now = layoutOf(section) ? own : await laidOut(all, own, 1, "columns");
      if (now) store.edit(rewritten(id, now));
    } else if (beside.length && on.chance() < 0.5) {
      const [a, b] = [el, on.pick(beside)].sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
      store.edit(rewritten(id, change.traded(html, section, a, b)));
    } else if (el.localName !== "ul") {
      const word = `w${i + 10}`; // none that another one begins with
      if (store.edit(rewritten(id, withInner(html, section, el, `${el.innerHTML} ${word}`))))
        typed.set(word, el.dataset.n);
    }
    for (let k = Math.floor(on.chance() * 8); k > 0; k--) on.turn();
  }
  on.settle();
  const [mine, theirs] = on.people.map(({ store }) => store.rows.get(path));
  const say = (problem) => `${problem}: ${seed} (${app})\n${mine}\n---\n${theirs}\n---\n${on.kept[path]}`;
  check(mine === theirs && mine === on.kept[path], say("Not the same for both"));
  const section = sectionOf(mine);
  check(section, say("Not a slide any more"));
  for (let n = 1; n <= 9; n++) {
    const { length } = section.querySelectorAll(`[data-n='${n}']`);
    check(length === 1, say(`${length} of part ${n}`));
  }
  for (const [word, n] of typed) {
    const at = [...section.querySelectorAll("[data-n]")].flatMap((el) =>
      el.localName === "ul" ? [] : el.textContent.split(" ").flatMap((x) => (x === word ? [el.dataset.n] : [])),
    );
    check(at.join() === n, say(`“${word}”, typed in ${n}, is in ${at.join() || "none"}`));
  }
  return on.kept;
}

/** In two columns, what's under a heading starts as far below it as before, and both columns start there. */
export async function rooms() {
  const looks = [
    "h2, p, ul, div { margin: 0 } .first { margin-top: 64px }",
    "h2 { margin: 0 0 40px } p, div { margin: 30px 0 }",
    "h2 { margin: 0 0 30px } .first { margin-top: -20px }",
    "section { display: flex; flex-direction: column; gap: 20px } h2, p { margin: 0 } p { margin-top: 10px } .first { margin-top: 64px }",
  ];
  const bodies = [
    '<p class="first">One</p>\n  <p>Two</p>',
    '<div class="first"><p>One</p><p>Two</p></div>',
    '<div class="first"><p>One</p></div>\n  <div><p>Two</p></div>',
    '<ul class="first"><li>One</li></ul>\n  <p>Two</p>\n  <p>Three</p>',
  ];
  const top = (el) => el.getBoundingClientRect().top - el.closest("section").getBoundingClientRect().top;
  for (const css of looks)
    for (const body of bodies) {
      const html = `<section id="s">\n  <h2>Heading</h2>\n  ${body}\n</section>\n`;
      const all = look({ "deck.json": "{}", "deck.css": `section { padding: 100px } ${css}`, "slides/s.html": html });
      const was = await seen(all, html, 1, ({ section }) => top(section.querySelector(".first")));
      const now = await laidOut(all, html, 1, "columns");
      const both = await seen(all, now, 1, ({ section }) =>
        [...section.querySelectorAll("[data-or-box=column] > :first-child")].map(top),
      );
      check(both.length === 2 && both.every((y) => Math.abs(y - was) < 1), `${both} instead of ${was}: ${css}\n${now}`);
    }
}

/** A side that's pulled goes with the pointer, and all the others stay. */
export function pulls() {
  const thin = { x: 100, y: 500, w: 600, h: 4, turn: 0 };
  const same = (is, to, what) =>
    check(
      Object.entries(to).every(([k, n]) => Math.abs(is[k] - n) < 1e-6),
      `${what}: ${JSON.stringify(is)}`,
    );
  same(pulled(thin, "e", [50, 9], false), { ...thin, w: 650 }, "A line, by its right side");
  same(pulled(thin, "w", [50, 9], false), { ...thin, x: 150, w: 550 }, "By its left one");
  same(pulled(thin, "e", [-900, 0], false), { ...thin, w: 40 }, "As short as it gets");
  same(pulled({ ...thin, w: 30, h: 90 }, "s", [0, 20], false), { ...thin, w: 30, h: 110 }, "A narrow one, by its foot");
  same(pulled({ ...thin, w: 30 }, "e", [0, 0], false), { ...thin, w: 30 }, "One that's small, and not pulled yet");
  // One that keeps its shape gets no smaller than that on its longer side.
  const sign = { x: 0, y: 0, w: 60, h: 20, turn: 0 };
  same(pulled(sign, "se", [30, 0], true), { ...sign, w: 90, h: 30 }, "A picture");
  same(pulled(sign, "se", [-50, -50], true), { ...sign, w: 40, h: 40 / 3 }, "A small one");
}

// Each part has its number in single quotes, which the browser wouldn't write.
const ODD = [
  `<!-- one --><section id="s" class='plain' DATA-X="1">
  <h1 data-n='1' style='color:red;'>One &amp; <em>only</em></h1>
  <UL data-n='2' class=big>
    <li class=one>Ana&rsquo;s point<br/>in two lines
    <LI>Second &copy;
  </UL><p data-n='3'>Right after it</p>
  <div data-n='4' style="background:url('x;y.png');padding:1px"><p data-n='5'>In a box</p><p data-n='6' style = "margin : 0">And another</p></div>
  <img data-n='7' src=media/a.png alt>
  <aside>Say &lt;this&gt;</aside>
</section><!-- two -->
`,
  `<section id="s">\r\n\t<h2 data-n='1'>Lines that end as in Windows</h2>\r\n\t<p data-n='2' id=p style="">Two</p>\r\n\t<img\r\n\t  data-n='3'\r\n\t  src='media/a.png'\r\n\t  alt='A "dot"' />\r\n\t<pre data-n='4'>\r\none\r\n  two</pre>\r\n</section>\r\n`,
  `<section id="s"><h2 data-n='1'>All in one line</h2><p data-n='2'>Two</p><div data-n='3'><span>3</span></div><p data-n='4'>Four</p></section>`,
  `<section id="s">
  <svg data-n='1' viewBox="0 0 9 9" width=90><g><path d="M0 0L9 9"/></g></svg>
  <x-embed data-n='2' title="Live"><template><p>inside</p></template></x-embed>

  <!-- </p> not an end -->
  <table data-n='3'><tr><td>1<td>2</table>
  <p data-n='4'>Last</p></section>`,
];
/** -> the file after each. */
export function random(seeds) {
  const made = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const chance = numbers(seed * 7919);
    const pick = (list) => list[Math.floor(chance() * list.length)];
    let html = ODD[seed % ODD.length];
    const did = [];
    for (let i = 0; i < 12; i++) {
      const section = sectionOf(html);
      const parts = [...section.querySelectorAll("[data-n]")];
      const el = pick(parts);
      if (!el) break;
      const next = el.nextElementSibling?.matches("[data-n]") ? el.nextElementSibling : null;
      const n = Math.floor(chance() * 900);
      // What takes it back again, where something does.
      const acts = {
        style: () => withStyle(html, section, el, { position: "relative", left: `${n}px`, color: null }),
        said: () => withAttrs(html, section, el, { "aria-label": `It's "${n}" & <b>`, title: n % 2 ? null : "" }),
        typed: () => (el.matches("h1,h2,p") ? withInner(html, section, el, `${el.innerHTML} ${n}`) : html),
        without: () => (parts.length > 2 ? without(html, section, el) : html),
        twice: () => [twice(html, section, el), (now, s, at) => without(now, s, at(el.nextElementSibling))],
        instead: () => instead(html, section, el, `<p data-n='9'>Instead &amp; ${n}</p>`),
        more: () => [
          withMore(html, section, `<img data-n='8' src="media/a.png" alt="">`, el),
          (now, s, at) => without(now, s, at(el.nextElementSibling)),
        ],
        first: () => [
          withMore(html, section, `<p data-n='8'>First</p>`, null),
          (now, s) => without(now, s, s.firstElementChild),
        ],
        traded: () =>
          next ? [traded(html, section, el, next), (now, s, at) => traded(now, s, at(next), at(el))] : html,
        boxed: () => [
          boxed(html, section, el, next ?? el, '<div class="b">'),
          (now, s, at) => unboxed(now, s, at(el.parentElement)),
        ],
        aside: () =>
          el.hasAttribute(change.WAS)
            ? html
            : [setAside(html, section, el, n % 3 ? `left: ${n}px` : null), (now, s, at) => takenBack(now, s, at(el))],
      };
      const what = pick(Object.keys(acts));
      did.push(`${what} ${el.localName} ${el.dataset.n}`);
      const say = (problem) => `${problem}: ${seed}: ${did.join(", ")}\n${html}\n→\n${now}`;
      const [now, back] = [acts[what]()].flat();
      const there = sectionOf(now);
      check(there?.isEqualNode(section), say("The file isn't what's seen"));
      check(!now.includes('data-n="'), say("Written anew"));
      for (const x of there.querySelectorAll("[data-n]"))
        check(now.includes(markupOf(now, there, x)), say(`Part ${x.dataset.n} isn't found`));
      if (back) {
        const path = [];
        const at = (x) => {
          path.length = 0;
          for (let e = x; e !== section; e = e.parentElement) path.unshift([...e.parentElement.children].indexOf(e));
          return path.reduce((e, i) => e.children[i], there);
        };
        const was = back(now, there, at);
        check(was === html, `${say("It doesn't come off again")}\n→\n${was}`);
      }
      made.push(now);
      html = now;
    }
  }
  return made;
}

/** Every layout of every slide on and off again, with something typed in it meanwhile. -> the deck with each. */
export async function laid(files) {
  const [made, all] = [[], look(files)];
  for (const [path, html] of Object.entries(files)) {
    if (!path.startsWith("slides/")) continue;
    for (const layout of Object.keys(LAYOUTS)) {
      const now = await laidOut(all, html, 1, layout);
      if (!now) continue;
      const say = (problem) => `${problem}: ${path} as ${layout}\n${html}\n→\n${now}`;
      check(layoutOf(sectionOf(now)) === layout, say("Not marked"));
      check(laidOff(now) === html, `${say("Not as it was")}\n→\n${laidOff(now)}`);
      check((await laidOut(all, html, 1, layout)) === now, say("Not the same again"));
      // The same words typed in both.
      const typed = (html) => {
        const section = sectionOf(html);
        const el = [...section.querySelectorAll("h1,h2,h3,p,li,td")].find((x) => x.textContent.trim());
        return el ? withInner(html, section, el, `${el.innerHTML} &amp; more`) : html;
      };
      check(laidOff(typed(now)) === typed(html), say("What's typed isn't kept"));
      made.push({ ...files, [path]: now });
    }
  }
  return made;
}

const tags = ["h1", "p", "p", "h2", "p", "p"];
const SIX = {
  "deck.json": '{ "v": 1, "order": ["s"] }\n',
  "slides/s.html": `<section id="s">\n${tags.map((tag, i) => `  <${tag} data-n='${i + 1}'>${i + 1} says</${tag}>\n`).join("")}</section>\n`,
};
/** Two people in one slide, each with three parts of their own. In every third one, one of them tries its layouts too. */
export async function two(seed) {
  const [id, files, layouts] = ["s", SIX, seed % 3 === 0];
  const path = `slides/${id}.html`;
  const app = seed % 2 ? "state" : "server"; // a deck has no rows that an app could keep by themselves
  const on = together(kind, Store, files, app, seed);
  const all = look(files);
  const last = new Map();
  for (let i = 0; i < 40; i++) {
    const who = Math.floor(on.chance() * 2);
    const { store } = on.people[who];
    const html = store.rows.get(path);
    const section = sectionOf(html);
    const n = Math.floor(on.chance() * 900);
    if (layouts && !who && on.chance() < 0.3) {
      const own = laidOff(html);
      const now = on.chance() < 0.3 ? own : await laidOut(all, own, 1, on.pick(Object.keys(LAYOUTS)));
      if (now) store.edit(rewritten(id, now));
    } else {
      const part = on.pick(who ? [4, 5, 6] : [1, 2, 3]);
      const el = section.querySelector(`[data-n='${part}']`);
      const isWords = on.chance() < 0.5;
      const now = isWords
        ? withInner(html, section, el, `${part} says ${n}`)
        : withStyle(html, section, el, { position: "relative", left: `${n}px` });
      if (store.edit(rewritten(id, now))) last.set(`${part} ${isWords}`, isWords ? `${part} says ${n}` : `${n}px`);
    }
    for (let k = Math.floor(on.chance() * 8); k > 0; k--) on.turn();
  }
  on.settle();
  const [mine, theirs] = on.people.map(({ store }) => store.rows.get(path));
  const say = (problem) => `${problem}: ${seed} (${app})\n${mine}\n---\n${theirs}\n---\n${on.kept[path]}`;
  check(mine === theirs && mine === on.kept[path], say("Not the same for both"));
  const section = sectionOf(mine);
  check(section, say("Not a slide any more"));
  for (const part of [1, 2, 3, 4, 5, 6]) {
    const els = section.querySelectorAll(`[data-n='${part}']`);
    check(els.length === 1, say(`${els.length} of part ${part}`));
    const words = last.get(`${part} true`);
    check(!words || els[0].textContent === words, say(`Part ${part} doesn't say “${words}”`));
    // A layout sets that aside.
    const left = layouts ? "" : last.get(`${part} false`);
    check(!left || els[0].style.left === left, say(`Part ${part} isn't at ${left}`));
  }
  return on.kept;
}

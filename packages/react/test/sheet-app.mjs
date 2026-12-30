// The sheet editor in an app, for its browser tests: its cells by their addresses, and what's in its files.
import assert from "node:assert/strict";
import { editorApp } from "./editor-app.mjs";
import { example } from "./packages.mjs";

export const charts = example("sheet-charts", "sheet.json", "rows.json");
export const shapeOf = (files) => JSON.parse(files["sheet.json"]);
export const same = (on, times, what = "Undone") =>
  on.undo(times).then(() => on.until((now) => assert.deepEqual(now, on.was), what));

// A sheet as it's drawn, in a page that has an editor or a reader: each cell by its row and column, and each chart.
export function drawn(body, by) {
  const cells = {};
  const look = (el, words, row, column) => {
    const { textAlign, backgroundColor, color, fontWeight, direction } = getComputedStyle(el);
    const chips = [...words.querySelectorAll("span")].filter((s) => getComputedStyle(s).borderRadius === "6px");
    const ticks = [...words.querySelectorAll(".tick, input")].map((x) => x.checked ?? x.classList.contains("is-on"));
    // The reader has a sign before what a formula comes to, and the editor a box for a tick there isn't yet.
    const text = words.innerText.replace(/^ƒ\s*/, "").trim();
    if (!text && !ticks.includes(true) && /^rgb\(255, 255, 255\)$/.test(backgroundColor)) return;
    // Where words that are written from the right begin, and where they are in their cell.
    let from;
    if (/[\u0590-\u08ff]/.test(text)) {
      const all = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
      const rects = [];
      for (let node = all.nextNode(); node; node = all.nextNode())
        for (let i = 0; i < node.data.length; i++) {
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          rects.push(range.getBoundingClientRect());
        }
      const [cell, lefts, rights] = [el.getBoundingClientRect(), rects.map((r) => r.left), rects.map((r) => r.right)];
      const gaps = [Math.min(...lefts) - cell.left, cell.right - Math.max(...rights)];
      from = [rects[0].left > rects.at(-1).left ? "right" : "left", gaps[0] > gaps[1] ? "right" : "left"];
    }
    cells[`${row}:${column}`] = {
      text,
      from,
      side: { start: "left", end: "right", "-webkit-auto": "left" }[textAlign] ?? textAlign,
      background: backgroundColor,
      color: el.querySelector(".or-error") || el.matches(".is-bad") ? "red" : color,
      bold: Number(fontWeight) > 550,
      chips: chips.map((s) => [s.innerText, getComputedStyle(s).backgroundColor]),
      ticks: ticks.filter(Boolean),
    };
  };
  if (by === "editor")
    for (const el of body.querySelectorAll("[aria-colindex]"))
      look(el, el, el.parentElement.getAttribute("aria-rowindex"), el.getAttribute("aria-colindex"));
  else {
    const taken = new Set();
    body.querySelectorAll("tbody tr").forEach((tr, y) => {
      let x = 0;
      for (const el of [...tr.children].slice(1)) {
        while (taken.has(`${y}:${x}`)) x++;
        for (let i = 0; i < el.rowSpan; i++) for (let j = 0; j < el.colSpan; j++) taken.add(`${y + i}:${x + j}`);
        look(el, el, String(y + 1), String(x + 1));
      }
    });
  }
  const marks = (el) => [
    el.tagName,
    [...el.attributes].map((a) => `${a.name}=${a.value}`).sort(),
    [...el.childNodes].map((n) => (n.nodeType === 1 ? marks(n) : n.data)),
  ];
  const charts = [...body.querySelectorAll(by === "editor" ? ".chart" : ".or-sheet-chart")].map((el) => ({
    title: el.querySelector("figcaption")?.innerText,
    legend: [...el.querySelectorAll(".or-legend span")].map((s) => s.innerText),
    size: [el.offsetWidth, el.offsetHeight],
    marks: marks(el.querySelector("svg")),
  }));
  return { cells, charts };
}

/** -> `open(name, files, props, page)`, for a sheet that's open in a page of its own. */
export async function sheetApp(browser) {
  const app = await editorApp(browser);
  return async function open(name, files, ...how) {
    const on = await app(name, files, ...how);
    const { page, frame } = on;
    const [props] = how;
    await frame.locator('#tabs [aria-selected="true"]').waitFor({ state: props?.unseen ? "attached" : "visible" });
    const place = (a1) => {
      const [, letters, row] = /^([A-Z]+)(\d+)$/.exec(a1);
      return [row, [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)];
    };
    const cell = (a1) => {
      const [row, column] = place(a1);
      return frame.locator(`[aria-rowindex="${row}"] > [aria-colindex="${column}"]`);
    };
    return {
      ...on,
      was: await on.now(),
      cell,
      letter: (x) => frame.locator(`.hd > .l:nth-child(${place(`${x}1`)[1] + 1})`),
      number: (row) => frame.locator(`[aria-rowindex="${row}"] > .g`),
      at: (a1) => on.until(async () => assert.equal(await frame.locator("#name").innerText(), a1), "The cell it's at"),
      says: (a1, words) => cell(a1).getByText(words, { exact: true }).waitFor(),
      async type(a1, text) {
        await cell(a1).click();
        await page.keyboard.type(text);
        await page.keyboard.press("Enter");
      },
      async menu(what, ...items) {
        await what.click({ button: "right" });
        // One may say what it's at after its name.
        for (const name of items) await frame.locator('[role^="menuitem"]', { hasText: name }).first().click();
      },
    };
  };
}

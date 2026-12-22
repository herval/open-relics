import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  dashboard,
  quiz,
  defineReader,
  RelicView,
  selectMarker,
  readGrid,
  savedData,
  readQuiz,
  grade,
  isRight,
  BarChart,
  Table,
} from "@open-relics/react";

const example = (file) => readFileSync(new URL("../../../examples/" + file, import.meta.url), "utf8");
const gridText = example("dashboard-grid/dashboard.json");
const quizText = example("quiz/quiz.json");
const study = readQuiz(quizText);
const grid = { "dashboard.json": gridText };
const quizFiles = { "quiz.json": quizText, "index.html": example("quiz/index.html") };
const draw = (files, readers = [dashboard, quiz], host) => renderToStaticMarkup(h(RelicView, { files, readers, host }));

test("the repository grid keeps saved panels when a dataset is unavailable", () => {
  const markup = draw(grid);
  assert.match(markup, /99\.95/);
  assert.match(markup, /\+0\.02/);
  assert.match(markup, /Dataset unavailable/);
  assert.match(markup, /412/);
  assert.match(markup, /data-status="warn"/);
  assert.match(markup, /aria-sort="descending"/);
  assert.match(markup, /aria-pressed="true">api</);
  assert.doesNotMatch(markup, /trace\.http|datadog|>All</);
});
test("the draft reader is opt-in and the host alone renders fallback pages", () => {
  assert.match(draw(quizFiles), /Question 1 of 5/);
  assert.match(draw(quizFiles), /Flashcards/);
  assert.equal(
    draw(quizFiles, [dashboard], { renderPage: (files) => (files === quizFiles ? "Page host" : "Wrong files") }),
    "Page host",
  );
  assert.doesNotMatch(draw(quizFiles, []), /<script|<iframe|fetch\(/);
  assert.match(draw({ "quiz.json": "{", "index.html": "<script>unsafe</script>" }), /Cannot open quiz.json/);
});
test("1.0 markers keep precedence over registered drafts, including unsupported stable types", () => {
  const all = {
    ...quizFiles,
    "doc.md": "",
    "dashboard.json": "",
    "board.json": "",
    "deck.json": "",
    "canvas.json": "",
    "sheet.json": "",
  };
  for (const marker of [
    "canvas.json",
    "deck.json",
    "sheet.json",
    "board.json",
    "dashboard.json",
    "doc.md",
    "quiz.json",
    "index.html",
  ]) {
    assert.equal(selectMarker(all, [quiz, dashboard]), marker);
    delete all[marker];
  }
  assert.match(draw({ ...quizFiles, "sheet.json": "{}" }), /No reader for sheet.json/);
});
test("a new marker needs only a registered reader and can use adjacent files", () => {
  const note = defineReader({
    marker: "letter.json",
    read: JSON.parse,
    View: ({ model, files }) => h("b", null, files[model.body]),
  });
  assert.equal(draw({ "letter.json": '{"body":"file.txt"}', "file.txt": "<Hello>" }, [note]), "<b>&lt;Hello&gt;</b>");
});
test("saved filter overrides inherit fields and leave the original file intact", () => {
  const panel = { id: "n", type: "metric", data: { value: 20, unit: "ms", per: { region: { West: { value: 0 } } } } };
  assert.equal(savedData(panel, { region: "West" }).value, 0);
  assert.equal(savedData(panel, { region: "West" }).unit, "ms");
  assert.equal(savedData(panel, { region: null }).value, 20);
  assert.equal(panel.data.value, 20);
});
test("table filters accept both arrays and records", () => {
  const panel = {
    id: "t",
    type: "table",
    data: { columns: ["Region"], rows: [["West"], ["East"], { Region: "West" }], match: { place: "Region" } },
  };
  assert.deepEqual(savedData(panel, { place: "West" }).rows, [["West"], { Region: "West" }]);
  assert.equal(panel.data.rows.length, 3);
});
test("a time filter offers the named ranges without a null range", () => {
  const model = {
    datasets: {},
    params: { range: "7d" },
    panels: [{ id: "range", type: "filter", data: { kind: "time", values: ["24h", "7d"] } }],
  };
  const html = draw({ "dashboard.json": JSON.stringify(model) });
  assert.match(html, /aria-pressed="true">7d</);
  assert.doesNotMatch(html, />All</);
});
test("status and meter cells are display values, including on record rows", () => {
  const table = {
    columns: ["Name", "Progress"],
    rows: [{ Name: { text: "Beta", status: "ok" }, Progress: { meter: 20 } }, ["Alpha", 4]],
    sort: "Name",
  };
  const markup = renderToStaticMarkup(h(Table, { data: table }));
  assert.ok(markup.indexOf("Alpha") < markup.indexOf("Beta"));
  assert.match(markup, /<meter[^>]*value="20"[^>]*><\/meter>\s*20%/);
});
test("a bar chart labels signed values, zero and missing data", () => {
  const data = { x: ["A", "B", "C"], series: [{ name: "Count", values: [-5, 0, null] }] };
  const html = renderToStaticMarkup(h(BarChart, { data }));
  assert.match(html, /A, Count -5/);
  assert.match(html, /B, Count 0/);
  assert.match(html, /C, Count —/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});
test("unknown panels stay in the model without hiding known panels or running HTML", () => {
  const model = JSON.parse(gridText);
  model.panels.push(
    { id: "next", type: "future", extra: 7 },
    { id: "code", type: "html", data: { html: "<script>unsafe</script>" } },
  );
  const text = JSON.stringify(model);
  assert.equal(JSON.stringify(readGrid(text)), text);
  const markup = draw({ "dashboard.json": text });
  assert.match(markup, /Unsupported panel/);
  assert.match(markup, /99\.95/);
  assert.doesNotMatch(markup, /<script|unsafe/);
});
test("only supported panels wait for a named dataset", () => {
  const files = {
    "dashboard.json": JSON.stringify({
      datasets: { a: {} },
      panels: [
        { id: "n", title: "Visits", type: "metric", dataset: "a" },
        { id: "x", type: "future", dataset: "a" },
      ],
    }),
  };
  const html = draw(files, [dashboard], { query: async () => ({}) });
  assert.match(html, /Visits/);
  assert.match(html, /Unsupported panel · future/);
  assert.equal(html.match(/Loading data/g)?.length, 1);
});
test("duplicate IDs, missing datasets and out-of-range answers are rejected", () => {
  const p = { id: "x", type: "chart" };
  assert.throws(
    () => readGrid(JSON.stringify({ datasets: {}, panels: [{ ...p, dataset: "missing" }] })),
    /Unknown dataset/,
  );
  assert.throws(() => readGrid(JSON.stringify({ datasets: {}, panels: [p, p] })), /duplicate/);
  const q = study.questions[0];
  assert.throws(() => readQuiz(JSON.stringify({ questions: [q, q] })), /duplicate/);
  assert.throws(() => readQuiz(JSON.stringify({ questions: [{ ...q, answer: 12 }] })), /Invalid answer/);
  assert.throws(() => readQuiz(JSON.stringify({ questions: [q], pass: 2 })), /pass mark/);
});
test("all four question kinds score by ID, with false, reversed choices and trimmed text", () => {
  const answers = {
    q1: { given: 1 },
    q2: { given: false },
    q3: { given: [2, 0] },
    q4: { given: 1 },
    q5: { given: " RELIC.JSON " },
  };
  assert.equal(grade(study, answers).score, 5);
  assert.equal(isRight(study.questions[2], [0, 0]), false);
  assert.equal(isRight(study.questions[2], [0]), false);
  assert.equal(grade(study, { ...answers, q1: { given: 0, right: true } }).score, 4);
  assert.equal("score" in grade(study, { q2: { given: false } }), false);
});
test("a resumed row uses the latest questions and never trusts a cached score", () => {
  const host = {
    readRow: (path) =>
      path === "answers/{self}" ? { answers: { q1: { given: 1, right: false } }, score: 99 } : undefined,
  };
  assert.match(draw(quizFiles, [quiz], host), /Question 2 of 5/);
  assert.match(draw(quizFiles, [quiz]), /Question 1 of 5/);
});
test("cards-only packages open a saved review without questions", () => {
  const files = { "quiz.json": JSON.stringify({ cards: study.cards }) };
  const host = { readRow: (path) => (path === "cards/{self}" ? { got: ["marker"], missed: [] } : undefined) };
  assert.match(draw(files, [quiz], host), /Card 2 of 4/);
});
test("future question kinds survive and stay out of the score", () => {
  const text = JSON.stringify({
    questions: [study.questions[1], { id: "future", kind: "audio", text: "Listen", answer: "X", extra: 42 }],
  });
  const model = readQuiz(text);
  assert.equal(JSON.stringify(model), text);
  assert.equal(grade(model, { q2: { given: false } }).score, 1);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Metric, Sparkline } from "@open-relics/react";

const view = (props) => renderToStaticMarkup(createElement(Metric, props));
const line = (values) => renderToStaticMarkup(createElement(Sparkline, { values }));

test("the standalone stylesheet covers Metric and Sparkline without the other readers", () => {
  const css = readFileSync(new URL(import.meta.resolve("@open-relics/react/metric.css")), "utf8");
  assert.match(css, /\.or-metric\b/);
  assert.match(css, /\.or-spark\b/);
  assert.doesNotMatch(css, /@import|\.or-dashboard\b/);
});
test("a zero value and a zero change remain visible", () => {
  assert.match(view({ value: 0, change: 0 }), /class="or-figure">0<.*data-tone="neutral">0</);
});
test("a missing measurement never displays as zero or includes a unit", () => {
  assert.match(view({ value: null, unit: "min" }), /or-figure">—<\/div>/);
});
test("a host supplies the formatted value and the meaning of the change", () => {
  const html = view({ value: "12,5%", change: "−5%", tone: "positive", label: "Error rate" });
  assert.match(html, /12,5%/);
  assert.match(html, /data-tone="positive">−5%/);
});
test("labels supplied as text stay text", () => {
  assert.match(view({ label: "<b>Label</b>", value: 1 }), /&lt;b&gt;Label&lt;\/b&gt;/);
});
test("an empty or isolated observation draws no line", () => {
  for (const s of [[], [2], [1, null, 3], [null, null]]) assert.equal(line(s), "");
});
test("the chart leaves gaps open and handles a flat series", () => {
  const html = line([3, 3, null, 3, 3]);
  assert.match(html, /M0.00 18.00L60.00 18.00M180.00 18.00L240.00 18.00/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});

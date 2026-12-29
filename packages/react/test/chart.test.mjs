import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BarChart, Chart } from "@open-relics/react";

const draw = (data, props = {}) => renderToStaticMarkup(createElement(Chart, { data, ...props }));
const rectangles = (html) =>
  [...html.matchAll(/<rect ([^>]+)/g)].map(([, attrs]) =>
    Object.fromEntries(
      [...attrs.matchAll(/\b(x|width|y|height)="([\d.e+-]+)"/g)].map(([, key, v]) => [key, Number(v)]),
    ),
  );

test("line charts preserve gaps, dashed comparisons, marker labels and two thresholds", () => {
  const html = draw(
    {
      x: [0, 1, 2, 3, 4],
      axis: ["Mon", "Tue", "Wed", "Thu", "Fri"],
      unit: "ms",
      times: [0, 60000, 120000, 180000, 240000],
      series: [
        { name: "Now", values: [90, 70, null, 50, 40] },
        { name: "Before", before: true, values: [150, 200, 150, 150, 180] },
      ],
      target: { value: 180, label: "bad 180 ms", tone: "bad" },
      target2: { value: 140, label: "warn 140 ms", tone: "warn" },
      markers: [{ x: 1, label: "Release" }],
    },
    {
      title: "Request duration",
      colors: ["#2468ac", "#c48140"],
      formatLabel: (v) => "Day " + v,
      formatNumber: (v) => v.toFixed(1),
      onZoom: () => {},
    },
  );
  assert.match(html, /aria-label="Request duration"/);
  assert.match(html, /d="M[\d. ]+L[\d. ]+M[\d. ]+L[\d. ]+" fill="none" stroke="#2468ac"/);
  assert.match(html, /stroke-dasharray="5 4"/);
  assert.match(html, /aria-label="Day 2, Now —, Before 150.0ms"/);
  assert.match(html, /data-zoom="true"/);
  assert.match(html, /class="or-chart-end"[^>]*>Now 40.0</);
  for (const s of ["bad 180 ms", "warn 140 ms", "Release", "Mon", "Fri"]) assert.ok(html.includes(s), s);
});

test("grouped and stacked bars position negative values on the opposite side of zero", () => {
  const series = [
    { name: "One", values: [4, -2] },
    { name: "Two", values: [-3, -1] },
  ];
  const data = { kind: "stacked", x: ["A", "B"], series };
  const stacked = draw(data);
  const [positive, negative, other, below] = rectangles(stacked);
  assert.equal(positive.x, other.x);
  assert.equal(positive.y + positive.height, other.y);
  assert.equal(negative.y + negative.height, below.y);
  assert.match(stacked, /A, One 4, Two -3, Total 1/);
  assert.match(stacked, /B, One -2, Two -1, Total -3/);
  const bars = rectangles(renderToStaticMarkup(createElement(BarChart, { data })));
  assert.ok(bars[0].x + bars[0].width < bars[2].x);
  assert.equal(bars[1].y, bars[3].y);
});

test("scatter points include a name, both units and annotations at numeric positions", () => {
  const html = draw({
    kind: "scatter",
    x_unit: "s",
    unit: "%",
    markers: [{ x: 2, label: "Baseline" }],
    series: [
      {
        name: "CPU",
        points: [
          { x: 1, y: 25, label: "Worker" },
          { x: 3, y: 0 },
        ],
      },
    ],
  });
  assert.match(html, /aria-label="Worker, x 1s, y 25%"/);
  assert.match(html, /aria-label="CPU, x 3s, y 0%"/);
  assert.match(html, /Baseline/);
  assert.equal((html.match(/<circle/g) ?? []).length, 2);
});

test("imported labels stay text and untrusted series cannot set SVG paint", () => {
  const html = draw(
    {
      series: [{ name: "<unsafe>", color: "url(https://example.net/a.svg)", values: [1, 2] }],
      target: { value: 4, tone: "url(https://example.net/b.svg)" },
      times: [9, 4],
    },
    { onZoom: () => {} },
  );
  assert.doesNotMatch(html, /<unsafe>|example\.net|data-zoom/);
  assert.match(html, /&lt;unsafe&gt;/);
});

test("a chart takes a height, a format for each series and an axis that it can say", () => {
  const data = { kind: "bar", x: ["a", "b"], series: [{ name: "Cups", values: [1, 3] }, { name: "Share", values: [0.5, 0.25] }] };
  const size = (props) => Number(draw(data, props).match(/viewBox="0 0 600 (\d+)"/)[1]);
  assert.deepEqual([size({}), size({ height: 0 }), size({ height: 300 }), size({ height: 30 })], [228, 228, 300, 120]);
  const html = draw(data, {
    formatNumber: (n) => n.toFixed(0),
    formatValue: (n, i) => (i ? n * 100 + "%" : n + " cups"),
    decimals: 0,
  });
  assert.match(html, /aria-label="b, Cups 3 cups, Share 25%"/);
  assert.deepEqual([...html.matchAll(/text-anchor="end">([^<]+)</g)].map((m) => m[1]), ["0", "1", "2", "3"]);
});

test("missing, single, constant and extreme series produce finite SVG geometry", () => {
  assert.match(draw({ series: [null, {}, { values: [NaN, null, Infinity] }] }), /No chart data/);
  for (const values of [
    [0],
    [4, 4],
    [null, 2, null],
    [Number.MIN_VALUE, 0],
    [Number.MAX_VALUE, -Number.MAX_VALUE],
  ]) {
    const html = draw({ series: [{ name: "Readings", values }] });
    assert.match(html, /<circle/);
    assert.doesNotMatch(html, /NaN|Infinity/);
  }
});

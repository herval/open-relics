import assert from "node:assert/strict";
import { test } from "node:test";
import { asTyped, dateFrom, formatFrom, numberFrom, saidOut, typed } from "../dist/editor/workbook/words.js";
import { formatNumber, marksOf } from "../dist/sheet-values.js";

const each = (cases, run) => {
  for (const [given, wanted] of cases) assert.deepEqual(run(...[given].flat()), wanted, JSON.stringify(given));
};

test("numbers are shown as a format has them", () => {
  each(
    [
      [[1234567.891, "#,##0.00"], "1,234,567.89"],
      [[-1234.5, "$#,##0.00"], "-$1,234.50"],
      [[-1234, "#,##0;(#,##0)"], "(1,234)"],
      [[1.005, "0.00"], "1.01"],
      [[2.675, "0.00E+00"], "2.68E+00"],
      [[9.996, "0.00E+00"], "1.00E+01"],
      [[1e21, "#,##0"], "1,000,000,000,000,000,000,000"],
      [[-0.004, "0.00"], "0.00"],
      [[-1, "@"], "-1"],
      [[-1.5, "General"], "-1.5"],
      [[5551234567, "(000) 000-0000"], "(555) 123-4567"],
      // Letters beside digits are words, and alone they say nothing of a number.
      [[12.5, "USD 0.00"], "USD 12.50"],
      [[3, "0 days"], "3 days"],
      [[7, "junk"], "7"],
      [[-7, '"yes";"no"'], "no"],
      // A day, up to the last one there is.
      [[45000, "mmm d, yyyy"], "Mar 15, 2023"],
      [[45000.5, "yyyy-mm-dd hh:mm:ss.000"], "2023-03-15 12:00:00.000"],
      [[5551234567, "mmm d, yyyy"], "5551234567"],
      [[-5e9, "dddd"], "-5000000000"],
      [[1.5, "[h]:mm"], "36:00"],
      // All of its digits.
      [[4111111111111111, ""], "4111111111111111"],
      [[0.1 + 0.2, ""], "0.3"],
    ],
    formatNumber,
  );
});

test("numbers are shown as a language has them, and read so", () => {
  each(
    [
      [[1234567.891, "#,##0.00", "de-DE"], "1.234.567,89"],
      [[1234567.891, "#,##0.00", "en-IN"], "12,34,567.89"],
      [[1234567.891, "#,##0.00", "ar-EG"], "١٬٢٣٤٬٥٦٧٫٨٩"],
      [[0.123, "0.0%", "de-DE"], "12,3\u00a0%"],
      [[0.123, "0.0%", "tr-TR"], "%12,3"],
      [[1.5, "", "no such place"], "1.5"],
    ],
    formatNumber,
  );
  for (const locale of ["en-US", "de-DE", "fr-FR", "en-IN", "ar-EG", "fa-IR", "tr-TR", "sv-SE", "de-CH"])
    for (const [n, format] of [
      [1234567.89, "#,##0.00"],
      [0.12, "0%"],
      [-0.125, "0.0%"],
      [-1234, "#,##0"],
    ]) {
      const says = formatNumber(n, format, locale);
      assert.deepEqual(numberFrom(says, locale)?.n, n, `${locale} ${says}`);
      assert.equal(formatNumber(n, formatFrom(n, says, locale) ?? undefined, locale), says, `${locale} ${says}`);
    }
  // Its signs aren't on most keyboards.
  assert.deepEqual([numberFrom("1.5", "ar-EG")?.n, numberFrom("1,500.5", "fa-IR")?.n], [1.5, 1500.5]);
  assert.equal(numberFrom("1.5", "de-DE"), null);
  assert.equal(marksOf("en-US").digits, null);
});

test("dates are read by the names a language has for the months", () => {
  const now = new Date(2027, 5, 1);
  each(
    [
      [["Mar 4, 2027", "en-US"], "2027-03-04"],
      [["4th of March", "en-US"], "2027-03-04"],
      [["Sept. 9 2026", "en-US"], "2026-09-09"],
      [["4. März 2027", "de-DE"], "2027-03-04"],
      [["4 de marzo de 2027", "es-ES"], "2027-03-04"],
      [["1er août 2027", "fr-FR"], "2027-08-01"],
      [["4 marca 2027", "pl-PL"], "2027-03-04"],
      [["2027年3月4日", "ja-JP"], "2027-03-04"],
      [["٤ مارس ٢٠٢٧", "ar-EG"], "2027-03-04"],
      [["4 March 2027", "de-DE"], "2027-03-04"],
      [["Feb 30, 2027", "en-US"], null],
      [["Room 4", "en-US"], null],
      [["March 4 5", "en-US"], null],
      [["4 5", "en-US"], null],
    ],
    (s, locale) => dateFrom(s, locale, now),
  );
});

test("a cell that's typed in again is as it was", () => {
  const same = [
    [4111111111111111],
    [0.12345678901234],
    [1e21],
    [1e-12],
    [-0.1],
    ["'tis the season"],
    ["=not a formula"],
    ["12"],
    ["'tis the season", { type: "text" }],
    ["=not a formula", { type: "text" }],
    ["12", { type: "text" }],
    ["'late'", { type: "dropdown", options: [{ label: "'late'" }] }],
    [0.07, { format: "0%" }],
    [4111111111111111, undefined, "de-DE"],
    [1234.5, undefined, "ar-EG"],
  ];
  for (const [cell, col, locale = "en-US"] of same)
    assert.deepEqual(typed(asTyped(cell, col, locale), col, locale).cell, cell, `${JSON.stringify(cell)} ${locale}`);
  assert.equal(asTyped(0.1 + 0.2, undefined, "en-US"), "0.3");
  assert.equal(asTyped({ markdown: "**Ship** it" }, undefined, "en-US"), "**Ship** it");
});

test("another program gets all of a number's digits, unless a format says how it's shown", () => {
  assert.equal(saidOut(0.12345678901234, undefined, "en-US"), "0.12345678901234");
  assert.equal(saidOut(0.1 + 0.2, undefined, "en-US"), "0.3");
  assert.equal(saidOut({ formula: "=1/3", value: 1 / 3 }, undefined, "de-DE"), "0,3333333333333333");
  assert.equal(saidOut(1 / 3, { format: "0.00" }, "en-US"), "0.33");
  assert.equal(saidOut({ formula: "=1/3", value: 1 / 3, format: "0%" }, undefined, "en-US"), "33%");
});

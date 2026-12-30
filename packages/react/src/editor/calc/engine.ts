// The spreadsheet engine that a sheet's formulas are calculated with: Formualizer's WebAssembly, and RE2 for the functions
// that take a pattern. Both are in the calculator's worker alone (worker.ts).

import * as glue from "formualizer/pkg/formualizer_wasm_bg.js";
import { Workbook as Made } from "formualizer";
import { RE2JS } from "re2js";
import type { Patterns, Registers } from "./functions.js";

/** Rows and columns from 1, both ends included. */
export interface Extent {
  startRow: number;
  endRow: number;
  startColumn: number;
  endColumn: number;
}
/** What of Formualizer's workbook is used here. Its rows and columns count from 1. */
export interface Workbook extends Registers {
  addSheet(name: string): void;
  setValues(sheet: string, row: number, column: number, rows: unknown[][]): unknown;
  setValue(sheet: string, row: number, column: number, value: unknown): void;
  /** Values, wherever they are. In one go: each that's set alone is news to all that goes by it. */
  setCells(sheet: string, cells: readonly (readonly [row: number, column: number, value: unknown])[]): unknown;
  setFormula(sheet: string, row: number, column: number, formula: string): void;
  evaluateAllWithDelta(options: { maxDeltaRecords: number }): { changed: ({ sheet: string } & Extent)[] };
  inspectCell(cell: { sheet: string; row: number; column: number }): {
    cell: {
      formula: string | null;
      value: unknown;
      spill: null | { role: "anchor"; extent: Extent } | { role: "member"; anchor: { row: number; column: number } };
    };
  };
  sheet(name: string): SheetOf;
  free(): void;
}
export interface SheetOf {
  getValue(row: number, column: number): unknown;
  free(): void;
}
/** The longest that one calculation may take. */
export const LIMIT = 5000; // ms
export interface Engine {
  /** Of its own JSON: `new` makes one with a sheet that can't be taken out. */
  fromJsonWithOptions(json: string, options: object): Workbook;
  patterns: Patterns;
}
/** A workbook with one sheet in it, by its name. */
export const workbook = (engine: Engine, sheet: string, options: object): Workbook =>
  engine.fromJsonWithOptions(JSON.stringify({ version: 1, sheets: { [sheet]: { cells: [] } } }), options);
/** Starts it, with the bytes of its WebAssembly. */
export function start(wasm: BufferSource): Engine {
  const imports = { "./formualizer_wasm_bg.js": glue as unknown as WebAssembly.ModuleImports };
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(wasm), imports);
  glue.__wbg_set_wasm(exports);
  (exports.__wbindgen_start as () => void)();
  return Object.assign(Made as unknown as Engine, { patterns: RE2JS as unknown as Patterns });
}

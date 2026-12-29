// The sheet editor's calculator as it's in the package, without its worker: its script runs here, and `hear` says what a
// worker would answer.
import { readFileSync } from "node:fs";
import script from "../dist/editor/calculator.js";

let answer;
globalThis.postMessage = (m) => (answer = m);
(0, eval)(script);
const { onmessage } = globalThis;
delete globalThis.onmessage;
const say = (data) => {
  answer = undefined;
  onmessage({ data });
  if (answer?.failed) throw new Error(answer.failed);
  return answer;
};
const wasm = readFileSync(new URL("../dist/editor/engine.wasm", import.meta.url));
/** A calculator of its own: it hears `{ n, rows }` first, and `{ n, patches }` after. */
export function calculator() {
  say({ wasm });
  return say;
}

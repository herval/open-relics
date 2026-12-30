// The sheet editor's calculator as it's in the package, without its worker: its script runs here, in a realm of its own, and
// what this gives says what a worker would answer.
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import script from "../dist/editor/calculator.js";

const wasm = readFileSync(new URL(import.meta.resolve("formualizer/pkg/formualizer_wasm_bg.wasm")));
/** A calculator of its own: it hears `{ n, rows }` first, and `{ n, patches }` after. `now`: the time, as it's told it. */
export function calculator({ now = () => performance.now() } = {}) {
  let answer;
  const postMessage = (m) => (answer = m);
  const realm = createContext({ TextDecoder, TextEncoder, performance: { now }, crypto, postMessage });
  runInContext(script, realm);
  const say = (data) => {
    answer = undefined;
    realm.onmessage({ data });
    if (answer?.failed) throw new Error(answer.failed);
    return answer && structuredClone(answer);
  };
  say({ wasm });
  return say;
}

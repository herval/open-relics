// The sheet editor's calculator as it's in the package, without its worker: its script runs here, in a realm of its own, and
// what this gives says what a worker would answer.
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import script from "../dist/editor/calculator.js";

const wasm = readFileSync(new URL("../dist/editor/engine.wasm", import.meta.url));
/** A calculator of its own: it hears `{ n, rows }` first, and `{ n, patches }` after. */
export function calculator() {
  let answer;
  const realm = createContext({ TextDecoder, TextEncoder, performance, crypto, postMessage: (m) => (answer = m) });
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

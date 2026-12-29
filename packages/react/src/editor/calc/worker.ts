// The calculator's worker: an editor's frame starts it with the engine's bytes, and tells it of what changes.

import { start } from "./engine.js";
import { Keeper } from "./keeper.js";
import type { ToCalculator } from "./keeper.js";

const port = globalThis as unknown as { onmessage: (e: MessageEvent) => void; postMessage(m: unknown): void };
let keeper: Keeper | undefined;
port.onmessage = ({ data }: MessageEvent<{ wasm: ArrayBuffer } | ToCalculator>) => {
  try {
    if ("wasm" in data) keeper = new Keeper(start(data.wasm));
    else if (keeper) port.postMessage(keeper.hear(data));
  } catch (e) {
    port.postMessage({ failed: String((e as Error)?.message ?? e) });
  }
};

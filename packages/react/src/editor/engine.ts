// What a sheet's formulas are calculated with, for its editor's page: that loads nothing itself. It's in a package of its own,
// @open-relics/formulas.

import type { Engine } from "./messages.js";

/** `at`: where the engine is. `script`: what runs it, in a worker, and how long the one is that it's made for. */
export async function engineFrom(
  at: string,
  script: () => Promise<{ default: string; engineSize: number }>,
): Promise<Engine> {
  try {
    const [{ default: run, engineSize }, got] = await Promise.all([script(), fetch(at)]);
    const wasm = await got.arrayBuffer();
    // Some servers have a page for what isn't there.
    if (!got.ok || new TextDecoder().decode(wasm.slice(0, 4)) !== "\0asm")
      throw new Error(`${got.status} ${got.headers.get("content-type")}`);
    if (wasm.byteLength !== engineSize)
      throw new Error("It isn't of the version that @open-relics/react has in its peerDependencies.");
    return { script: run, wasm };
  } catch (e) {
    // The editor says so to whoever is editing; this is for whoever can do something about it.
    console.error(
      `RelicEditor can't calculate formulas: its engineUrl, ${at}, isn't that of @open-relics/formulas.`,
      e,
    );
    throw e;
  }
}

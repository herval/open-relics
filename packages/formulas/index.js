// In these words, a bundler puts the file beside an app's scripts, and this is its address there.
export const engineUrl = new URL("./dist/engine.wasm", import.meta.url).href;

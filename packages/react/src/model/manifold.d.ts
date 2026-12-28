/** Manifold's module. Call `setup()` once before giving it to a viewer. */
export type Kernel = { setup(): void, [more: string]: unknown }

/** Starts Manifold 4.0.0 (Apache License 2.0). `wasmBinary` is the bytes of @open-relics/react/model/manifold.wasm. */
export default function start(options?: { wasmBinary?: ArrayBuffer | Uint8Array, locateFile?: (file: string) => string }): Promise<Kernel>

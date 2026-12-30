# @open-relics/formulas

The engine that calculates formulas in the sheet editor of [`@open-relics/react`](../react/README.md#formulas): [Formualizer](https://github.com/PSU3D0/formualizer) 0.17.1, in WebAssembly. It's 4.5 MB compressed, so only an app in which people edit sheets needs to have it.

```sh
npm install @open-relics/react @open-relics/formulas
```

```tsx
import { RelicEditor } from "@open-relics/react/editor"
import { engineUrl } from "@open-relics/formulas"

<RelicEditor files={files} onChange={setFiles} engineUrl={engineUrl} />
```

The editor's page fetches the engine from `engineUrl` once a sheet has a formula, and hands it to a worker in the editor's frame. An app without this package shows sheets and lets people edit them all the same: formulas keep the values they have, and nobody can add one.

## Other bundlers

Vite 8 and webpack see where `engineUrl` comes from, and put `engine.wasm` beside your app's scripts. The dev server of Vite 7 and older doesn't, and neither does esbuild. There, import the file's address in their own way.

```tsx
import engineUrl from "@open-relics/formulas/engine.wasm?url" // Vite
import engineUrl from "@open-relics/formulas/engine.wasm" // esbuild, with --loader:.wasm=file
```

Or serve the file yourself, from the version your app has, and give its address.

## Versions

The sheet editor is built for one version of the engine. `@open-relics/react` names the version of this package that has it in its `peerDependencies`, so npm says so when the two don't go together.

## License

MIT. Formualizer is under MIT or Apache 2.0, and its notice is in `dist/engine.LICENSE`.

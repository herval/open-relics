<picture>
  <source media="(prefers-color-scheme: dark)" srcset="spec/logo-dark.svg">
  <img src="spec/logo.svg" alt="Open Relics" width="80" height="80" align="right">
</picture>

# Open Relics

An open format for what AI agents and people make together: docs, pages, canvases, slides, sheets, whiteboards and dashboards. One package works in any host that implements the spec: a chat product, a workspace, an IDE, a phone app.

Spec 1.0 · MIT licensed. [agentbook](https://useagentbook.com) is the reference implementation, a Host for every type below; agentbook and [Telepatia](https://telepatia.ai) are its first users.

- **Spec:** [`spec/index.html`](spec/index.html), an interactive page with the rules, diagrams and live examples. Open it in a browser; it needs no network.
- **Schemas:** [`schemas/`](schemas), JSON Schema 2020-12, one per file the spec defines.
- **Examples:** [`examples/`](examples), one small valid package per type.
- **React readers** for the seven 1.0 types live in [`packages/react`](packages/react). Run `npm ci` and `npm run demo`, then open [the local demo](packages/react/demo/index.html) for every type, both dashboard layouts and an opt-in draft quiz.
- **Editors** for pages, docs, canvases, dashboards, sheets, whiteboards and slides come in the same package. An app shows [`RelicEditor`](packages/react/README.md#let-people-edit-it) in place of the reader and saves the files it hands back. What calculates a sheet's formulas is large, so it's in a package of its own, [`@open-relics/formulas`](packages/formulas/README.md).
- **Word and PowerPoint:** `npm run export -- path/to/package` turns a doc into a `.docx` and slides into a `.pptx`, both to be edited there. An app can [call the same code](packages/react/README.md#save-as-word-or-powerpoint).
- **npm package** [`@open-relics/react`](packages/react/README.md#install) works with React 19. Run `npm run test:package` after `npm ci` to build and verify a local tarball. See [the release guide](RELEASING.md) for the public npm release steps.
- **Validator:** `npm install`, then `npm run validate` for every example, or `node scripts/validate.mjs [package …]` for your own. `npx --yes github:herval/open-relics path/to/package` does the same from anywhere, with nothing to clone. Checks packages against the schemas and the rules a schema can't say. What 1.0 doesn't know, like a widget of a new type, is named and not refused. `npm test` checks the validator and React readers.
- **Agent skills:** [`skills/`](skills), one per type, that teach an agent to write it. `npx skills add herval/open-relics` [installs them](#agent-skills).

## In agentbook

[agentbook](https://useagentbook.com), the reference implementation, opening the packages under [`examples/`](examples):

| | |
| --- | --- |
| ![A doc in agentbook](spec/shots/doc.webp) Doc | ![A page in agentbook](spec/shots/page.webp) Page |
| ![A canvas in agentbook](spec/shots/canvas.webp) Canvas | ![Slides in agentbook](spec/shots/slides.webp) Slides |
| ![A sheet in agentbook](spec/shots/sheet.webp) Sheet | ![A whiteboard in agentbook](spec/shots/whiteboard.webp) Whiteboard |
| ![A dashboard in agentbook](spec/shots/dashboard.webp) Dashboard | ![A live block in agentbook](spec/shots/live.webp) Live block |

## Types

A package's type is its first marker file, in this order.

| Type | Marker | What it holds |
| --- | --- | --- |
| Canvas | `canvas.json` | Screens laid out side by side, each an HTML file, to pan, zoom and open one at a time |
| Slides | `deck.json` | `deck.css` and `slides/<id>.html`, one `<section>` each on a 1920×1080 canvas, notes in `<aside>` |
| Sheet | `sheet.json` | Tabs and typed columns; cells are rows (`rows.json`), formulas with their last value |
| Whiteboard | `board.json` | Shapes, notes, text, sections, arrows, tables, pictures and pen lines, one row per element |
| Dashboard | `dashboard.json` | Named datasets and filters with rules, drawn by its own HTML or on a grid of widgets |
| Doc | `doc.md` | Markdown with extensions (chips, callouts, toggles, formulas, Mermaid, files, ask blocks); tabs and files beside it |
| Page | none (`index.html`) | Any HTML, sandboxed with no network, asking the host for abilities (`relic.use("db")`) |

### Drafts

These four types are outside 1.0 and their fields can change in any release. A 1.0 reader opens their `index.html` as a page. The React library also has readers for the quiz and the design system, which a host registers explicitly, as [the demo](packages/react/demo/main.jsx) does.

| Type | Marker | What it holds |
| --- | --- | --- |
| Quiz | `quiz.json` | Questions and flashcards that the host asks and scores, with each viewer's answers as a row |
| Motion | `motion.json` | Scenes (`scenes/<id>.svg` or `.html`) on one clock, with captions and audio, to play, scrub or export |
| Design system | `design-system.json` | A brand's colors, type, spacing and radius in the [W3C community group's token format](https://www.designtokens.org/tr/2025.10/format/) (`design.tokens.json`, `design.resolver.json` for a second theme, and the same as `tokens.css`), how it's used (`README.md`), components with previews, fonts and logos |
| 3D model | `model.json` | Something to make: parts, each an STL file with the recipe it was made by; where they go, what turns, what changes size, stress tests and build steps. Something to look at: a scene in a glTF 2.0 file (`.glb`) with its textures, materials, cameras and animations, and beside it the light glTF has no field for: surroundings, area lights, soft shadows, exposure, tone, fog, day and evening. Or both |

A relic that follows a design system carries a copy of what it uses in `ds/<name>/` and names it in `relic.json` under `design`, so it looks the same with no network: [`examples/design-system-page/`](examples/design-system-page) and [`examples/design-system-slides/`](examples/design-system-slides). A page links the copy's `tokens.css`; a deck has it under its `deck.css` because `relic.json` names it. A doc, a sheet, a whiteboard and a dashboard have no CSS, so a host draws them in what the system's tokens called `relic` name: [`examples/design-system-doc/`](examples/design-system-doc) and [`examples/design-system-dashboard/`](examples/design-system-dashboard). `node scripts/tokens-css.mjs path/to/system` writes a system's `tokens.css` from its tokens, and `node scripts/claude-tokens.mjs path/to/system` turns the tokens of a claude.ai Design System into that format.

Codex and other coding agents read an [`AGENTS.md`](https://agents.md) by themselves, so a system carries one that points at its rules, values and components, and a relic that follows a system has one that points at its copy. `node scripts/agents-md.mjs path/to/package` writes either.

A 3D model's parts need nothing but their STL files to be drawn. Where a part has a recipe, a reader with a kernel for solids can make the part again as someone moves a size: [`examples/model/`](examples/model), a folding phone stand, and [`examples/model-table/`](examples/model-table), a bedside table to saw and screw together, do that with [Manifold](https://github.com/elalish/manifold) (Apache License 2.0), which each package carries. The scene is drawn with [three.js](https://threejs.org) (MIT License), which a package with one carries: [`examples/model-room/`](examples/model-room) is nothing but a scene, a bedside table by a window, in daylight and in the evening, in oak and in walnut, and the phone stand has one of itself on a desk. `node scripts/model-build.mjs path/to/package --viewer` writes a package's meshes and its viewer, and `node scripts/model-stress.mjs path/to/package` estimates how its parts bend under the loads its tests name. After a change to `scripts/model-viewer/` or to an example, `node scripts/model-build.mjs examples/model --viewer`, the same for `examples/model-table` and `examples/model-room`, and `node scripts/model-build.mjs --spec` copy both where they're used.

`node scripts/model-import.mjs path/to/new/package plate-1.3mf plate-2.3mf --whole design.stl` makes a 3D model from 3MF files, such as those Claude's 3D Builds exports: one a print bed, with each part's name, color, walls and infill. A 3MF has the parts as they lie on the bed, so the STL file of the whole design, from the same version, says where each one goes. Sizes, joints, steps and tests aren't in those files.

`node scripts/model-import.mjs path/to/package thing.blend` makes a scene from a Blender file, with your own Blender and the file's scripts off; `thing.glb` and `page.html`, a page made with three.js, work too. In a package that has parts, the scene goes beside them. A film keeps its cuts: each shot is a view, at its second of the one animation. The importer says what didn't come along: patterns made by nodes have to be baked first, and a page with shaders of its own stays a page.

### Colors, merged cells and charts in a sheet (draft)

Also outside 1.0: what a sheet shows beyond its values. A column, a row or a single cell can have a fill and a text color (`style`, `styles`), a cell can take up several columns and rows (`merged`), a tab can color its cells by what they hold (`conditionalFormats`), and it can have charts whose labels and numbers are cells (`charts`). A reader that doesn't know these fields draws the cells and keeps the fields. [`examples/sheet-charts/`](examples/sheet-charts) has all of them, the Sheet page of the spec has their rules, and the React reader draws them.

### MCP Apps (draft)

Also outside 1.0: how a screen that an MCP tool shows in a chat ([MCP Apps](https://github.com/modelcontextprotocol/ext-apps), 2026-01-26) is kept as a relic, and how a relic is shown in a chat.

A kept screen is a page with two more files: `mcp-app.html`, the screen as the server gave it, and `mcp-app.json`, the tool call and its answer. Its `index.html` plays the screen, so it opens in any host that opens pages: [`examples/mcp-app/`](examples/mcp-app).

## Packages

- A folder, or a ZIP of one named `.relic` or `.zip`. Paths are relative and `/`-separated: no `..`, no dotfiles, no `node_modules`.
- Up to 512 files and 48 MB. A host must accept at least that much.
- No network at run time. Web pieces (a CDN script, a Google font) are fetched once when the package is written and kept under `_web/<host>/…`.
- Reserved names: `relic.json` (optional manifest: title, icon, capabilities, row rules, provenance; hosts also read a legacy `agentbook.json`), `rows.json` (initial rows), `comments.json` (optional comments module), `_blob/<id>.<ext>` (uploads), `_web/`.
- Rows: JSON objects at paths that alternate collection and id (`votes/ana`). 256 KB a row, 25,000 rows, 64 MB in all. Who reads and writes where is set by rules on four levels, `view < interact < admin < owner`, and `{self}` for each viewer's own part.

## Agent skills

[`skills/`](skills) has a skill for each type, the drafts and the live block included, in the open [Agent Skills](https://agentskills.io) format that Claude Code, Codex, Cursor and others read. Each says how to write the type, its limits and what goes wrong, and has the type's schemas and a small package to start from. With Node.js 22.20 or later:

```sh
npx skills add herval/open-relics                               # pick from the list
npx skills add herval/open-relics --skill open-relics-slides    # one of them
```

Or copy a folder of `skills/` into your agent's own, such as `~/.claude/skills/`. An agent uses one when someone asks for a relic, or when it finds a package's marker file. Asking for a PowerPoint file doesn't start the slides skill.

An installed skill stands by itself, so it carries copies of its schemas. `npm run skills` writes them again after a change to `schemas/`. `npm test` says when one is out of step, and validates the package each skill shows.

## Conformance

| Level | Does |
| --- | --- |
| Reader | Opens a package of a type and draws it as the spec says. Keeps what it doesn't understand. |
| Editor | Also changes it and saves it back, within the type's rules and limits, without losing fields it doesn't know. |
| Host | Also runs the sandbox (no network, no cookies, `localStorage` per viewer), the bridge (`relic.use`: `db`, `user`, `self`, `assets`, `downloads`), rows with their rules, live-block state and the theme. |

A host may implement some types and not others; it says which.

[`conformance/`](conformance) has the tests: packages, what each has to come to, and a command that holds a host against them, written in JavaScript or not. There's one type's so far, the draft design system's, with the decks, pages, canvases, docs, sheets, whiteboards and dashboards that follow one:

```sh
npm ci && npm run build
node conformance/run.mjs conformance/hosts/react.mjs
```

## License

MIT. See [LICENSE](LICENSE).

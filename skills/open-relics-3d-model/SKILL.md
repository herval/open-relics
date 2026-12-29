---
name: open-relics-3d-model
description: Make or change a 3D model as an Open Relics package (a folder with a model.json), either something to build (parts with sizes that move, how they go together, joints, strength tests, build steps, meshes to print) or a scene to look at (a .glb with lights, materials, views and animations). Use it when someone wants a printable part, an enclosure, a bracket, furniture, a product view or a 3D scene as a relic, as a .relic file or for an Open Relics app such as agentbook or Telepatia, when a .3mf, .glb or .blend should become a relic, and whenever a folder or .relic file has a model.json. Not for a three.js website or for modelling inside Blender or a CAD program.
license: MIT
compatibility: The tools that make the meshes and the viewer need Node.js 18 or later, git, npm and GitHub.
---

# An Open Relics 3D model

A 3D model is a folder with a `model.json`. It has **parts** to make and put together, a **scene** to look at, or both.

```
phone-stand/
├─ model.json          sizes, parts, places, tests, the scene
├─ parts/base.stl      a part's mesh, made from its recipe
├─ tests/              what the strength tests worked out, written by a tool
├─ scene.glb           the scene's shapes and textures
├─ poster.webp         a still picture, for cards; optional
├─ index.html          the viewer, written by a tool
└─ viewer/, _web/      what the viewer needs, written by a tool
```

**A 3D model is a draft type.** It's outside Open Relics 1.0, so its fields may change, and few hosts draw it yet. The others open `index.html` as a page, and that's what most people will see today, so always have the tool write one.

## The tools

They're in the Open Relics repository, because they bring a kernel for solids along. Get them once, outside the package:

```sh
git clone --depth 1 https://github.com/herval/open-relics open-relics-tools
npm ci --prefix open-relics-tools
```

| Command | Does |
| --- | --- |
| `node open-relics-tools/scripts/model-build.mjs <package> --viewer` | Makes each part's mesh from its recipe, and writes the viewer |
| `node open-relics-tools/scripts/model-build.mjs <package> --check` | Says which meshes aren't what their recipe makes |
| `node open-relics-tools/scripts/model-stress.mjs <package>` | Works out the tests: how far a part bends, and how close it comes to breaking |
| `node open-relics-tools/scripts/model-import.mjs <package> <file>` | Makes a package from a `.3mf`, a `.glb`, a `.blend` or a three.js page |
| `node open-relics-tools/scripts/validate.mjs <package>` | The check at the end of this page |

Without them, write `model.json` and say that the meshes are still to be made: a package whose parts have no mesh isn't valid.

## Parts

Millimetres and degrees. `z` is up, `x` goes to the right and `y` to the back. A turn is counterclockwise as seen from the axis's end.

| Field | Is |
| --- | --- |
| `params` | The sizes that can change: `{ "id": "width", "label": "Width", "value": 76, "min": 60, "max": 100, "step": 1, "unit": "mm" }`. With a `min` and a `max` it's a slider, and without them a size that only the recipes use |
| `materials` | By an id: `{ "name": "PETG", "density": 1.27, "stiffness": 2000, "strength": 30 }`, in g/cm³ and MPa |
| `parts` | `{ "id", "name", "mesh": "parts/base.stl", "color", "material", "make", "recipe" }`. `make` is `print`, `buy`, `saw`, `laser` and the like |
| `places` | Where each part goes: `{ "id", "part", "at": [0, 0, 8], "turn": [0, 0, 90], "apart": [0, 0, 40] }`. `apart` is how far it moves when the thing is pulled apart to look at. A part may have several places, as four screws do |
| `joints` | What moves: `{ "id", "label", "kind": "turn", "at", "axis": [1, 0, 0], "moves": ["lid"], "min": 0, "max": 110, "value": 0 }`, or `slide` in mm. `moves` names places |
| `build` | `{ "tools": [], "steps": [{ "title", "text", "parts", "places" }] }`. If any step fills places, then every place is filled by exactly one step |

Any length may be a formula with the params' ids, as text: `"width / 2 - 11"`. It takes numbers, `+ - * / ( )`, `min`, `max`, `abs`, `sqrt`, `floor`, `ceil`, `round`, `sin`, `cos` and `tan`. Write a size once as a param, and the rest as formulas from it, so that the part still holds together when someone moves the slider. The check works out each formula with every param at its least and at its most, but it can't see the shape. So build a copy of the package with those values, and look at the part at both ends.

### A recipe

A recipe is a list of solids, added to the part or cut from it, in order. A step takes a flat shape and pulls it up:

| Field | Is |
| --- | --- |
| `do` | `add` (left out), `cut`, or `keep` for only what both have |
| `name` | What it is: "Bolt hole" |
| `flat` | `{ "rect": [width, height] }` about its middle, `{ "circle": diameter }`, `{ "slot": [[x, y], [x, y]], "wide": 4 }` or `{ "poly": [[x, y], …] }`. With `round` for its corners, `at` to move it, `spin` to turn it and `minus` to take a shape out. A list of them is one shape |
| `tall` | How far it's pulled. `center: true` pulls half each way, and `top` is the far end's size beside the near one's |
| `turn` | Spins the shape about its own upright axis, in place of pulling it: a ring, a knob |
| `ball` | A ball of this diameter, in place of a flat shape |
| `on` | The plane the shape is drawn on: `xy` (left out, pulled up), `yz` (pulled to the right) or `xz` (pulled to the front, to −y) |
| `tilt`, `at` | How the solid is then turned and moved |
| `repeat`, `mirror` | `{ "count": 4, "by": [20, 0, 0] }` or `{ "count": 6, "about": "z" }`; `"x"`, or `"xy"` for four |

- Sizes across a circle are diameters, everywhere.
- Let a cut go past both faces: from `-1`, and 2 mm longer than the part is thick. One that ends exactly at a face can leave a skin there.
- `round` is for corners that stick out. An inner corner stays sharp, and so do the edges at the top and the bottom.
- For something printed, leave 0.2 to 0.4 mm between parts that move or slide in, make walls 1.6 mm or more, and draw the part as it lies on the bed.
- Look at the size and the weight the tool prints for each part. A mistake in a formula shows there first.

A part that no recipe can make has a mesh from another tool, with `"source": { "language": "openscad", "file": "source/base.scad" }`.

### A test

A test says where a part is held, where it's pushed and how much it may give. The model below has one: a cable pulled out of its clip.

- `hold` and `push` are boxes in the part's own axes: `at` is the middle, and `reach` how far the box goes from there to each side. Let one cross the face it's on by 1 mm, so that it takes hold of something.
- `"only": "z"` on a hold keeps that place from going up or down and lets it slide, as a shelf does on its support.
- `force` is in newtons: a kilogram that hangs is 10.
- In `figures`, `of` is `safety`, `peak` (the greatest stress) or `moves`, with a limit as `atLeast` or `atMost`.

Then run `model-stress.mjs`. It writes each figure's `value`, and `by`, `on` and `with`, so leave those out: a number that nothing worked out has no place here. It's an estimate. Say in `note` what it leaves out, such as layers, screws and drops.

## A scene

Metres, and `y` is up. `scene.file` is a glTF 2.0 file, as one `.glb` with its pictures and buffers inside. `scene` says what glTF has no field for:

| Field | Is |
| --- | --- |
| `views` | Where to look from: `{ "id", "title", "from": [1.4, 1.3, 3.5], "to": [0, 0.8, 0], "fov": 34 }`, or a `camera` of the file. It opens at the first |
| `environment` | What's all round, as light: `{ "file": "light/around.hdr" }`, or three colors, `top`, `side` and `bottom` |
| `lights` | `{ "id", "kind": "sun", "at", "to", "color", "strength", "soft" }`, beside the file's own. Also `point`, `spot` and `area`. A sun's strength is in lux |
| `background`, `exposure`, `tone` | A color or `environment`; stops, 0 to begin with; `neutral`, `agx`, `aces` or `none` |
| `looks`, `variants` | The same scene in another light (day, evening); in other materials (oak, walnut) |
| `orbit` | How far someone may turn and zoom, so that nobody ends up behind a wall |
| `play` | The file's animations: `{ "clip": "Drawer", "title": "Open the drawer", "loop": "back" }`. Nothing plays by itself |
| `notes` | Words pinned to a spot, `{ "id", "title", "text", "at", "on" }`. `on` is the node it moves with |

A material, clip, camera or node is named as the `.glb` names it. Start from `model-import.mjs`, which takes the scene out of a file and says what didn't come along. Every field is in [references/model.schema.json](references/model.schema.json).

## Changing one

A mesh is what its recipe makes. After a change to a param's `value`, a recipe or a place, run `model-build.mjs --viewer` again, and `model-stress.mjs` if there are tests. Never open or run what's in `source`: a `.blend` can carry code. Keep it as it is.

## A small model

`model.json`:

```json
{
  "title": "Cable clip",
  "units": "mm",
  "params": [
    { "id": "cable", "label": "Cable", "value": 6, "min": 4, "max": 10, "step": 0.5, "unit": "mm" },
    { "id": "wall", "label": "Wall", "value": 2.4, "min": 1.6, "max": 4, "step": 0.4, "unit": "mm" }
  ],
  "materials": { "petg": { "name": "PETG", "density": 1.27, "stiffness": 2000, "strength": 30 } },
  "parts": [
    {
      "id": "clip",
      "name": "Clip",
      "mesh": "parts/clip.stl",
      "color": "#2c6e75",
      "material": "petg",
      "make": "print",
      "recipe": [
        { "name": "Foot", "flat": { "rect": ["cable + 2 * wall + 28", 14], "round": 4 }, "tall": "wall" },
        { "name": "Arch", "on": "xz", "flat": [{ "circle": "cable + 2 * wall", "at": [0, "cable / 2"] }, { "rect": ["cable + 2 * wall", "cable / 2"], "at": [0, "cable / 4"] }], "tall": 14, "center": true },
        { "do": "cut", "name": "Cable", "on": "xz", "flat": [{ "circle": "cable", "at": [0, "cable / 2"] }, { "rect": ["cable", "cable / 2 + 1"], "at": [0, "cable / 4 - 0.5"] }], "tall": 16, "center": true },
        { "do": "cut", "name": "Screw holes", "flat": { "circle": 3.4, "at": ["cable / 2 + wall + 7", 0] }, "tall": "wall + 2", "at": [0, 0, -1], "mirror": "x" },
        { "do": "cut", "name": "What's below the floor", "flat": { "rect": ["cable + 2 * wall + 2", 16] }, "tall": "wall + 1", "at": [0, 0, "-wall - 1"] }
      ]
    }
  ],
  "places": [{ "id": "clip", "part": "clip", "at": [0, 0, 0] }],
  "build": { "tools": ["3D printer"], "steps": [{ "title": "Print the clip", "text": "Flat on its foot, with no supports.", "places": ["clip"] }] },
  "tests": [
    {
      "id": "pull",
      "title": "Someone pulls on the cable",
      "part": "clip",
      "hold": [
        { "label": "Left screw", "at": ["-cable / 2 - wall - 7", 0, "wall"], "reach": [3.5, 3.5, 1] },
        { "label": "Right screw", "at": ["cable / 2 + wall + 7", 0, "wall"], "reach": [3.5, 3.5, 1] }
      ],
      "push": [{ "label": "3 kg", "at": [0, 0, "cable + wall"], "reach": ["cable / 2", 7, 1], "force": [0, 0, 30] }],
      "figures": [
        { "of": "safety", "label": "Safety factor", "atLeast": 3 },
        { "of": "moves", "label": "How far it gives", "unit": "mm", "atMost": 1 }
      ],
      "note": "Leaves out the layers of the print, which come apart more easily than the plastic breaks."
    }
  ]
}
```

Then `model-build.mjs --viewer` makes the mesh and the viewer, and `model-stress.mjs` works out the test.

<!-- every package -->

## Every package

- It's a folder with its files at the top. To hand it over as one file, zip what's in the folder and name it `.relic`: `cd q3-plan && zip -qr ../q3-plan.relic . -x '.*' '*/.*'`. To change a `.relic`, unzip it into a new, empty folder first.
- Paths are relative, with `/` between parts: 8 parts and 200 characters at most, of letters, digits, spaces and `_ - . ~ @ +`, and no part starts with a dot. Text files are UTF-8. A package has up to 512 files and 48 MB.
- Nothing loads from the web when it's shown. Put every picture, font, script and data file it uses among its files.
- `relic.json` is optional and says what the package is: `{ "spec": "1.0", "title": "Q3 plan", "description": "One sentence, for lists and search.", "icon": "🚀", "lang": "en" }`. Its title is the name in lists: the same as the one inside.
- The first of these files at the top names the type: `canvas.json`, `deck.json`, `sheet.json`, `board.json`, `dashboard.json`, `doc.md`, then the drafts' `quiz.json`, `motion.json`, `design-system.json` and `model.json`. With none of them it's a page, by its `index.html`. So give a package one of them, and don't use those names for anything else.
- When you change a package, keep the files, fields and rows you don't know, and leave what you weren't asked to change as it is, byte for byte. Keep ids too: comments, links and people's answers point at them. `comments.json`, if there is one, is people's comments: answer in a comment's `replies`, and don't remove any.

The small example above shows how the files fit together. Take that from it, and choose words, colors and type for the subject you were given: two packages on two subjects shouldn't look alike.

## Check it

```sh
npx --yes github:herval/open-relics path/to/package
```

It prints `✓`, or a line for each thing that's wrong. Fix them and run it again until it prints `✓`. `kept, unknown` names what the spec doesn't know: a host keeps that and doesn't draw it, so in something you just wrote it's most likely a typo. It needs Node.js 18 or later, git and GitHub. Where you can't run it, hold each file against its schema in `references/` and against the rules above, and say that the package wasn't checked.

`✓` means that the files hold together. It can't see a label that's cut off, two boxes on top of each other or a button that does nothing, so look at the result as well, on a wide screen and a narrow one: in an app that opens relics, or, when there's an `index.html`, in a browser from a local web server (`python3 -m http.server` in its folder, or `npx --yes serve path/to/package`), since a page opened from disk can't read its own files. If you couldn't look, say so.

<!-- /every package -->

---
name: open-relics-motion
description: Make or change a short animation as an Open Relics package (a folder with a motion.json and an SVG file for each scene), with scenes on one clock, captions, narration and a player to play, pause and scrub it. Use it when someone asks for an animation, an animated explainer, a motion graphic, a title sequence or a moving diagram as a relic, as a .relic file or for an Open Relics app such as agentbook or Telepatia, and whenever a folder or .relic file has a motion.json. Not for editing video files (.mp4, .mov), Lottie, After Effects or CSS animations in a website.
license: MIT
---

# An Open Relics motion

A motion is a folder with a `motion.json`, which is the clock, and one SVG file for each scene.

```
how-bread-rises/
├─ motion.json           size, length, and which scene is on when
├─ scenes/yeast.svg      a scene, by its id
├─ scenes/rise.svg
├─ captions.vtt          what's said, by time
├─ narration.mp3         the voice, if there is one
├─ index.html            the player: copy assets/index.html
└─ relic.json            its name, for lists
```

**A motion is a draft type.** It's outside Open Relics 1.0, so its fields may change, and few hosts play it yet. The others open `index.html` as a page, and that's what most people will see today. So always copy this skill's [assets/index.html](assets/index.html) into the package, as it is: it plays the scenes, the captions and the sound on one clock, with a bar to move through them. Such an app doesn't read `motion.json`, so say the title in `relic.json` too.

## motion.json

| Field | Is |
| --- | --- |
| `title` | Its name |
| `size` | `[1280, 720]` px, or another width and height |
| `duration` | How long it is, in seconds: 30 minutes at most |
| `poster` | The second that's shown before anyone plays it. Pick one that says what it's about, not a blank first frame |
| `scenes` | `[{ "id": "yeast", "at": 0, "for": 4 }]`: the file `scenes/yeast.svg`, from second 0, for 4 seconds |
| `captions` | A WebVTT file. With a voice, always have them |
| `audio` | A sound file, on the same clock |
| `fps` | Frames a second in an export. Left out, 30 |

Leave no gap between scenes, or the stage goes blank. Where two overlap, the later one in the list is on top: that's how one fades into the next. The last one ends with `duration`.

## A scene

A scene is an SVG file with `viewBox="0 0 1280 720"`, the motion's size, and CSS animations in its own `<style>`.

**It has to be able to draw any moment from the time alone**, since the player pauses it and jumps to where someone drags the bar. So:

- Move things with CSS animations only. No script, no timers, no clock, no random numbers: the check refuses a scene with `setTimeout`, `requestAnimationFrame`, `Math.random` or `Date.now`.
- Time each from the start of its scene, by its delay: `animation: rise 1.2s ease-out 0.4s both`. `both` keeps the first look before it starts and the last one after it ends. Without it, things jump.
- Don't use `infinite`. Give a count that fills the scene: `animation: bob 1s ease-in-out 4`.
- Move with `transform` and fade with `opacity`. For something that turns or grows in place, set `transform-box: fill-box; transform-origin: center`, since an SVG's own origin is its top left corner.
- An animated `transform` replaces the `transform` attribute of the same element. Put the place on a `<g>` and the animation on what's in it.
- To draw a line, give the path `pathLength="1"` and `stroke-dasharray="1"`, and animate `stroke-dashoffset` from 1 to 0.
- Draw the scene's own background, a `<rect>` over all of it. What's behind the stage differs from reader to reader, light or dark.
- A scene loads nothing from the web, so use fonts people have, such as `system-ui`.

A scene can be `scenes/<id>.html` instead, drawn at the same size. Only what its CSS moves will play in every reader.

## Telling something with it

- Write what's said first, a sentence or two a scene. People read about 15 characters a second, so a caption of 60 needs 4 seconds. Captions show under the picture, so they cover nothing in it, and needn't be drawn in the scene again.
- One thing moves at a time, for 0.4 to 1.5 seconds, and then it rests long enough to be read.
- What stays from one scene to the next keeps its place, its color and its size.
- Text is at least 28 px on a 1280 px stage, and 60 px from the edges.
- Look at the end of each scene and at the poster, not only at the beginning. If you can open the player, drag the bar backwards too: what jumps there has no `both`. When you couldn't watch it, say so.

## A small motion

`relic.json`:

```json
{ "spec": "1.0", "title": "How bread rises", "description": "Eight seconds on yeast and gluten.", "icon": "🍞" }
```

`motion.json`:

```json
{
  "title": "How bread rises",
  "size": [1280, 720],
  "duration": 8,
  "poster": 7.5,
  "scenes": [
    { "id": "yeast", "at": 0, "for": 4 },
    { "id": "rise", "at": 4, "for": 4 }
  ],
  "captions": "captions.vtt"
}
```

`captions.vtt`:

```
WEBVTT

00:00.000 --> 00:04.000
Yeast eats the sugar in flour and breathes out gas.

00:04.000 --> 00:08.000
Gluten holds the gas in, so the dough grows.
```

`scenes/yeast.svg`:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
  <style>
    text { font: 600 40px system-ui, sans-serif; fill: #3a2a18; }
    .bubble { transform-box: fill-box; transform-origin: center; animation: grow 0.8s ease-out both; }
    .second { animation-delay: 0.6s; }
    .third { animation-delay: 1.2s; }
    .words { animation: show 0.5s 2s both; }
    @keyframes grow { from { transform: scale(0); } }
    @keyframes show { from { opacity: 0; } }
  </style>
  <rect width="1280" height="720" fill="#f6e7cf"/>
  <ellipse cx="640" cy="420" rx="190" ry="120" fill="#e0b777"/>
  <circle class="bubble" cx="560" cy="250" r="34" fill="#fffaf0"/>
  <circle class="bubble second" cx="650" cy="200" r="46" fill="#fffaf0"/>
  <circle class="bubble third" cx="740" cy="260" r="28" fill="#fffaf0"/>
  <text class="words" x="640" y="640" text-anchor="middle">Sugar in, gas out</text>
</svg>
```

`scenes/rise.svg`:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
  <style>
    text { font: 600 40px system-ui, sans-serif; fill: #3a2a18; }
    .dough { transform-box: fill-box; transform-origin: center bottom; animation: rise 2.4s ease-in-out 0.3s both; }
    .words { animation: show 0.5s 2.4s both; }
    @keyframes rise { from { transform: scale(0.7, 0.45); } }
    @keyframes show { from { opacity: 0; } }
  </style>
  <rect width="1280" height="720" fill="#f6e7cf"/>
  <path class="dough" d="M390 540C390 330 500 220 640 220S890 330 890 540Z" fill="#e0b777"/>
  <rect x="340" y="540" width="600" height="14" rx="7" fill="#3a2a18"/>
  <text class="words" x="640" y="640" text-anchor="middle">Twice the size in an hour</text>
</svg>
```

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

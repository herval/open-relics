---
name: open-relics-quiz
description: Write or change a quiz or a set of flashcards as an Open Relics package (a folder with a quiz.json), with choice, multiple choice, true or false and typed answers, explanations, a pass mark and a page that asks the questions. Use it when someone asks for a quiz, a test, flashcards, a knowledge check or study questions as a relic, as a .relic file or for an Open Relics app such as agentbook or Telepatia, and whenever a folder or .relic file has a quiz.json. Not for surveys or polls, which have no right answer (open-relics-page), or for Google Forms, Kahoot, Anki or Quizlet files.
license: MIT
---

# An Open Relics quiz

A quiz is a folder with a `quiz.json`, which has the questions, the cards or both, and an `index.html` that asks them.

```
bread-basics/
├─ quiz.json       questions and cards
├─ index.html      the page that asks them: copy assets/index.html
└─ relic.json      its name, and who may read the answers
```

**A quiz is a draft type.** It's outside Open Relics 1.0, so its fields may change, and few hosts draw it yet. The others open `index.html` as a page, and that's what most people will see today. So always copy this skill's [assets/index.html](assets/index.html) into the package, as it is: it reads `quiz.json`, asks one question at a time, explains each answer, scores them, and keeps each person's answers where the host keeps rows.

## quiz.json

| Field | Is |
| --- | --- |
| `title` | The quiz's name |
| `pass` | How many right answers it takes. Left out, there's a score and no pass |
| `questions` | Up to 200 |
| `cards` | Up to 500 of `{ "id": "crumb", "front": "Crumb", "back": "The inside of a loaf" }` |

A question is `{ "id", "kind", "text", "answer" }`, and in most cases `choices`, `explain` and `source`:

| `kind` | `choices` | `answer` |
| --- | --- | --- |
| `choice` | 2 to 10 | The right one's number, **counted from 0**: `2` is the third |
| `multi` | 2 to 10 | A list of all the right ones: `[0, 2]` |
| `truefalse` | None | `true` or `false` |
| `text` | None | A list of every spelling that counts: `["autolyse", "autolysis"]`. Capitals and spaces at the ends don't matter |

- `explain` says why, and `source` where that comes from, so people can look it up: `"Class notes, page 2"`. People see both after they answer. The explanation is what they learn from, so write one for every question, and have it say what's wrong with the choice most people would take.
- An `id` is letters, digits, `_` and `-`, and it's for good: people's answers are kept by it. Keep it when you change a question's words. When the question is a new one, give it a new id.
- The right answers are in the package, where anyone who can open its files can read them. That's fine for practice, but not for an exam that counts.

## Questions worth asking

- Ask about what's in the material you were given, and check every answer against it. Leave out a question whose answer you can't point to.
- One idea a question, asked in full words: "What does salt do to a dough?", not "Salt:".
- Wrong choices are what someone who half knows it would say. Keep all of them about as long as the right one, and move the right one's place from question to question.
- No "all of the above", and no "not" in a question unless it can't be asked another way.
- Use `text` only where there are few ways to write the answer, and list them all.

## Who may read the answers

Each person's answers are a row of theirs, `answers/<their id>`, and how they did with the cards is at `cards/<their id>`. The rules in `relic.json` let only the quiz's admins read other people's. Copy them from the quiz below. `"self": { "publish": false }` says that the page never saves a new version of itself: it has no need to.

## A small quiz

`quiz.json`:

```json
{
  "title": "Bread basics",
  "pass": 3,
  "questions": [
    {
      "id": "salt",
      "kind": "choice",
      "text": "What does salt do to a dough?",
      "choices": ["It feeds the yeast", "It makes the crust brown", "It slows the yeast and tightens the gluten"],
      "answer": 2,
      "explain": "Salt holds the yeast back, so the dough rises slowly and tastes of more. Sugar is what feeds the yeast.",
      "source": "Class notes, page 2"
    },
    {
      "id": "window",
      "kind": "truefalse",
      "text": "A dough that stretches thin enough to see light through needs more kneading.",
      "answer": false,
      "explain": "That's the windowpane test, and passing it means the gluten is ready.",
      "source": "Class notes, page 3"
    },
    {
      "id": "crust",
      "kind": "multi",
      "text": "Which of these give a crisp crust?",
      "choices": ["Steam in the first ten minutes", "Oil in the dough", "A very hot oven", "A lid until the end"],
      "answer": [0, 2],
      "explain": "Steam keeps the outside soft while the loaf grows, and the heat then dries it. Oil and a lid keep it soft.",
      "source": "Class notes, page 5"
    },
    {
      "id": "rest",
      "kind": "text",
      "text": "What's the rest called that flour and water take before the salt goes in?",
      "answer": ["autolyse", "autolysis", "an autolyse"],
      "explain": "In an autolyse the flour takes up the water, and gluten starts to form with no kneading.",
      "source": "Class notes, page 3"
    }
  ],
  "cards": [
    { "id": "crumb", "front": "Crumb", "back": "The inside of a loaf" },
    { "id": "proof", "front": "Proof", "back": "The last rise, after shaping" }
  ]
}
```

`relic.json`:

```json
{
  "spec": "1.0",
  "title": "Bread basics",
  "description": "Four questions and two cards from the first class.",
  "icon": "🍞",
  "capabilities": {
    "db": {
      "rules": [
        { "path": "answers", "read": "admin", "write": "admin" },
        { "path": "answers/{self}", "read": "view", "write": "interact" },
        { "path": "cards", "read": "admin", "write": "admin" },
        { "path": "cards/{self}", "read": "view", "write": "interact" }
      ]
    },
    "self": { "publish": false }
  }
}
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

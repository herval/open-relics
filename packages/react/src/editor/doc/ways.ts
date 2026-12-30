// What an app that shows docs in a page of its own can add to their editor: what people say about the words, such as comments
// and words suggested instead, the names that mean something there, and how some of it is drawn. None of it is in the
// Markdown. Only types.

import type { ReactNode } from "react";

/** Something among a line's words that's one sign to them. */
export interface DocThing {
  /** A date or a choice is a chip, and a name is one of the app's (`names`). */
  readonly kind: "chip" | "math" | "image" | "note" | "check" | "name";
  /** As it's written. */
  readonly source: string;
  /** What it says: a chip's words, a formula's TeX, a picture's description, a footnote's name, or a name without its @. */
  readonly says: string;
  /** Where a picture is. */
  readonly src?: string;
}
/** The words of a block, or of a cell of its table. */
export interface DocLine {
  /**
   * The block that it's in, by the same number for as long as the editor is there. On the page that's the element that has it
   * in `data-b`, and the line's own has `data-w` too: a cell's row and column, or nothing.
   */
  readonly id: number;
  readonly cell?: readonly [row: number, column: number];
  /** Code is all that's between two fences: a formula, a diagram, a question for an agent and the choices of a doc too. */
  readonly kind: "text" | "code";
  /** Of code. */
  readonly lang?: string;
  /** What it says. A thing is one U+FFFC in it, and a line break a \n. */
  readonly text: string;
  /** By where each is in the text. */
  readonly things: ReadonlyMap<number, DocThing>;
  /** Where the app's names are in it, from the @ to the letter after them. */
  readonly names: readonly (readonly [from: number, to: number])[];
  /** How many of its first letters are a callout's sign, with the space after it. */
  readonly sign?: number;
  /** Where the signs of a cell's list are, for an app that has those (`lists`): each from its line's start to its words. */
  readonly signs?: readonly (readonly [from: number, to: number])[];
  /** Where it leads, for one that's a link and that the app shows in a way of its own (`card`). */
  readonly card?: string;
}
/** Letters of one line, from one to before another. */
export interface DocPart {
  readonly id: number;
  readonly cell?: readonly [row: number, column: number];
  readonly from: number;
  readonly to: number;
}
/** The doc's Markdown, for an app that knows some of its words by that. */
export interface DocSource {
  readonly text: string;
  /** Which letters of its lines a part of it has. */
  letters(from: number, to: number): DocPart[];
}
/** Some that the app marks: a comment's words, or those that somebody suggests others for. */
export interface DocMark extends DocPart {
  /** What it's known by. In several lines there may be parts of the same. */
  readonly key: string;
  readonly className?: string;
  readonly title?: string;
  readonly style?: Readonly<Record<string, string>>;
  /** Attributes, by their names after `data-`. The editor has b, f, n, o, p, t and w for itself. */
  readonly data?: Readonly<Record<string, string>>;
  /** What stands right after them and isn't of the doc: the words that are suggested instead, for one. */
  readonly after?: () => HTMLElement;
}

/** One to pick from the list that opens after an @. */
export interface DocName {
  /** As it's written after the @. */
  readonly name: string;
  /** What it's called. Whoever types all of that and a space has picked it too. */
  readonly label: string;
  readonly icon?: ReactNode;
  readonly says?: string;
  /** Its row in the list, for an app that draws that by itself. */
  readonly row?: ReactNode;
}
/** What an @ names in the app's docs. */
export interface DocNames {
  /** Whatever may be one, with its @. */
  readonly like: RegExp;
  /** Whether there's one of this name, without its @. All else after an @ is just words. */
  has(name: string): boolean;
  /** What the list has for what's typed after an @, which may be nothing yet. When it has nothing, it goes. */
  find?(typed: string, line: Pick<DocLine, "id" | "cell">): readonly DocName[];
  /** What the list is called. */
  readonly label?: string;
  /** One was picked, and is in that line by now. */
  picked?(name: DocName, line: Pick<DocLine, "id" | "cell">): void;
}

export interface DocBlock {
  /** As in `DocLine`. */
  readonly id: number;
  readonly kind: "text" | "code" | "table" | "rule" | "raw";
  /** Of code. */
  readonly lang?: string;
  /** How it's written. */
  readonly markdown: string;
}
/** What somebody has selected, or where the caret is. */
export interface DocSelection {
  /** Its letters, line by line. A caret is one part, with none. */
  readonly parts: readonly DocPart[];
  /** How it's written. */
  readonly markdown: string;
}
/** Something that the app can do there. */
export interface DocTool {
  readonly label: string;
  /** What's shown of it over the words. Without one that's its label. */
  readonly icon?: ReactNode;
  /** Why it can't be done with these: it's shown, and does nothing. */
  readonly off?: string;
  run(): void;
}
/** Something that the app can put in a doc, beside what the format has. */
export interface DocAdd {
  readonly label: string;
  readonly icon?: ReactNode;
  /** What else somebody may look for it by. */
  readonly also?: string;
  /** -> its Markdown, and nothing goes in without any. */
  put(): string | Promise<string>;
}

/** Keep each of these the same for as long as it says the same: what's drawn is drawn again with one that's another. */
export interface DocWays {
  /** Only the doc's words, for an app that has all else around them: no bar, no tabs, and none of its look. */
  bare?: boolean;
  /** What's marked in the doc as it is now. `lines`: all of its words, in order. */
  marks?: (lines: readonly DocLine[], source: DocSource) => readonly DocMark[];
  /** Without these an @ names a person, as the doc's readers have it. */
  names?: DocNames;
  /** How a name, a date or a choice is shown, for those that the app draws by itself. */
  show?: (thing: DocThing) => HTMLElement | undefined;
  /** Somebody pressed a name, or a picture where nobody can change the doc. */
  open?: (thing: DocThing, el: HTMLElement) => void;
  /**
   * What goes where an address leads that's neither on the web nor for mail: a place of the app's, or a file. Nothing for one
   * that it doesn't know.
   */
  link?: (href: string) => (() => void) | undefined;
  /** A line that's only a link, for an app that shows it as more than that: a file to save, or another doc. */
  card?: (href: string, says: string) => ReactNode;
  /** A picture has its description under it, to type in. */
  captions?: boolean;
  /**
   * A line of a table's cell that starts as an item does, with "- ", "1. " or "- [ ] ", is shown as one. Markdown has no lists
   * in a table: any other reader shows them as the letters that they're written with.
   */
  lists?: boolean;
  /** What's under a block that isn't of the doc. */
  under?: (block: DocBlock) => ReactNode;
  /** What can be done with what's selected. Also asked for where nobody can change the doc. */
  tools?: (selected: DocSelection) => readonly DocTool[];
  /** What can be done with a block, first in its menu. */
  menu?: (block: DocBlock) => readonly DocTool[];
  adds?: readonly DocAdd[];
  /** A key, before the editor does anything with it. -> whether the app did. */
  onKey?: (e: KeyboardEvent, selected: DocSelection) => boolean;
}

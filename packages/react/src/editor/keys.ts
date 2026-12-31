// The key of a shortcut: the letter on it, or where that's of another alphabet (Russian, Greek) the one that's there on a
// keyboard with Latin letters.
const THERE: Record<string, string> = { BracketLeft: "[", BracketRight: "]" };
export const keyOf = (e: Pick<KeyboardEvent, "key" | "code">): string =>
  (
    (/^\p{L}$/u.test(e.key) && !/\p{Script=Latin}/u.test(e.key) && (/^Key(.)$/.exec(e.code)?.[1] ?? THERE[e.code])) ||
    e.key
  ).toLowerCase();
/** One that's for what a keyboard is putting together (Japanese, Chinese), Safari's last one too, which says it's over. */
export const composes = (e: KeyboardEvent): boolean => e.isComposing || e.keyCode === 229;

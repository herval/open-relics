// Words that are typed where they stand: the field is as wide and as tall as they are, in the letters of what it's in.

import type { ClipboardEvent, KeyboardEvent } from "react";
import { composes } from "../keys.js";
import { useField } from "./field.js";

export type Key = KeyboardEvent<HTMLTextAreaElement>;
export interface WordsProps {
  value: string;
  set: (typed: string) => void;
  label: string;
  /** What it shows while there's nothing in it. */
  hint?: string;
  /** May be on several lines. */
  lines?: boolean;
  /** What a key does here: whether it did something. */
  keys?: (e: Key) => boolean | void;
  paste?: (e: ClipboardEvent<HTMLTextAreaElement>) => boolean | void;
  leave?: () => void;
  enter?: () => void;
  bad?: boolean;
  /** By which it's found, to give it the keyboard. */
  name?: string;
  className?: string;
}
// Breaks, with the spaces around them, are a space. Without a pattern, which a long run of spaces makes slow.
function oneLine(typed: string): string {
  const [first, ...rest] = typed.split("\n");
  const last = rest.pop();
  if (last === undefined) return typed;
  return [first.trimEnd(), ...rest.map((line) => line.trim()).filter(Boolean), last.trimStart()].join(" ");
}
export function Words({ value, set, label, hint = "", lines, keys, paste, leave, enter, bad, name, className = "" }: WordsProps) {
  const field = useField<HTMLTextAreaElement>(value, (typed) => set(lines ? typed : oneLine(typed)));
  return (
    <span className={"or-words " + className} data-says={field.value || hint}>
      <textarea
        {...field}
        rows={1}
        name={name}
        aria-label={label}
        aria-invalid={bad || undefined}
        placeholder={hint}
        spellCheck={lines}
        onBlur={leave}
        onFocus={enter}
        onPaste={(e) => {
          if (paste?.(e)) e.preventDefault();
        }}
        onKeyDown={(e) => {
          if (composes(e.nativeEvent)) return;
          if (keys?.(e) || (e.key === "Enter" && !lines)) e.preventDefault();
        }}
      />
    </span>
  );
}

/* ---------- where the keyboard goes ---------- */

export const caretAt = (field: Element | null | undefined, at: "start" | "end" | "all" = "end"): void => {
  if (!(field instanceof HTMLTextAreaElement) && !(field instanceof HTMLInputElement)) return (field as HTMLElement | null)?.focus?.();
  field.focus({ preventScroll: true });
  const { length } = field.value;
  field.setSelectionRange?.(at === "end" ? length : 0, at === "start" ? 0 : length);
  field.scrollIntoView({ block: "nearest", inline: "nearest" });
};
/** The words at a place on the screen, and how many of their letters are before it. */
export function wordsAt(card: Element, x: number, y: number): { says: string; at: number } | undefined {
  const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    range.selectNodeContents(node);
    if (![...range.getClientRects()].some((r) => x >= r.left - 3 && x <= r.right + 3 && y >= r.top && y <= r.bottom)) continue;
    let at = 0;
    for (; at < node.length; at++) {
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      const { left, right, bottom } = range.getBoundingClientRect();
      if (y <= bottom && x < (left + right) / 2) break;
    }
    return { says: node.data, at };
  }
  return undefined;
}

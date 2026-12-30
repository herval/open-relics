// A field whose words may become others while somebody types in it: undone, or changed by somebody else.

import { useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { carried as followed, woven } from "../weave.js";

// Where a caret is once the words that it's in are others: by the same letters, before what's changed or behind it.
function carried(was: string, now: string, at: number): number {
  const most = Math.min(was.length, now.length);
  let [start, end] = [0, 0];
  while (start < most && was[start] === now[start]) start++;
  while (end < most - start && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  if (at <= start) return at;
  return at >= was.length - end ? at + now.length - was.length : followed(was, now, at);
}
/** Its caret stays by the letters it's at, and what's put together from several keys isn't touched on the way. */
export function useField<T extends HTMLInputElement | HTMLTextAreaElement>(value: string, set: (typed: string) => void) {
  const ref = useRef<T>(null);
  const [made, make] = useState<string | null>(null);
  const from = useRef("");
  const el = ref.current;
  const had = el && el === document.activeElement ? { says: el.value, start: el.selectionStart, end: el.selectionEnd } : null;
  // React has what a textarea says in its default too, as it's typed. Each time ends what Chrome takes back with one undo: that
  // would be a letter.
  useLayoutEffect(() => {
    const { current: el } = ref;
    if (el?.localName === "textarea") Object.defineProperty(el, "defaultValue", { get: () => el.value, set: () => {}, configurable: true });
  }, []);
  useLayoutEffect(() => {
    if (!el || !had || el.value === had.says || el !== document.activeElement || had.start === null || had.end === null) return;
    el.setSelectionRange(carried(had.says, el.value, had.start), carried(had.says, el.value, had.end));
  });
  return {
    ref,
    value: made ?? value,
    onChange(e: ChangeEvent<T>) {
      const typed = e.target.value;
      if (made === null) return set(typed);
      const was = from.current;
      make((from.current = typed));
      set(woven(was, typed, value));
    },
    onCompositionStart: () => make((from.current = value)),
    onCompositionEnd: () => make(null),
  };
}

/**
 * What's typed in a field that's only read once somebody is done with it. It's kept as the field is left, and as it's taken off
 * the page, with what others made of it meanwhile.
 */
export function useKept(value: string, keep: (typed: string) => void) {
  const [held, hold] = useState<{ text: string; of: string } | null>(null);
  const done = useRef<unknown>(null);
  useLayoutEffect(() => {
    if (held && held.of !== value) hold({ text: woven(held.of, held.text, value), of: value });
  });
  const leave = () => {
    // It may be left and taken off the page at once.
    if (!held || done.current === held) return;
    done.current = held;
    hold(null);
    if (held.text !== held.of) keep(held.text);
  };
  const last = useRef(leave);
  useLayoutEffect(() => {
    last.current = leave;
  });
  useLayoutEffect(() => () => last.current(), []);
  return { text: held?.text ?? value, type: (text: string) => hold({ text, of: value }), drop: () => hold(null), leave };
}

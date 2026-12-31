// A file's text, to type in. Tab moves its lines in and out, and after Escape goes on to what's next on the page, as
// elsewhere. Each word or so is a step to undo.

import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { composes } from "../keys.js";
import { carried, weaves } from "../weave.js";

/** As a field has a text: each of its lines ends with "\n" there. */
const inField = (text: string): string => text.replace(/\r\n?/g, "\n");
/** A file, once a field with its text says `now`: what's typed is in it, and the rest is as it was written, line ends and all. */
export function typedIn(file: string, now: string): string {
  const was = inField(file);
  if (was === file) return now;
  const most = Math.min(was.length, now.length);
  let start = 0;
  while (start < most && was[start] === now[start]) start++;
  let end = 0;
  while (end < most - start && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  const at = (letters: number): number => {
    let i = 0;
    for (let n = 0; n < letters; n++) i += file[i] === "\r" && file[i + 1] === "\n" ? 2 : 1;
    return i;
  };
  const [lineEnd] = /\r\n?|\n/.exec(file)!;
  return file.slice(0, at(start)) + now.slice(start, now.length - end).replaceAll("\n", lineEnd) + file.slice(at(was.length - end));
}

let steps = 0;
export interface CodeProps {
  path: string;
  text: string;
  /** `join`: what's typed with the same one is one step to undo. */
  set: (text: string, join: string) => void;
  /** Goes up when the text was changed by a step back: the caret goes there. */
  turns: number;
  bad?: boolean;
}
export function Code({ path, text, set, turns, bad }: CodeProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  const last = useRef({ kind: "", caret: -1, when: 0, turns, out: false });
  const now = useRef({ text, turns });
  const shown = useRef(text); // the file as the field has it
  const composing = useRef(false);

  // Changed by somebody else, or by a step back. Not in the middle of a word that's put together of several keys, which the
  // browser would leave there half done.
  const show = () => {
    const el = field.current;
    if (!el || composing.current) return;
    const { text, turns } = now.current;
    const turned = last.current.turns !== turns;
    last.current.turns = turns;
    shown.current = text;
    const [was, is] = [el.value, inField(text)];
    if (was === is) return;
    let end = 0;
    while (end < Math.min(was.length, is.length) && was[was.length - 1 - end] === is[is.length - 1 - end]) end++;
    const [a, b] = turned ? [is.length - end, is.length - end] : [el.selectionStart, el.selectionEnd].map((at) => carried(was, is, at));
    const { scrollTop, scrollLeft } = el;
    el.value = is;
    el.setSelectionRange(a, b);
    el.scrollTo(scrollLeft, scrollTop);
    if (!turned || document.activeElement !== el) return;
    // Where the caret is, is where a field scrolls to when it gets the keyboard.
    el.blur();
    el.focus();
  };
  useLayoutEffect(() => {
    now.current = { text, turns };
    show();
  }, [text, turns]);
  const compose = (on: boolean) => {
    composing.current = on;
    last.current.kind = "";
    // Firefox has more to say of it after its end.
    if (!on) setTimeout(show);
  };

  const typed = (kind: string) => {
    const [el, on, when] = [field.current!, last.current, Date.now()];
    const caret = el.selectionEnd;
    const goesOn = kind === on.kind && (composing.current || (Math.abs(caret - on.caret) <= 1 && when - on.when <= 1500 && el.value[caret - 1] !== "\n"));
    if (!goesOn) steps++;
    Object.assign(on, { kind, caret, when });
    // Others may have changed the file since the field had it.
    const [had, file] = [shown.current, now.current.text];
    shown.current = typedIn(had, el.value);
    set(had === file ? shown.current : weaves(path)(had, shown.current, file), `code ${steps}`);
  };
  const put = (says: string, from: number, to: number) => {
    field.current!.setRangeText(says, from, to, "end");
    typed("put");
  };
  function lines(out: boolean): void {
    const el = field.current!;
    const { value, selectionStart: a, selectionEnd: b } = el;
    const step = /^\t/m.test(value) ? "\t" : "  ";
    const start = value.lastIndexOf("\n", a - 1) + 1;
    if (!out && !value.slice(a, b).includes("\n")) return put(step, a, b);
    // The line that a selection only comes to the start of isn't in it.
    const last = b > a && value[b - 1] === "\n" ? b - 1 : b;
    const next = value.indexOf("\n", last);
    const end = next < 0 ? value.length : next;
    const was = value.slice(start, end);
    const now = was.replace(out ? /^(?:\t| {1,2})/gm : /^(?=.)/gm, out ? "" : step);
    if (now === was) return;
    const first = /^[^\n]*/.exec(now)![0].length - /^[^\n]*/.exec(was)![0].length;
    el.setRangeText(now, start, end, "end");
    el.setSelectionRange(Math.max(start, a + first), Math.max(start, b + now.length - was.length));
    typed("lines");
  }
  function key(e: KeyboardEvent<HTMLTextAreaElement>): void {
    const on = last.current;
    if (composes(e.nativeEvent) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Tab" && !on.out) {
      e.preventDefault();
      return lines(e.shiftKey);
    }
    if (e.key === "Shift") return;
    on.out = e.key === "Escape";
    if (e.key !== "Enter") return;
    // The next line starts below the start of this one.
    const { value, selectionStart: a, selectionEnd: b } = e.currentTarget;
    const start = value.lastIndexOf("\n", a - 1) + 1;
    const pad = /^[ \t]*/.exec(value.slice(start, a))![0];
    if (!pad) return;
    e.preventDefault();
    put(`\n${pad}`, a, b);
  }
  return (
    <textarea
      key={path}
      ref={field}
      className="or-text"
      name="code"
      aria-label={path}
      aria-description="Tab moves a line in. Press Escape first to go on with Tab."
      aria-invalid={bad || undefined}
      defaultValue={text}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      autoComplete="off"
      wrap="off"
      onInput={(e) => {
        const kind = (e.nativeEvent as InputEvent).inputType ?? "";
        typed(kind.startsWith("delete") ? "delete" : kind);
      }}
      onCompositionStart={() => compose(true)}
      onCompositionEnd={() => compose(false)}
      onFocus={() => (last.current.out = false)}
      onKeyDown={key}
    />
  );
}

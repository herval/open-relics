// The fields of a panel, and which is which of them while its lines and rows change.

import { createContext, useContext, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { pairs } from "../pairs.js";
import { useField } from "../view/field.js";
import { numberIn } from "../view/number.js";

/* ---------- what's typed ---------- */

/**
 * What's typed and isn't in the file. Before something is undone each hands over what it has, or takes back what can't be in
 * there: that's all that's undone then, and it says true.
 */
export const Waits = createContext<Set<() => boolean>>(new Set());
export function useWaiting(run: () => boolean): void {
  const all = useContext(Waits);
  const now = useRef(run);
  now.current = run;
  useLayoutEffect(() => {
    const one = () => now.current();
    all.add(one);
    return () => void all.delete(one);
  }, [all]);
}
/**
 * What's typed on the way to something that a field can say. The field shows that, and not what came of it, until something
 * else becomes of it. `reads`: how it's said once it's in, or undefined for what it can't say. `later`: it goes in when the
 * field is left.
 */
export function useTyped(says: string, reads: (typed: string) => string | undefined, set: (typed: string) => void, later = false) {
  const [typed, type] = useState<{ text: string; says: string } | null>(null);
  const on = typed?.says === says ? typed.text : undefined;
  const bad = !!on?.trim() && reads(on) === undefined;
  const leave = () => {
    type(null);
    if (later && on !== undefined && on !== says) set(on);
  };
  useWaiting(() => {
    if (on !== undefined) leave();
    return bad;
  });
  return {
    value: on ?? says,
    bad,
    leave,
    type(text: string) {
      const to = later ? undefined : reads(text);
      type({ text, says: to ?? says });
      if (to !== undefined) set(text);
    },
  };
}

/* ---------- the fields ---------- */

/** One of several, by its value. "" may be for none of them. */
export function Pick<T extends string>({ label, value, options, set, says }: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  set: (value: T) => void;
  /** It's said by what's around it. */
  says?: boolean;
}) {
  // One that somebody else gave it may be none of them.
  const all = options.some(([one]) => one === value) ? options : [...options, [value, value] as const];
  const field = (
    <select aria-label={says ? undefined : label} value={value} onChange={(e) => set(e.target.value as T)}>
      {all.map(([one, name], i) => (
        <option key={i} value={one}>
          {name}
        </option>
      ))}
    </select>
  );
  return says ? <Setting label={label}>{field}</Setting> : field;
}
export function Setting({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="or-set">
      <span>{label}</span>
      {children}
    </label>
  );
}
/** Said beside the words: a tick. */
export function Tick({ label, on, set }: { label: string; on: boolean; set: (on: boolean) => void }) {
  return (
    <label className="or-set">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}
/** A small box to type words in. */
export function Box({ value, set, hint, wide, label, name, max, keys }: {
  value: string;
  set: (typed: string) => void;
  hint?: string;
  wide?: boolean;
  label?: string;
  name?: string;
  max?: number;
  keys?: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const field = useField<HTMLInputElement>(value, set);
  return <input {...field} name={name} aria-label={label} data-wide={wide || undefined} placeholder={hint} maxLength={max} spellCheck={false} onKeyDown={keys} />;
}
/** `to`: the nearest that it can be. */
export function NumBox({ value, set, hint, to = (n) => n }: { value: unknown; set: (value: number | undefined) => void; hint?: string; to?: (n: number) => number }) {
  const read = (typed: string) => {
    const n = numberIn(typed);
    return typeof n === "number" ? to(n) : n;
  };
  const says = (n: unknown) => (typeof n === "number" ? String(n) : "");
  const typed = useTyped(
    says(value),
    (typed) => (read(typed) === undefined ? undefined : says(read(typed))),
    (typed) => set(read(typed) ?? undefined),
  );
  const field = useField<HTMLInputElement>(typed.value, typed.type);
  return <input {...field} inputMode="decimal" size={6} aria-invalid={typed.bad || undefined} placeholder={hint} onBlur={typed.leave} />;
}

/* ---------- which is which ---------- */

/** What each of a list goes by while it's drawn: the same still when others are put above it, or taken out. */
export interface Keys {
  all: readonly string[];
  /** The empty place's under them, where another is typed. That one goes by it from then on, so the keyboard stays in it. */
  next: string;
  /** What's done next puts something in the empty place. */
  took: () => void;
  /** Where the one that goes by it is by now, or -1. */
  at: (key: string) => number;
}
export function useKeys(things: readonly unknown[]): Keys {
  const kept = useRef({ things: [] as readonly unknown[], all: [] as string[], next: "k0", n: 0, took: false });
  const was = kept.current;
  if (was.things !== things) {
    const all = things.map(() => "");
    pairs(was.things, things, true).forEach((at, i) => at >= 0 && (all[at] = was.all[i]));
    let { next, n, took } = was;
    all.forEach((key, i) => {
      if (key) return;
      all[i] = took ? next : `k${++n}`;
      if (took) next = `k${++n}`;
      took = false;
    });
    kept.current = { things, all, next, n, took: false };
  }
  const { all, next } = kept.current;
  return { all, next, took: () => void (kept.current.took = true), at: (key) => kept.current.all.indexOf(key) };
}

/* ---------- where the keyboard goes ---------- */

/** What's done once the page shows what was just changed: the keyboard goes to a line that wasn't there before. */
export function useNext(): (run: () => void) => void {
  const next = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const run = next.current;
    next.current = null;
    run?.();
  });
  return (run) => {
    next.current = run;
  };
}
/** Whether the caret is where a key would take it out of a field: before the first letter, or after the last. */
export const atStart = ({ selectionStart, selectionEnd }: HTMLTextAreaElement): boolean => !selectionStart && !selectionEnd;
export const atEnd = ({ selectionStart, selectionEnd, value }: HTMLTextAreaElement): boolean =>
  selectionStart === value.length && selectionEnd === value.length;

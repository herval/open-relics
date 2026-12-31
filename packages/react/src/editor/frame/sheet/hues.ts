// Colors to pick one from, for what's behind cells, for their words, or for a chart's line: the format's nine, which go with
// a light page and a dark one, for cells stronger ones too, and any other by its #rrggbb.

import { color as paleOf } from "../../../colors.js";
import { darkOf, markOf, paint } from "../../../sheet-looks.js";
import { HUES } from "../../workbook/cells.js";
import { composes, el, panel, shut } from "../ui.js";
import type { At } from "../ui.js";

/** What it's a color of. */
export type For = "fill" | "color" | "line";
interface Shade {
  readonly name: string;
  readonly value: string;
  readonly shown: string;
}
const ACROSS = HUES.length;
const nameOf = (hue: string): string => hue[0].toUpperCase() + hue.slice(1);
const PALE = HUES.map((hue): Shade => ({ name: nameOf(hue), value: hue, shown: paleOf(hue, "") }));
const shades = (kind: string, of: (hue: string) => string | undefined): Shade[] =>
  HUES.map((hue) => ({ name: `${kind} ${hue}`, value: of(hue)!, shown: of(hue)! }));
const LISTS: Record<For, () => Shade[]> = {
  fill: () => [...PALE, ...shades("Strong", markOf), ...shades("Dark", darkOf)],
  color: () => HUES.map((hue) => ({ name: nameOf(hue), value: hue, shown: String(paint({ color: hue })?.color) })),
  line: () => HUES.map((hue) => ({ name: nameOf(hue), value: hue, shown: markOf(hue)! })),
};
const NONE: Record<For, string> = { fill: "No color", color: "Automatic", line: "Automatic" };
/** #abc, abc and #AABBCC as the format has them, or null. */
export function hexOf(text: string): string | null {
  const [, said] = /^\s*#?([0-9a-f]{6}|[0-9a-f]{3})\s*$/i.exec(text) ?? [];
  if (!said) return null;
  return `#${(said.length === 3 ? said.replace(/./g, "$&$&") : said).toLowerCase()}`;
}

/** `now`: the color there is. `pick`: null for none. */
export function pickColor(at: At, label: string, of: For, now: string | undefined, pick: (to: string | null) => void) {
  const box = el("div", `hues is-${of}`);
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", label);
  const done = (to: string | null): void => {
    shut();
    pick(to);
  };
  const button = (cls: string, name: string, isOn: boolean, to: string | null): HTMLButtonElement => {
    const b = el("button", cls);
    b.type = "button";
    b.setAttribute("aria-pressed", String(isOn));
    b.onclick = () => done(to);
    if (cls === "none") b.append(name);
    else {
      b.title = name;
      b.setAttribute("aria-label", name);
    }
    return b;
  };
  const none = button("none", NONE[of], now === undefined, null);
  const list = el("div", "hues-list");
  list.setAttribute("role", "group");
  list.setAttribute("aria-label", "Colors");
  const all = LISTS[of]();
  list.append(
    ...all.map(({ name, value, shown }) => {
      const b = button("hue", name, value === now?.toLowerCase(), value);
      b.style.setProperty("--hue", shown);
      if (of === "color") b.append("A");
      return b;
    }),
  );
  const other = el("label", "other", "Other");
  const field = el("input");
  const isOwn = !!now?.startsWith("#") && !all.some(({ value }) => value === now.toLowerCase());
  Object.assign(field, { value: isOwn ? now : "", placeholder: "#3a76d8", maxLength: 9, spellcheck: false });
  field.enterKeyHint = "done";
  field.oninput = () => field.removeAttribute("aria-invalid");
  field.onkeydown = (e) => {
    if (e.key !== "Enter" || composes(e)) return;
    e.preventDefault();
    const to = field.value.trim() ? hexOf(field.value) : null;
    if (to || !field.value.trim()) done(to);
    else field.setAttribute("aria-invalid", "true");
  };
  other.append(field);
  box.append(none, list, other);
  // By the arrows too, from one row of them to the next.
  box.addEventListener("keydown", (e) => {
    const buttons = [none, ...list.querySelectorAll<HTMLButtonElement>("button")];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: i ? ACROSS : 1, ArrowUp: i > ACROSS ? -ACROSS : -i }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    buttons[i + by]?.focus();
  });
  panel(at, box);
  (box.querySelector<HTMLElement>('[aria-pressed="true"]') ?? none).focus({ preventScroll: true });
}

// What's over a doc while it's edited: what there is to add, what a block can be done with, how words can look, and what a
// chip or a formula says.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { color, filled, hues, inks } from "../../colors.js";
import type { Choices } from "../../markdown.js";
import { asApp } from "../../own.js";
import { beside, Field, Icon, keys, Menu, Popup, Rows, stay, Tool, type At, type Choice } from "../view/ui.js";
import { alignIn, isCallout, setBy, sourceOf, type Block, type Doc } from "./blocks.js";
import { blockEl, isCaret, samePlace, selectedIn, wordsEl, type Range } from "./caret.js";
import { choicesFor, choicesOf, plainLabel, withChoices } from "./choices.js";
import { blockFor } from "./lines.js";
import { thingIn } from "./draw.js";
import * as edits from "./edits.js";
import { find, isHidden, newCode, newRule, newText, shapeOf, type Edit, type Place, type Shape } from "./edits.js";
import type { Editing } from "./state.js";
import { UNDERLINED } from "./state.js";
import { newTable, type Align } from "./table.js";
import { resize } from "./view.js";
import { tableMenu } from "./tables.js";
import type { DocAdd } from "./ways.js";
import { CODE, EM, markOf, oneThing, pictureOf, STRONG, STRUCK, type Mark, type Thing } from "./words.js";

/** The colors that the format names. */
export const COLORS = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"];
export const titled = (word: string): string => word[0].toUpperCase() + word.slice(1);
export const Dot = ({ of }: { of?: string }) => <b className="or-ui-dot" style={{ background: of }} />;

/* ---------- what there is to add ---------- */

export interface Kind {
  label: string;
  icon: ReactNode;
  /** What else somebody may look for it by. */
  also: string;
  says?: string;
  shape?: Shape;
  put?: (doc: Doc, at: Place) => Edit;
  /** What's next, once it's there. */
  then?: (ed: Editing, at: Place) => void;
  /** It's a file of whoever edits. */
  file?: true;
  /** It's the app's. */
  own?: DocAdd["put"];
}
const iconOf = ({ icon }: Kind): ReactNode => (typeof icon === "string" ? <Icon name={icon} /> : icon);
export const SHAPES: readonly (Kind & { shape: Shape })[] = [
  { label: "Text", icon: "text", also: "paragraph plain words", shape: "text" },
  { label: "Heading 1", icon: "h1", also: "title big #", says: "#", shape: "h1" },
  { label: "Heading 2", icon: "h2", also: "section ##", says: "##", shape: "h2" },
  { label: "Heading 3", icon: "h3", also: "###", says: "###", shape: "h3" },
  { label: "To-do", icon: "todo", also: "checkbox task checklist []", says: "[]", shape: "todo" },
  { label: "Bulleted list", icon: "bullet", also: "points unordered -", says: "-", shape: "bullet" },
  { label: "Numbered list", icon: "number", also: "ordered steps 1.", says: "1.", shape: "number" },
  { label: "Toggle", icon: "toggle", also: "fold collapse details >>", says: ">>", shape: "toggle" },
  { label: "Quote", icon: "quote", also: "citation >", says: ">", shape: "quote" },
  { label: "Callout", icon: "callout", also: "tip box note warning emoji", shape: "callout" },
  { label: "Code", icon: "code", also: "snippet ```", says: "```", shape: "code" },
];
const today = (): string => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
};
const block = (make: () => Block, at?: (block: Block) => Place) => (doc: Doc, place: Place): Edit => {
  const made = make();
  const edit = edits.insert(doc, place, [made]);
  return at ? { ...edit, from: at(made) } : edit;
};
const before = ({ id }: Block): Place => ({ id, at: 0 });
const chip = (says: string): Thing => ({ kind: "chip", source: `[[${says}]]`, says });
const among = (thing: Thing) => (doc: Doc, at: Place): Edit => edits.put(doc, at, at, oneThing(thing));
const STATUS: Choices = { name: "Status", options: [{ label: "To do" }, { label: "Doing", hue: "blue" }, { label: "Done", hue: "green" }] };
const MORE: readonly Kind[] = [
  { label: "Table", icon: "table", also: "grid rows columns", put: block(() => newTable(3, 3), ({ id }) => ({ id, cell: [0, 0], at: 0 })) },
  { label: "Picture", icon: "picture", also: "image photo screenshot", file: true, then: (ed) => choose(ed, "image/*") },
  { label: "File, video or sound", icon: "file", also: "attachment pdf upload audio", file: true, then: (ed) => choose(ed) },
  { label: "Divider", icon: "rule", also: "line rule hr ---", says: "---", put: block(() => newRule()) },
  { label: "Formula", icon: "formula", also: "equation tex latex math", put: block(() => newCode("math"), before), then: (ed, { id }) => ed.show(id) },
  {
    label: "Diagram",
    icon: "diagram",
    also: "mermaid flowchart sequence graph chart",
    put: block(() => newCode("mermaid", "flowchart LR\n  A[First] --> B[Then]"), before),
    then: (ed, { id }) => ed.show(id),
  },
  { label: "Question for an agent", icon: "ask", also: "prompt ask button", put: block(() => newCode("ask")) },
  { label: "Date", icon: "date", also: "today day deadline", put: (doc, at) => among(chip(today()))(doc, at) },
  {
    label: "Choice",
    icon: "choice",
    also: "status dropdown select tag",
    put(doc, at) {
      const list = choicesOf(doc)[0] ?? STATUS;
      const edit = among(chip(`${list.name}: ${list.options[0].label}`))(doc, at);
      return list === STATUS ? { ...edit, doc: withChoices(edit.doc, STATUS) } : edit;
    },
  },
  { label: "Contents", icon: "toc", also: "table of contents headings outline", put: block(() => newCode("toc")) },
  { label: "Footnote", icon: "note", also: "reference source", put: edits.footnote },
];
const more = (ed: Editing): readonly Kind[] => [
  ...MORE.filter(({ file }) => !file || ed.link.attaches),
  ...(ed.ways?.adds ?? []).map(({ label, icon, also = "", put }): Kind => ({ label, icon, also, own: put })),
];
export function matching(ed: Editing, q: string): Kind[] {
  const kinds: readonly Kind[] = [...SHAPES, ...more(ed)];
  // To-do is found by todo too.
  const plain = (text: string) => text.toLowerCase().replace(/(\w)-(?=\w)/g, "$1").split(/\s+/).filter(Boolean);
  const words = plain(q);
  const has = (text: string) => words.every((word) => plain(text).some((one) => one.startsWith(word)));
  // Those that are called so come before those that may be.
  const named = kinds.filter(({ label }) => has(label));
  return [...named, ...kinds.filter((kind) => !named.includes(kind) && has(`${kind.label} ${kind.also}`))];
}
/** A file, or more, of whoever edits. */
export function choose(ed: Editing, accept = "", once?: (file: File) => void): void {
  const field = document.createElement("input");
  Object.assign(field, { type: "file", accept, multiple: !once });
  field.onchange = () => {
    const files = [...(field.files ?? [])];
    if (once) files[0] && once(files[0]);
    else if (files.length) void ed.attach(files);
  };
  field.click();
}
/** Puts one where the caret is, in place of the / and what was typed after it, or after a block. */
export function add(ed: Editing, kind: Kind, after?: number): void {
  const { open } = ed;
  ed.open = null;
  let { doc } = ed;
  let at: Place;
  if (after !== undefined) {
    const i = find(doc.blocks, after);
    const one = doc.blocks[i];
    const empty = one.kind === "text" && !sourceOf(one).trim() && !one.item && !one.level;
    if (empty) at = { id: after, at: 0 };
    else {
      const line = newText({ depth: one.depth, ...(one.quote && { quote: one.quote }) });
      const blocks = [...doc.blocks];
      blocks.splice(edits.endOf(blocks, i), 0, line);
      doc = edits.settled(doc, blocks);
      at = { id: line.id, at: 0 };
    }
  } else {
    const range = ed.range();
    if (!range) return;
    [, at] = range;
    if (open?.is === "add" && open.id === at.id) ({ doc, from: at } = edits.cut(doc, { id: at.id, at: open.start }, at));
  }
  const here = doc.blocks[find(doc.blocks, at.id)];
  let edit: Edit = { doc, from: at };
  let more: Parameters<Editing["do"]> | undefined;
  if (kind.shape) {
    // A line that says something stays what it is.
    if (here.kind === "text" && (ed.wordsAt(at, doc)?.text ?? "").trim()) {
      const line = newText({ depth: here.depth, ...(here.quote && { quote: here.quote }) });
      const blocks = [...doc.blocks];
      blocks.splice(find(blocks, at.id) + 1, 0, line);
      doc = edits.settled(doc, blocks);
      at = { id: line.id, at: 0 };
    }
    if (kind.shape === "toggle") ed.unfolded.add(at.id);
    more = ed.spaced(edits.turn(doc, [at.id], kind.shape), at.id);
  } else if (kind.put) edit = kind.put(doc, at);
  ed.do(...(more ?? [edit]));
  ed.focus();
  if (kind.own) void ed.put(edit.from, kind.own);
  kind.then?.(ed, edit.from);
}
/** What there is for what's typed after a /, or after an @ among the app's names. */
export function Offers({ ed }: { ed: Editing }) {
  const { open, ways } = ed;
  const typed = open?.is === "add" || open?.is === "name" ? open : null;
  const found: readonly Choice[] =
    typed?.is === "add"
      ? matching(ed, typed.q).map((kind) => ({ label: kind.label, says: kind.says, icon: iconOf(kind), run: () => add(ed, kind) }))
      : typed
        ? (ways?.names?.find?.(typed.q, typed) ?? []).map((one) => ({ ...one, run: () => ed.name(one) }))
        : [];
  const none = !!typed && !found.length;
  const active = Math.min(typed?.active ?? 0, found.length - 1);
  useEffect(() => {
    if (none) ed.over(null);
  }, [ed, none]);
  useEffect(() => {
    if (!typed || none) return;
    ed.keys = (e) => {
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (step) ed.over({ ...typed, active: (active + step + found.length) % found.length });
      else if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) found[active].run!();
      else return false;
      return true;
    };
    return () => {
      ed.keys = null;
    };
  });
  if (!typed || none) return null;
  return (
    <Popup at={ed.rect} close={() => ed.over(null)} label={typed.is === "add" ? "Add" : (ways?.names?.label ?? "Names")} role="listbox" className="or-ui-menu">
      <Rows items={found} active={active} pick={({ run }) => run!()} />
    </Popup>
  );
}
export function AddMenu({ ed, id, by, close }: { ed: Editing; id: number; by: Element; close: () => void }) {
  const items = (kinds: readonly Kind[]): Choice[] =>
    kinds.map((kind) => ({ label: kind.label, says: kind.says, icon: iconOf(kind), run: () => add(ed, kind, id) }));
  return <Menu at={beside(by)} by={by} label="Add a block" close={close} items={[...items(SHAPES), null, ...items(more(ed))]} />;
}

/* ---------- a block's menu ---------- */

const SIDES: readonly [Align, string][] = [
  ["left", "Left"],
  ["center", "Center"],
  ["right", "Right"],
];
export function shapes(ed: Editing, ids: readonly number[]): Choice[] {
  const now = ids.map((id) => ed.block(id)).map((one) => one && shapeOf(one));
  return SHAPES.map((kind) => ({
    label: kind.label,
    icon: iconOf(kind),
    on: now.every((one) => one === kind.shape),
    run: () => ed.turn(kind.shape, [...ids]),
  }));
}
// What a callout may start with. Any other can be typed there.
const SIGNS: readonly [sign: string, label: string][] = [
  ["💡", "Idea"],
  ["ℹ️", "Note"],
  ["⚠️", "Warning"],
  ["❗", "Important"],
  ["❓", "Question"],
  ["✅", "Done"],
  ["📌", "Pin"],
  ["🎯", "Goal"],
  ["📝", "Draft"],
  ["🔥", "Urgent"],
  ["🚧", "In progress"],
  ["🎉", "Celebration"],
];
function signed(ed: Editing, { id, quote }: Block): Choice[] {
  const text = ed.wordsAt({ id })?.text ?? "";
  if (!quote || !isCallout(text) || ed.doc.blocks.find((one) => one.quote?.id === quote.id)?.id !== id) return [];
  const now = text.slice(0, edits.signOf(text)).trim();
  const signs = () => SIGNS.map(([sign, label]) => ({ label, icon: sign, run: () => ed.do(edits.calledBy(ed.doc, id, sign)) }));
  return [{ label: "Sign", icon: now, more: signs }];
}
export function blockMenu(ed: Editing, id: number, ask: (what: "says") => void): (Choice | null)[] {
  const one = ed.block(id);
  if (!one) return [];
  const some = ed.selected().map((b) => b.id);
  const ids = some.includes(id) ? some : [id];
  const all = ids.map((n) => ed.block(n)!);
  const picture = one.kind === "text" && ed.isPicture(one) ? ed.wordsAt(one)?.things.get(0) : undefined;
  const sided = all.every((b) => b.kind === "text" && !b.item && b.note === undefined);
  const side = alignIn(setBy(one)?.attrs) ?? "left";
  const set = (more: Partial<Thing>) => ed.do(edits.withThing(ed.doc, { id, at: 0 }, pictureOf(picture!, more)));
  const sides = (now: string, run: (to: Align) => void): Choice => ({
    label: "Side",
    icon: <Icon name={now} />,
    more: () => SIDES.map(([to, label]) => ({ label, on: now === to, run: () => run(to) })),
  });
  const own = ed.ways?.menu?.(blockFor(one)).filter(({ off }) => !off) ?? [];
  const source = one.kind === "raw" ? "Change the Markdown" : one.kind === "code" && /^math\b/.test(one.lang) ? "Change the formula" : one.kind === "code" && /^mermaid\b/.test(one.lang) ? "Change the diagram" : "";
  return [
    ...own.map(({ label, icon, run }) => ({ label, icon, run })),
    null,
    ...(one.kind === "table" ? tableMenu(ed, id) : []),
    source ? { label: source, icon: <Icon name="pen" />, run: () => ed.show(id) } : null,
    ...(picture
      ? [
          ed.link.attaches ? { label: "Replace…", icon: <Icon name="picture" />, run: () => choose(ed, "", (file) => void replace(ed, id, file)) } : null,
          { label: "Description…", icon: <Icon name="text" />, run: () => ask("says") },
          sides(picture.align ?? "left", (to) => set({ align: to === "left" ? undefined : to })),
          ...(picture.width ? [{ label: "Original size", icon: <Icon name="size" />, run: () => resize(ed, one, undefined) }] : []),
        ]
      : []),
    null,
    all.every((b) => (b.kind === "text" && !edits.isThing(b, ed.names) && b.note === undefined) || (b.kind === "code" && ed.typesIn(b)))
      ? { label: "Turn into", icon: <Icon name="text" />, more: () => shapes(ed, ids) }
      : null,
    sided && !picture ? sides(side, (to) => ed.do(edits.aligned(ed.doc, ids, to === "left" ? undefined : to))) : null,
    ...signed(ed, one),
    null,
    { label: "Duplicate", icon: <Icon name="copy" />, says: keys("Mod+D"), run: () => ed.do(edits.duplicate(ed.doc, ids)) },
    { label: "Move up", icon: <Icon name="up" />, says: keys("Mod+Shift+↑"), run: () => ed.do(edits.nudge(ed.doc, ids, -1)) },
    { label: "Move down", icon: <Icon name="under" />, says: keys("Mod+Shift+↓"), run: () => ed.do(edits.nudge(ed.doc, ids, 1)) },
    null,
    { label: "Delete", icon: <Icon name="trash" />, bad: true, run: () => ed.do(edits.remove(ed.doc, ids)) },
  ];
}
async function replace(ed: Editing, id: number, file: File): Promise<void> {
  try {
    const src = await ed.link.attach(file);
    const thing = ed.wordsAt({ id })?.things.get(0);
    if (thing) ed.do(edits.withThing(ed.doc, { id, at: 0 }, pictureOf(thing, { src })));
  } catch (e) {
    ed.link.say((e as Error).message);
  }
}

/* ---------- how words look ---------- */

export const useSelected = (ed: Editing) =>
  useSyncExternalStore(
    ed.subscribe,
    () => ed.sel,
    () => null,
  );
const LOOKS: readonly [Mark, icon: string, label: string, keys: string][] = [
  [STRONG, "bold", "Bold", "Mod+B"],
  [EM, "italic", "Italic", "Mod+I"],
  [UNDERLINED, "underline", "Underline", "Mod+U"],
  [STRUCK, "strike", "Strikethrough", "Mod+Shift+X"],
  [CODE, "code", "Code", "Mod+E"],
];
export function Looks({ ed }: { ed: Editing }) {
  useSelected(ed);
  const link = useRef<HTMLSpanElement>(null);
  return (
    <span className="or-ui-group" ref={link}>
      {LOOKS.map(([mark, icon, label, key]) => (
        <Tool key={icon} icon={icon} label={`${label} (${keys(key)})`} on={ed.isOn(mark)} run={() => ed.toggle(mark)} />
      ))}
      <Tool icon="link" label={`Link (${keys("Mod+K")})`} opens on={ed.open?.is === "link"} run={() => ed.over({ is: "link" })} />
      <Tool icon="ink" label="Color and more" opens on={ed.open?.is === "color"} run={() => ed.over({ is: "color" })} />
    </span>
  );
}
const touched = () => matchMedia("(pointer: coarse)").matches;
/** Beside what's selected: how it looks, and what else can be done with it. */
export function Bubble({ ed }: { ed: Editing }) {
  const sel = useSelected(ed);
  const [pressed, setPressed] = useState(false);
  // The keyboard is somewhere else by now: in a field of the app's, say.
  const [away, setAway] = useState(false);
  // The app did something with this one.
  const [had, setHad] = useState<Range | null>(null);
  const done = !!had && !!sel && samePlace(had.anchor, sel.anchor) && samePlace(had.focus, sel.focus);
  useEffect(() => {
    if (had && !done) setHad(null);
  }, [had, done]);
  useEffect(() => {
    const moved = () => {
      const { root } = ed;
      const { activeElement: on, body } = document;
      setAway(!on || on === body ? !root || !selectedIn(root) : !root?.contains(on) && !on.closest(".or-ui-pop"));
    };
    document.addEventListener("focusin", moved);
    document.addEventListener("selectionchange", moved);
    return () => {
      document.removeEventListener("focusin", moved);
      document.removeEventListener("selectionchange", moved);
    };
  }, [ed]);
  useEffect(() => {
    const down = (e: Event) => ed.root?.contains(e.target as Node) && setPressed(true);
    const up = () => setPressed(false);
    addEventListener("pointerdown", down, true);
    addEventListener("pointerup", up, true);
    addEventListener("pointercancel", up, true);
    return () => {
      removeEventListener("pointerdown", down, true);
      removeEventListener("pointerup", up, true);
      removeEventListener("pointercancel", up, true);
    };
  }, [ed]);
  // With a finger, the system has its own menu there, and the bar has the looks, where there's one.
  const finger = touched();
  if (!sel || isCaret(sel) || pressed || away || done || ed.open || ed.source !== null || ed.picked(sel)) return null;
  const range = ed.range(sel);
  if (!range) return null;
  const looks = !ed.still && !(finger && !ed.ways?.bare) && edits.pieces(ed.doc, ...range).some(({ from, to }) => to > from);
  const chosen = ed.ways?.tools && ed.chosen();
  const tools = chosen?.parts.some(({ from, to }) => to > from) ? ed.ways!.tools!(chosen) : [];
  if (!looks && !tools.length) return null;
  const [first] = ed.selected();
  const shape = first && SHAPES.find((one) => one.shape === shapeOf(first));
  return (
    <Popup at={ed.rect} over={!finger} middle stays close={() => {}} label={looks ? "Look of the words" : "The words"} role="toolbar" className="or-ui-bubble">
      {looks && !range[0].cell && <Turner ed={ed} label={shape?.label ?? "Text"} />}
      {looks && <Looks ed={ed} />}
      {tools.length > 0 && (
        <span className="or-ui-group">
          {tools.map(({ label, icon, off, run }) => (
            <button
              key={label}
              type="button"
              className="or-ui-tool"
              title={off || label}
              aria-label={label}
              disabled={!!off}
              onClick={() => {
                setHad(sel);
                run();
              }}
            >
              {icon ?? label}
            </button>
          ))}
        </span>
      )}
    </Popup>
  );
}
export function Turner({ ed, label, off }: { ed: Editing; label: string; off?: boolean }) {
  const [by, setBy] = useState<HTMLElement | null>(null);
  return (
    <>
      <button type="button" className="or-ui-tool or-ui-turn" aria-haspopup="true" aria-expanded={!!by} title="Turn into" disabled={off} onClick={(e) => setBy(by ? null : e.currentTarget)}>
        {label}
        <Icon name="down" size={15} />
      </button>
      {by && (
        <Menu
          at={beside(by)}
          by={by}
          label="Turn into"
          items={shapes(ed, ed.selected().map(({ id }) => id))}
          close={() => {
            setBy(null);
            ed.focus();
          }}
        />
      )}
    </>
  );
}
export function Colors({ ed }: { ed: Editing }) {
  const range = ed.range();
  if (!range) return null;
  const set = (mark: Mark | undefined, t: Mark["t"]) => {
    ed.over(null);
    if (mark) ed.do(edits.look(ed.doc, ...range, mark, true));
    else ed.do(edits.unlook(ed.doc, ...range, (m) => m.t === t));
    ed.focus();
  };
  const row = (t: "span" | "mark", label: string, of: Record<string, string>) => (
    <div role="group" aria-label={label}>
      <small>{label}</small>
      <button type="button" title="None" aria-label={`${label}: none`} onClick={() => set(undefined, t)}>
        <Icon name="x" size={14} />
      </button>
      {COLORS.map((name) => (
        <button key={name} type="button" title={titled(name)} aria-label={`${label}: ${name}`} onClick={() => set(markOf({ t, c: name }), t)}>
          {t === "span" ? <b style={{ color: of[name] }}>A</b> : <Dot of={of[name]} />}
        </button>
      ))}
    </div>
  );
  const plain: [string, () => void][] = [
    ["Superscript", () => ed.toggle(markOf({ t: "sup" }))],
    ["Subscript", () => ed.toggle(markOf({ t: "sub" }))],
    ["Clear", () => ed.do(edits.unlook(ed.doc, ...range, ({ t }) => t !== "link"))],
  ];
  return (
    <Popup at={ed.rect} middle close={() => ed.over(null)} label="Color and more" className="or-ui-colors">
      {row("span", "Words", inks)}
      {row("mark", "Behind", hues)}
      <div>
        {plain.map(([label, run]) => (
          <button
            key={label}
            type="button"
            onClick={() => {
              ed.over(null);
              run();
              ed.focus();
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </Popup>
  );
}

const isLink = ({ t }: Mark): boolean => t === "link";
/** What an address is that somebody typed: one of a site may be without its https. */
const addressOf = (typed: string): string | undefined => {
  const said = typed.trim();
  if (/^(?:https?:\/\/|mailto:)\S+$/i.test(said)) return said;
  if (/^[^\s@/]+@[^\s@/]+\.\w+$/.test(said)) return `mailto:${said}`;
  if (/^[\w-]+(?:\.[\w-]+)+(?:[/?#:]\S*)?$/.test(said)) return /^files\//.test(said) ? said : `https://${said}`;
  return /^files\/[^\s]+$/.test(said) ? said : undefined;
};
export function LinkPanel({ ed }: { ed: Editing }) {
  const range = ed.range();
  const [bad, setBad] = useState(false);
  if (!range) return null;
  let [from, to] = range;
  const words = ed.wordsAt(from);
  const on = words && edits.around(words, from.at, isLink);
  const caret = isCaret({ anchor: from, focus: to });
  if (caret && on) [from, to] = [{ ...from, at: on.from }, { ...to, at: on.to }];
  const shut = () => {
    ed.over(null);
    ed.focus();
  };
  const had = on?.mark.href ?? "";
  return (
    <Popup at={ed.rect} close={shut} label="Link">
      <Field
        label="Address"
        hint="https://…"
        value={had}
        button={had ? "Change" : "Link"}
        done={(typed) => {
          const href = addressOf(typed) ?? (ed.leads(typed.trim()) ? typed.trim() : "");
          if (!href) return setBad(true);
          const mark = markOf({ t: "link", href });
          shut();
          if (!caret || on) return ed.do(edits.look(ed.doc, from, to, mark, true));
          ed.type({ text: href, marks: Array.from(href, () => [markOf({ t: "link", href, auto: true })]), things: new Map() });
        }}
      >
        {had && (
          <button
            type="button"
            onClick={() => {
              shut();
              ed.do(edits.unlook(ed.doc, from, to, isLink));
            }}
          >
            Remove
          </button>
        )}
        {bad && <p role="alert">Write an address, such as https://example.com</p>}
      </Field>
    </Popup>
  );
}
/** Beside a link that the caret is in: where it goes, and a way there. */
export function LinkTip({ ed }: { ed: Editing }) {
  const sel = useSelected(ed);
  if (!sel || !isCaret(sel) || ed.open || !ed.root?.contains(document.activeElement)) return null;
  const [from] = ed.range(sel) ?? [];
  const words = from && ed.wordsAt(from);
  if (!words) return null;
  const on = edits.around(words, from.at, isLink);
  if (!on?.mark.href || from.at === on.from || (from.at === on.to && !on.mark.auto && on.to === words.text.length)) return null;
  const { href } = on.mark;
  const goes = ed.leads(href);
  return (
    <Popup at={ed.rect} stays close={() => {}} label="Link" className="or-ui-tip">
      <span>{href.replace(/^https?:\/\//, "")}</span>
      {goes && <Tool icon="open" label="Open" run={goes} />}
      <Tool icon="pen" label="Change the link" run={() => ed.over({ is: "link" })} />
    </Popup>
  );
}

/* ---------- what a chip or a formula says ---------- */

export function ThingPanel({ ed, place, by }: { ed: Editing; place: Place; by: HTMLElement }) {
  const { host } = ed;
  const thing = thingIn(by);
  const shut = () => {
    ed.over(null);
    ed.focus();
  };
  const set = (now: Thing | undefined, join = "") => ed.do(edits.withThing(ed.doc, place, now), join);
  if (!thing) return null;
  // Its element may be another by now: where it was is where it is.
  const at: At = () => {
    const line = ed.root && wordsEl(ed.root, place);
    const now = by.isConnected ? by : [...(line?.querySelectorAll<HTMLElement>("[data-t]") ?? [])].find((el) => thingIn(el)?.kind === thing.kind);
    return now?.getBoundingClientRect() ?? line?.getBoundingClientRect();
  };
  const remove = { label: "Delete", icon: <Icon name="trash" />, bad: true, run: () => set(undefined) };
  if (thing.kind === "chip" && /^\d{4}-\d\d-\d\d$/.test(thing.says))
    return (
      <Popup at={at} by={by} close={shut} label="Date">
        <Field
          label="Date"
          type="date"
          value={thing.says}
          done={(day) => {
            shut();
            if (/^\d{4}-\d\d-\d\d$/.test(day)) set(chip(day));
          }}
        >
          <button
            type="button"
            onClick={() => {
              shut();
              set(undefined);
            }}
          >
            Delete
          </button>
        </Field>
      </Popup>
    );
  const says = /^([^:]+):\s*(.+)$/.exec(thing.says);
  if (thing.kind === "chip" && says) return <Chooser ed={ed} at={at} by={by} name={says[1].trim()} now={says[2].trim()} set={(label) => set(label ? chip(`${says[1].trim()}: ${label}`) : undefined)} close={shut} />;
  if (thing.kind === "math") return <Formula at={at} by={by} tex={thing.says} host={host} close={shut} set={(tex) => set(tex ? { kind: "math", source: `$${tex}$`, says: tex } : undefined)} />;
  if (thing.kind === "image")
    return (
      <Popup at={at} by={by} close={shut} label="Description">
        <Field
          label="Description"
          value={thing.says}
          done={(says) => {
            shut();
            set(pictureOf(thing, { says: says.trim() }));
          }}
        />
      </Popup>
    );
  return <Menu at={at} by={by} label="Chip" close={shut} items={[remove]} />;
}
function Chooser({ ed, at, by, name, now, set, close }: {
  ed: Editing;
  at: At;
  by: Element;
  name: string;
  now: string;
  set: (label: string | undefined) => void;
  close: () => void;
}) {
  const list = choicesFor(ed.doc).find((one) => one.name === name) ?? { name, options: [{ label: now }] };
  const [changes, setChanges] = useState<Choices["options"] | null>(null);
  if (!changes)
    return (
      <Menu
        at={at}
        by={by}
        label={name}
        close={close}
        items={[
          ...list.options.map(({ label, hue }) => ({ label, on: label === now, icon: <Dot of={color(hue, "var(--or-own-chip, #e6eeef)")} />, run: () => set(label) })),
          null,
          { label: "Change the choices…", icon: <Icon name="pen" />, stays: true, run: () => setChanges(list.options) },
          { label: "Delete", icon: <Icon name="trash" />, bad: true, run: () => set(undefined) },
        ]}
      />
    );
  const keep = () => {
    const options = changes.map(({ label, hue }) => ({ label: plainLabel(label), hue })).filter(({ label }, i, all) => label && all.findIndex((one) => one.label === label) === i);
    close();
    if (options.length) ed.do(withChoices(ed.doc, { name, options }));
  };
  const change = (i: number, more: Partial<Choices["options"][number]>) => setChanges(changes.map((one, k) => (k === i ? { ...one, ...more } : one)));
  return (
    <Popup at={at} by={by} label={`What ${name} can be`} close={close} className="or-ui-list">
      {changes.map(({ label, hue }, i) => (
        <div key={i}>
          <select aria-label={`Color of ${label}`} value={hue ?? ""} style={filled(hue)} onChange={(e) => change(i, { hue: e.target.value || undefined })}>
            <option value="">No color</option>
            {COLORS.map((one) => (
              <option key={one} value={one}>
                {titled(one)}
              </option>
            ))}
          </select>
          <input aria-label="Choice" value={label} onChange={(e) => change(i, { label: e.target.value })} />
          <Tool icon="x" label={`Remove ${label}`} run={() => setChanges(changes.filter((_, k) => k !== i))} />
        </div>
      ))}
      <div>
        <button type="button" onClick={() => setChanges([...changes, { label: "" }])}>
          <Icon name="plus" size={15} /> Add a choice
        </button>
        <button type="button" className="or-ui-go" onClick={keep}>
          Done
        </button>
      </div>
    </Popup>
  );
}
function Formula({ at, by, tex, host, set, close }: {
  at: At;
  by: Element;
  tex: string;
  host?: Editing["host"];
  set: (tex: string) => void;
  close: () => void;
}) {
  const [now, setNow] = useState(tex);
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => field.current?.focus({ preventScroll: true }), []);
  const said = now.trim().replace(/\n/g, " ");
  const keep = () => {
    close();
    if (said !== tex) set(said);
  };
  return (
    <Popup at={at} by={by} close={keep} label="Formula">
      <form
        className="or-ui-form"
        onSubmit={(e) => {
          e.preventDefault();
          keep();
        }}
      >
        <input ref={field} aria-label="The formula, in TeX" placeholder="x^2" value={now} spellCheck={false} onChange={(e) => setNow(e.target.value)} />
        <button type="submit" className="or-ui-go">
          Done
        </button>
        {host?.renderBlock && said && <p className="or-ui-shows">{asApp(host.renderBlock("inlineMath", said), "span")}</p>}
      </form>
    </Popup>
  );
}

/* ---------- beside the blocks ---------- */

/** What can be done with a block, at its left: to put another after it, to open its menu, and to take it somewhere else. */
export function Gutter({ ed, page }: { ed: Editing; page: React.RefObject<HTMLDivElement | null> }) {
  const [on, setOn] = useState<number | null>(null);
  const [adds, setAdds] = useState<{ id: number; by: Element } | null>(null);
  const [drop, setDrop] = useState<{ left: number; top: number; width: number } | null>(null);
  const [, measured] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const menu = ed.open?.is === "block" ? ed.open.id : null;
  const id = menu ?? adds?.id ?? on;
  const shows = id !== null;
  useEffect(() => {
    const el = page.current;
    if (!el) return;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.buttons) return;
      if (box.current?.contains(e.target as Node)) return;
      const now = blockAt(ed, e.clientX, e.clientY);
      setOn(now ? Number(now.dataset.b) : null);
    };
    const leave = () => setOn(null);
    const type = () => setOn(null);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("keydown", type);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("keydown", type);
    };
  }, [ed, page]);
  // What's above it may grow without the doc being drawn again: a picture that's there at last, or something of the app's.
  useEffect(() => {
    if (!shows || !ed.root) return;
    const seen = new ResizeObserver(() => measured((n) => n + 1));
    seen.observe(ed.root);
    return () => seen.disconnect();
  }, [ed, shows]);
  // Beside its first line, wherever that is now.
  useLayoutEffect(() => {
    const [el, to, own] = [id !== null && ed.root && blockEl(ed.root, id), page.current, box.current];
    if (!el || !to || !own) return;
    const line = el.dataset.w === "" ? el : (el.querySelector<HTMLElement>("[data-w]") ?? el);
    const style = getComputedStyle(line);
    const [a, b] = [line.getBoundingClientRect(), to.getBoundingClientRect()];
    const high = Math.min(a.height, Number.parseFloat(style.lineHeight) || 24);
    own.style.top = `${a.top - b.top + (Number.parseFloat(style.paddingTop) || 0) + high / 2 - 14}px`;
    const { left } = ed.root!.getBoundingClientRect();
    own.style.left = `${left - b.left - 54}px`;
    // An app's own page may have no room for them.
    own.style.visibility = ed.ways?.bare && left < 54 ? "hidden" : "";
  });
  function grab(e: React.PointerEvent<HTMLButtonElement>) {
    if (e.button || id === null) return;
    e.preventDefault();
    const grip = e.currentTarget;
    const from = { x: e.clientX, y: e.clientY };
    const some = ed.selected().map((one) => one.id);
    const ids = some.includes(id) ? some : [id];
    let to: edits.Spot | null = null;
    let moved = false;
    grip.setPointerCapture(e.pointerId);
    grip.onpointermove = (m) => {
      if (!moved && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 5) return;
      moved = true;
      if (m.clientY < 60) scrollBy(0, -12);
      else if (m.clientY > innerHeight - 60) scrollBy(0, 12);
      const found = spotAt(ed, ids, m.clientX, m.clientY);
      to = found?.spot ?? null;
      const b = page.current!.getBoundingClientRect();
      setDrop(found ? { left: found.left - b.left, top: found.top - b.top, width: found.width } : null);
    };
    const end = (e: PointerEvent) => {
      grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
      setDrop(null);
      if (e.type !== "pointerup") return;
      if (moved) {
        if (to) ed.do({ doc: edits.move(ed.doc, ids, to), from: { id: ids[0], at: 0 } });
        ed.focus();
      } else ed.over(menu === id ? null : { is: "block", id, by: grip });
    };
    grip.onpointerup = end;
    grip.onpointercancel = end;
  }
  if (id === null) return null;
  return (
    <>
      <div ref={box} className="or-gutter" onMouseDown={stay}>
        <button type="button" title="Add a block" aria-label="Add a block" onClick={(e) => setAdds(adds ? null : { id, by: e.currentTarget })}>
          <Icon name="plus" />
        </button>
        <button type="button" title="Drag to move, press for more" aria-label="Block menu" aria-haspopup="menu" onPointerDown={grab}>
          <Icon name="grip" />
        </button>
      </div>
      {drop && <div className="or-drop" style={drop} />}
      {adds && <AddMenu ed={ed} id={adds.id} by={adds.by} close={() => setAdds(null)} />}
    </>
  );
}
function blockAt(ed: Editing, x: number, y: number): HTMLElement | null {
  const { root } = ed;
  if (!root) return null;
  const { left, right } = root.getBoundingClientRect();
  const at = document.elementsFromPoint(Math.max(left + 2, Math.min(x, right - 2)), y).find((el) => root.contains(el) && el !== root);
  const found = at?.closest<HTMLElement>("[data-b]");
  if (found && root.contains(found)) return found;
  // Between two: the one that's nearer.
  let [best, far] = [null as HTMLElement | null, 28];
  for (const el of root.querySelectorAll<HTMLElement>("[data-b]")) {
    const r = el.getBoundingClientRect();
    const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    if (d < far) [best, far] = [el, d];
  }
  return best;
}
const STEP = 40;
/** Where blocks would go that are let go of here, and the line that shows it. */
function spotAt(ed: Editing, ids: readonly number[], x: number, y: number): { spot: edits.Spot; left: number; top: number; width: number } | null {
  const { root, doc } = ed;
  if (!root) return null;
  const gone = new Set(edits.withInner(doc.blocks, ids).map(({ id }) => id));
  const all = [...root.querySelectorAll<HTMLElement>("[data-b]")].filter((el) => !gone.has(Number(el.dataset.b)));
  const near = all.findIndex((el) => {
    const r = el.getBoundingClientRect();
    return y < (r.top + r.bottom) / 2;
  });
  const [under, over] = near < 0 ? [undefined, all.at(-1)] : [all[near], all[near - 1]];
  const [a, b] = [over && ed.block(Number(over.dataset.b)), under && ed.block(Number(under.dataset.b))];
  // Between one that's in a quote and one that isn't, it's in it where the pointer is.
  const inside = under?.closest("blockquote") ?? null;
  const quote = !a ? b?.quote : !b || a.quote?.id !== b.quote?.id ? (inside && b && y > inside.getBoundingClientRect().top ? b.quote : a.quote?.id === b?.quote?.id || !over?.closest("blockquote") ? a.quote : y < over.closest("blockquote")!.getBoundingClientRect().bottom ? a.quote : b?.quote) : a.quote;
  const flow = quote?.id ?? 0;
  const edge = (over ?? under)!;
  const holder = (quote && (a?.quote?.id === flow ? over : under)?.closest("blockquote")) || root;
  const left = holder.getBoundingClientRect().left + (quote ? 18 : 0);
  const same = (one?: Block) => (one && (one.quote?.id ?? 0) === flow ? one : undefined);
  const most = same(a) ? a!.depth + (a!.item ? 1 : 0) : 0;
  const least = same(b) ? Math.min(b!.depth, most) : 0;
  const depth = Math.max(least, Math.min(most, Math.round((x - left - 20) / STEP)));
  const r = edge.getBoundingClientRect();
  const top = over ? (under ? (r.bottom + under.getBoundingClientRect().top) / 2 : r.bottom + 2) : r.top - 2;
  // Before what comes after it in the doc, with what nobody sees.
  let i = a ? find(doc.blocks, a.id) + 1 : 0;
  if (b) i = find(doc.blocks, b.id);
  else while (doc.blocks[i] && gone.has(doc.blocks[i].id)) i++;
  const before = doc.blocks[i];
  if (!b && a && ed.block(a.id)?.item?.folds && !ed.unfolded.has(a.id)) i = edits.endOf(doc.blocks, find(doc.blocks, a.id));
  return { spot: { before: before && !isHidden(before) ? before.id : b?.id, depth, quote }, left: left + depth * STEP, top: top - 1, width: holder.getBoundingClientRect().right - left - depth * STEP };
}

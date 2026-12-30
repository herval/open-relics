// A doc as it's shown while it's edited: as its reader has it, one block after another, with lines that can be typed in. What
// isn't words, a picture or a diagram, is drawn by the reader and the app, and is changed from its menu or its source.

import {
  createElement,
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Live as LiveBlock } from "../../blocks.js";
import { filled } from "../../colors.js";
import { Markdown } from "../../markdown.js";
import { asset } from "../../files.js";
import { asApp } from "../../own.js";
import { resolvePath, SOUND, VIDEO } from "../../paths.js";
import type { Files, Host } from "../../registry.js";
import { LOST } from "../live.js";
import { useField, useKept } from "../view/field.js";
import { stay } from "../view/ui.js";
import { Words as Typed } from "../view/words.js";
import { alignIn, depthIn, isCallout, sourceOf, wordsIn, type Block, type Code, type Doc, type Quote, type Table, type Text } from "./blocks.js";
import { attributesOf, NOTHING, thingIn, type Shown } from "./draw.js";
import * as edits from "./edits.js";
import { cardOf, isHidden, isPicture, shapeOf } from "./edits.js";
import { blockFor } from "./lines.js";
import type { Editing } from "./state.js";
import { alignsOf, cellAt, covered, looksOf, sizeOf, type Cell } from "./table.js";
import type { DocMark, DocThing, DocWays } from "./ways.js";
import { pictureOf, plain, type Names, type Thing, type Words } from "./words.js";

/** What the blocks are drawn with. It's another object when something in it is other than it was. */
export interface With {
  ed: Editing;
  files: Files;
  /** The color of a chip, by what it says. */
  hue: (says: string) => string | undefined;
  /** The number that a footnote has. */
  note: (name: string) => number;
  /** Nobody can change it. */
  still: boolean;
  /** How the app shows some of it by itself. */
  show?: DocWays["show"];
  card?: DocWays["card"];
  captions?: boolean;
}
/** What the app marks in a block, by the cell for a table, and else by "". The same object for as long as it says the same. */
export type Marked = Readonly<Record<string, readonly DocMark[]>>;
const PAGE = /\.html?$/i;

/* ---------- a thing among the words ---------- */

// What the app was asked to show an element's as, and whether it did.
const asked = new WeakMap<Element, { show: DocWays["show"]; source: string; did: boolean }>();
/** Has an element show a thing. Again when it shows it already: only what's other changes. */
export function dressing({ ed, files, hue, note, still, show }: With): (el: HTMLElement, thing: Shown) => void {
  const set = (el: HTMLElement, key: string, make: () => Node | string) => {
    if (el.dataset.is === key) return;
    el.dataset.is = key;
    el.replaceChildren(make());
  };
  const byApp = (el: HTMLElement, { kind, source, says }: Shown): boolean => {
    const had = asked.get(el);
    if (had?.show === show && had?.source === source) return had.did;
    const own = show?.({ kind: kind as DocThing["kind"], source, says });
    asked.set(el, { show, source, did: !!own });
    if (!own) return false;
    el.className = "or-own";
    el.style.backgroundColor = el.style.color = "";
    el.dataset.is = "";
    el.replaceChildren(own);
    return true;
  };
  const box = (el: HTMLElement, says: string) =>
    set(el, says + still, () => {
      const box = Object.assign(document.createElement("input"), { type: "checkbox", checked: says !== " ", disabled: still });
      box.setAttribute("aria-label", says !== " " ? "Done" : "To do");
      return box;
    });
  return (el, thing) => {
    const { kind, source, says, src = "", width, align, title } = thing;
    if ((kind === "chip" || kind === "name") && byApp(el, thing)) return;
    if (kind === "name") {
      el.className = "or-chip";
      set(el, source, () => source);
    } else if (kind === "sign") {
      el.className = "or-cell-sign";
      el.style.setProperty("--depth", String(thing.depth));
      if (/^[ x]$/.test(says)) box(el, says);
      else set(el, says, () => says);
    } else if (kind === "chip") {
      el.className = "or-chip";
      Object.assign(el.style, { backgroundColor: "", color: "", ...filled(hue(says)) });
      set(el, says, () => {
        if (!/^\d{4}-\d\d-\d\d$/.test(says)) return says;
        const time = document.createElement("time");
        time.dateTime = time.textContent = says;
        return time;
      });
    } else if (kind === "math") {
      // The app draws it (Line, below), or it's as it's written.
      if (ed.host?.renderBlock) return;
      set(el, says, () => Object.assign(document.createElement("code"), { textContent: `$${says}$` }));
    } else if (kind === "note") {
      const n = String(note(says));
      set(el, n, () => {
        const sup = document.createElement("sup");
        const a = document.createElement("a");
        a.textContent = `[${n}]`;
        sup.append(a);
        return sup;
      });
    } else if (kind === "check") box(el, says);
    else {
      const from = asset(src, files, ed.host);
      set(el, `${from ? from.length : ""} ${src} ${says} ${width} ${align}`, () => {
        if (!from) return says || src;
        const name = VIDEO.test(src) ? "video" : SOUND.test(src) ? "audio" : "img";
        const shown = document.createElement(name) as HTMLImageElement & HTMLMediaElement;
        shown.src = from;
        if (name === "img") shown.alt = says;
        else shown.controls = true;
        if (title) shown.title = title;
        if (width) shown.style.width = `${width}px`;
        return shown;
      });
    }
  };
}

/* ---------- a line to type in ---------- */

type LineProps = {
  by: With;
  host?: Host;
  words: Words;
  over?: readonly DocMark[];
  as?: string;
  cell?: Cell;
  style?: CSSProperties;
  hint?: string;
  colSpan?: number;
  rowSpan?: number;
  spellCheck?: boolean;
  className?: string;
  /** What it calls its color. */
  "data-c"?: string;
};
function Line({ by, host, words, over, as = "p", cell, hint, ...rest }: LineProps) {
  const ref = useRef<HTMLElement>(null);
  const [formulas, setFormulas] = useState<readonly HTMLElement[]>([]);
  // Each time it's drawn: the browser may have changed it since.
  useLayoutEffect(() => {
    const el = ref.current!;
    by.ed.draw(el, words, over ?? NOTHING);
    if (!host?.renderBlock) return;
    const now = [...el.querySelectorAll<HTMLElement>('[data-t="math"]')];
    if (now.length !== formulas.length || now.some((one, i) => one !== formulas[i])) setFormulas(now);
  });
  return createElement(
    as,
    { ref, "data-w": cell ? cell.join(",") : "", "data-hint": by.still ? undefined : hint, ...rest },
    formulas.map((el, i) => {
      const tex = thingIn(el)?.says ?? "";
      return createPortal(asApp(host?.renderBlock?.("inlineMath", tex), "span") ?? <code>{`$${tex}$`}</code>, el, `${i} ${tex}`);
    }),
  );
}

/* ---------- blocks without words ---------- */

/** Something that's drawn from its source, which is changed under it. */
function Source({ by, block, body, label, live, children }: {
  by: With;
  block: Block;
  body: string;
  label: string;
  /** Whatever it says, it's one such block. */
  live?: boolean;
  children: ReactNode;
}) {
  const { ed } = by;
  const { id } = block;
  const open = ed.source === id;
  // What makes another block of it, or several, waits until somebody is done.
  const kept = useKept(body, (typed) => (ed.block(id) ? ed.do(edits.rewrite(ed.doc, id, typed)) : ed.link.say(LOST)));
  const field = useField<HTMLTextAreaElement>(kept.text, (typed) => {
    const now = live ? edits.say(ed.doc, { id }, plain(typed)) : edits.respelled(ed.doc, id, typed);
    if (!now) return kept.type(typed);
    kept.drop();
    ed.do(now, `source ${id}`);
  });
  const { ref } = field;
  useEffect(() => {
    if (open) ref.current?.focus({ preventScroll: true });
  }, [open, ref]);
  const done = () => {
    ed.source = null;
    kept.leave();
    if (ed.block(id)) ed.pick(id);
    ed.focus();
  };
  return (
    <>
      <div className="or-drawn" onDoubleClick={() => ed.show(id)}>
        {children}
      </div>
      {open && (
        <div className="or-source">
          <textarea
            {...field}
            aria-label={label}
            spellCheck={false}
            rows={Math.min(24, field.value.split("\n").length + 1)}
            onBlur={() => {
              if (ed.source !== id) return;
              kept.leave();
              ed.show(null);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key !== "Escape" && !(e.key === "Enter" && (e.metaKey || e.ctrlKey))) return;
              e.preventDefault();
              done();
            }}
          />
        </div>
      )}
    </>
  );
}
function Picture({ by, host, block, thing }: { by: With; host?: Host; block: Text; thing: Thing }) {
  const { ed, files, still, captions } = by;
  const { src = "", says, width, align } = thing;
  const { id } = block;
  const describe = (make: (was: string) => string) => {
    const now = ed.wordsAt({ id })?.things.get(0);
    if (now && now.says !== make(now.says)) ed.do(edits.withThing(ed.doc, { id, at: 0 }, pictureOf(now, { says: make(now.says) })), `says ${id}`);
  };
  // A space after its words is there only while they're typed.
  const trim = () => describe((says) => says.trim());
  const [wide, setWide] = useState<number | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const path = resolvePath(src);
  const from = asset(src, files, host);
  const live = path && PAGE.test(path) && Object.hasOwn(files, path);
  const style: CSSProperties = {
    width: wide ?? (Number(width) || undefined),
    marginLeft: align === "center" || align === "right" ? "auto" : undefined,
    marginRight: align === "center" ? "auto" : undefined,
  };
  // From its corner. One in the middle grows to both sides, so that the corner stays with the pointer.
  function size(e: React.PointerEvent<HTMLElement>) {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    const [x, was] = [e.clientX, box.current!.offsetWidth];
    const most = box.current!.parentElement!.clientWidth;
    const by = align === "center" ? 2 : align === "right" ? -1 : 1;
    let now = was;
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove = (m) => setWide((now = Math.round(Math.min(most, Math.max(40, was + (m.clientX - x) * by)))));
    handle.onpointerup = handle.onpointercancel = () => {
      handle.onpointermove = handle.onpointerup = handle.onpointercancel = null;
      setWide(null);
      if (now !== was) resize(ed, block, now >= most ? undefined : now);
    };
  }
  const pic = (
    <span ref={box} className="or-pic" data-side={align} style={style}>
      {live ? (
        <LiveBlock host={host} frame={{ kind: "live", path, files, html: files[path], title: says || path }} />
      ) : !from ? (
        <span className="or-gone">{says || src}</span>
      ) : VIDEO.test(src) ? (
        <video controls src={from} aria-label={says} />
      ) : SOUND.test(src) ? (
        <audio controls src={from} aria-label={says} />
      ) : (
        <img src={from} alt={says} title={thing.title} draggable={false} />
      )}
      {from && !still && !SOUND.test(src) && (
        <i className="or-size" data-side={align} title="Drag to change the size" onPointerDown={size} />
      )}
    </span>
  );
  if (!captions || (still && !says)) return pic;
  return (
    <>
      {pic}
      <span className="or-caption" data-side={align}>
        {still ? (
          says
        ) : (
          <Typed
            value={says}
            label="Description"
            hint="Add a description"
            set={(typed) => describe(() => typed)}
            leave={trim}
            keys={(e) => {
              if (e.key !== "Enter" && e.key !== "Escape") return false;
              e.stopPropagation();
              trim();
              if (e.key === "Enter") ed.do(edits.split(ed.doc, { id, at: 1 }));
              else ed.pick(id);
              ed.focus();
              return true;
            }}
          />
        )}
      </span>
    </>
  );
}
/** A picture as wide as this, or as it comes. */
export function resize(ed: Editing, block: Block, width: number | undefined): void {
  const thing = ed.wordsAt(block)?.things.get(0);
  if (thing) ed.do(edits.withThing(ed.doc, { id: block.id, at: 0 }, pictureOf(thing, { width: width ? String(width) : undefined })));
}

/* ---------- a block ---------- */

export interface BlockProps {
  by: With;
  /** For what the app draws, or has the address of: other blocks don't change when the app does. */
  host?: Host;
  block: Block;
  /** What it says, when it has a line of words. */
  words?: Words;
  names: Names;
  /** Its number in a list. */
  number?: number;
  /** Close to the one before it. */
  near?: boolean;
  /** A toggle's: whether what's in it is shown, and whether there's something. */
  open?: boolean;
  full?: boolean;
  /** Whether its source is shown (Source, above). */
  source: boolean;
  /** A table of contents': the headings. */
  heads?: readonly Text[];
  alone?: boolean;
  over?: Marked;
  /** What the app has under it. */
  under?: ReactNode;
}
export const BlockView = memo(function BlockView(props: BlockProps) {
  const { by, host, block, words, names, number, near, open, full, heads, alone, over, under } = props;
  const { ed, files, still } = by;
  const { id, depth, item } = block;
  const shape = shapeOf(block);
  const picture = block.kind === "text" && isPicture(block, names);
  const card = cardOf(block, names);
  const typed = edits.typesIn(block, names);
  const align = alignIn(block.attrs);
  const own: CSSProperties & Record<string, unknown> = { "--depth": depth };
  const note = block.kind === "text" && block.note !== undefined;
  const sign = !item ? undefined : item.folds ? "toggle" : item.done !== undefined ? "todo" : number !== undefined ? "number" : "bullet";
  if (sign === "number") own.listStyleType = `"${number}${item!.mark.trim().at(-1)} "`;
  // As a browser draws a list in a list.
  else if (sign === "bullet" && depth) own.listStyleType = depth > 1 ? "square" : "circle";
  let body: ReactNode;
  if (picture) body = <Picture by={by} host={host} block={block as Text} thing={words!.things.get(0)!} />;
  else if (card)
    body = (
      <div className="or-drawn">
        {asApp(by.card?.(card.href, card.says))}
      </div>
    );
  else if (block.kind === "text" && words) {
    const as = block.level ? `h${block.level}` : "p";
    const hint = block.level ? `Heading ${block.level}` : item?.folds ? "Toggle" : alone ? "Write, or type / to add something" : item || note ? "" : "Write, or type /";
    body = <Line by={by} host={host} as={as} words={words} over={over?.[""]} style={{ textAlign: align }} hint={hint || undefined} />;
  } else if (block.kind === "code" && typed) body = <CodeView by={by} host={host} block={block} over={over?.[""]} />;
  else if (block.kind === "code") body = <Drawn by={by} host={host} block={block} heads={heads} />;
  else if (block.kind === "table") body = <TableView by={by} host={host} table={block} names={names} over={over} />;
  else if (block.kind === "rule") body = <hr />;
  else
    body = (
      <Source by={by} block={block} body={sourceOf(block)} label="Markdown">
        <Markdown source={sourceOf(block)} files={files} host={host} />
      </Source>
    );
  // One without a line to type in is marked whole.
  const whole = typed ? [] : (over?.[""] ?? []);
  const mark = whole.at(-1);
  return (
    <div
      {...(mark && { ...Object.fromEntries(attributesOf(mark)), title: mark.title, "data-o": mark.key })}
      className={["or-b", sign && "or-item", ...whole.map(({ className }) => className)].filter(Boolean).join(" ")}
      data-b={id}
      data-is={sign ?? (note ? "note" : picture ? "picture" : card ? "card" : block.kind === "text" ? (shape ?? "text") : block.kind === "code" ? /^\w*/.exec(block.lang)![0] || "code" : block.kind)}
      data-done={item?.done || undefined}
      data-near={near || undefined}
      style={{ ...(mark?.style as CSSProperties), ...own }}
      contentEditable={typed ? undefined : false}
      suppressContentEditableWarning
    >
      {sign === "todo" && (
        <span className="or-sign" contentEditable={false}>
          <input
            type="checkbox"
            checked={item!.done}
            disabled={still}
            aria-label={item!.done ? "Done" : "To do"}
            onChange={(e) => ed.do(edits.check(ed.doc, id, e.target.checked))}
          />
        </span>
      )}
      {sign === "toggle" && (
        <span className="or-sign" contentEditable={false}>
          <button type="button" aria-expanded={open} aria-label={open ? "Fold" : "Unfold"} onClick={() => fold(ed, id)} />
        </span>
      )}
      {note && (
        <span className="or-sign" contentEditable={false}>
          {by.note((block as Text).note!)}.
        </span>
      )}
      {body}
      {under && (
        <div className="or-under" contentEditable={false} onMouseDown={stay}>
          {asApp(under)}
        </div>
      )}
      {open && !full && !still && (
        <button type="button" className="or-inside" contentEditable={false} onClick={() => ed.do(edits.split(ed.doc, { id, at: words?.text.length ?? 0 }))}>
          Nothing in it yet
        </button>
      )}
    </div>
  );
});
export function fold(ed: Editing, id: number): void {
  if (!ed.unfolded.delete(id)) ed.unfolded.add(id);
  ed.link.tell();
}

function CodeView({ by, host, block, over }: { by: With; host?: Host; block: Code; over?: readonly DocMark[] }) {
  const { ed } = by;
  const body = sourceOf(block);
  const lang = useKept(block.lang, (typed) => {
    const now = ed.block(block.id);
    if (now?.kind !== "code") return ed.link.say(LOST);
    ed.do(edits.withBlock(ed.doc, edits.coded(now, sourceOf(now), typed.trim())));
  });
  const field = useField<HTMLInputElement>(lang.text, (typed) => lang.type(typed.replace(/[`~\n]/g, "")));
  if (/^ask\b/.test(block.lang))
    return (
      <aside className="or-ask">
        <Line by={by} words={plain(body)} over={over} hint="What to ask" />
        {host?.draftMessage && (
          <button type="button" className="or-button" contentEditable={false} onClick={() => host.draftMessage?.(body)}>
            Draft message
          </button>
        )}
      </aside>
    );
  return (
    <pre>
      <span className="or-lang" contentEditable={false}>
        <input
          {...field}
          aria-label="Language"
          placeholder={by.still ? undefined : "Language"}
          readOnly={by.still}
          spellCheck={false}
          onBlur={lang.leave}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.preventDefault();
            lang.leave();
            ed.caret({ id: block.id, at: 0 });
            ed.focus();
          }}
        />
      </span>
      <Line by={by} as="code" words={plain(body)} over={over} spellCheck={false} />
    </pre>
  );
}
function Drawn({ by, host, block, heads = [] }: { by: With; host?: Host; block: Code; heads?: readonly Text[] }) {
  const { ed } = by;
  const body = sourceOf(block);
  const kind = /^\w+/.exec(block.lang)![0];
  if (kind === "toc")
    return (
      <nav aria-label="Contents">
        {heads.length ? (
          heads.map((head) => (
            <button key={head.id} type="button" className="or-text-link" style={{ marginInlineStart: (head.level - 1) * 14 }} onClick={() => ed.caret({ id: head.id, at: 0 })}>
              {ed.wordsAt(head)?.text || "Heading"}
            </button>
          ))
        ) : (
          <span className="or-gone">Headings show here</span>
        )}
      </nav>
    );
  const drawn = body.trim() ? asApp(host?.renderBlock?.(kind as "math" | "mermaid", body)) : undefined;
  return (
    <Source by={by} block={block} body={body} label={kind === "math" ? "The formula, in TeX" : "The diagram, in Mermaid"} live>
      {drawn ??
        (body.trim() ? (
          <pre data-language={kind}>
            <code>{body}</code>
          </pre>
        ) : (
          <span className="or-gone">{kind === "math" ? "A formula, in TeX" : "A diagram, in Mermaid"}</span>
        ))}
    </Source>
  );
}
type TableProps = { by: With; host?: Host; table: Table; names: Names; over?: Marked };
const TableView = memo(function TableView({ by, host, table, names, over }: TableProps) {
  const { rows, columns } = sizeOf(table);
  const { widths, fills, spans } = looksOf(table);
  const aligns = alignsOf(table);
  const hidden = covered(table);
  const row = (r: number) => (
    <tr key={r}>
      {Array.from({ length: columns }, (_, c) => {
        if (hidden.has(`${r},${c}`)) return null;
        const [w, h] = spans.get(`${r},${c}`) ?? [];
        const hue = fills.get(`${r},${c}`);
        return (
          <Line
            key={c}
            by={by}
            host={host}
            as={r ? "td" : "th"}
            cell={[r, c]}
            words={cellAt(table, r, c, names)!.words}
            over={over?.[`${r},${c}`]}
            data-c={hue}
            colSpan={w && w > 1 ? Math.min(w, columns - c) : undefined}
            rowSpan={h && h > 1 ? Math.min(h, rows - r) : undefined}
            style={{
              textAlign: aligns[c],
              width: !r && widths[c] ? widths[c] : undefined,
              ...filled(hue),
            }}
            data-filled={filled(hue) && ""}
          />
        );
      })}
    </tr>
  );
  return (
    // In something that scrolls, as the reader's do by themselves: of a table that does, Firefox selects no more than a cell.
    <div className="or-roll">
      <table>
        <thead>{row(0)}</thead>
        {rows > 1 && <tbody>{Array.from({ length: rows - 1 }, (_, i) => row(i + 1))}</tbody>}
      </table>
    </div>
  );
});

/* ---------- all of them ---------- */

type Twig = Block | { quote: Quote; kids: Twig[] };
const chainOf = (block: Block): Quote[] => {
  const out: Quote[] = [];
  for (let q = block.quote; q; q = q.quote) out.unshift(q);
  return out;
};
/** The blocks with those that are in one quote together. */
function tree(blocks: readonly Block[]): Twig[] {
  const top: Twig[] = [];
  const open: { quote: Quote; kids: Twig[] }[] = [];
  for (const block of blocks) {
    const chain = chainOf(block);
    let n = 0;
    while (n < open.length && n < chain.length && open[n].quote.id === chain[n].id) n++;
    open.length = n;
    for (const quote of chain.slice(n)) {
      const twig = { quote, kids: [] };
      (open.at(-1)?.kids ?? top).push(twig);
      open.push(twig);
    }
    (open.at(-1)?.kids ?? top).push(block);
  }
  return top;
}
/** The number of each item that has one, as a reader counts them. */
export function numbersOf(blocks: readonly Block[]): Map<number, number> {
  const out = new Map<number, number>();
  const lists = new Map<number, ({ sign: string; n: number } | undefined)[]>();
  const seen = new Set<number>();
  const add = (id: number, flow: number, depth: number, mark?: string) => {
    if (!lists.has(flow)) lists.set(flow, []);
    const own = lists.get(flow)!;
    own.length = Math.min(own.length, mark ? depth + 1 : depth);
    if (!mark) return;
    const sign = mark.trim().at(-1)!;
    const before = own[depth]?.sign === sign ? own[depth] : undefined;
    const n = before ? before.n + 1 : Number.parseInt(mark, 10);
    own[depth] = { sign, n };
    if (/^\d/.test(mark)) out.set(id, n);
  };
  for (const block of blocks) {
    if (isHidden(block)) continue;
    for (const { id, depth, item, quote } of chainOf(block)) {
      if (!seen.has(id)) add(id, quote?.id ?? 0, depth, item?.mark);
      seen.add(id);
    }
    add(block.id, block.quote?.id ?? 0, block.depth, block.item?.mark);
  }
  return out;
}
/** The number that each footnote has: by where it's first named. */
export function notesOf(doc: Doc, words: (block: Text) => Words | undefined): Map<string, number> {
  const out = new Map<string, number>();
  const add = (name: string) => void (out.has(name) || out.set(name, out.size + 1));
  for (const block of doc.blocks) {
    if (block.kind === "text") for (const { kind, says } of words(block)?.things.values() ?? []) kind === "note" && add(says);
    else if (block.kind === "table") for (const [, name] of sourceOf(block).matchAll(/\[\^([^\]\s]+)\]/g)) add(name);
  }
  for (const block of doc.blocks) if (block.kind === "text" && block.note !== undefined) add(block.note);
  return out;
}

// What the app draws, or may have the address of.
function byApp(block: Block, words?: Words): boolean {
  if (block.kind === "raw") return true;
  if (block.kind === "code") return /^(?:math|mermaid|ask)\b/.test(block.lang);
  if (block.kind === "table") return /\$|!\[/.test(sourceOf(block));
  for (const { kind } of words?.things.values() ?? []) if (kind === "math" || kind === "image") return true;
  return false;
}
type BlocksProps = { by: With; host?: Host; doc: Doc; names: Names; marks: ReadonlyMap<number, Marked>; under?: DocWays["under"] };
export function Blocks({ by, host, doc, names, marks, under: beneath }: BlocksProps) {
  const { ed } = by;
  const numbers = numbersOf(doc.blocks);
  const shut = ed.unseen(doc);
  const shown = doc.blocks.filter((block) => !isHidden(block) && !shut.has(block.id));
  const heads = doc.blocks.filter((block): block is Text => block.kind === "text" && block.level > 0);
  const before = new Map(shown.map((block, i) => [block.id, shown[i - 1]]));
  const under = new Map(doc.blocks.map((block, i) => [block.id, doc.blocks[i + 1]]));
  const alone = shown.length === 1;
  const draw = (twig: Twig): ReactNode => {
    if (!("kind" in twig)) {
      const { quote, kids } = twig;
      const [first] = kids;
      const calls = "kind" in first && first.kind === "text" && !first.item && isCallout(sourceOf(first));
      return (
        <blockquote
          key={quote.id}
          className={calls ? "or-callout" : undefined}
          style={{ "--depth": quote.depth, textAlign: alignIn(quote.attrs) } as CSSProperties}
        >
          {kids.map(draw)}
        </blockquote>
      );
    }
    const prev = before.get(twig.id);
    const flow = twig.quote?.id ?? 0;
    const { item } = twig;
    const beside = !!prev && (prev.quote?.id ?? 0) === flow && (!!prev.item || prev.depth > 0);
    const next = under.get(twig.id);
    const words = twig.kind === "text" ? wordsIn(twig, names) : undefined;
    return (
      <BlockView
        key={twig.id}
        by={by}
        host={byApp(twig, words) ? host : undefined}
        block={twig}
        words={words}
        names={names}
        number={numbers.get(twig.id)}
        near={!!item && !item.list?.loose && beside}
        open={item?.folds ? ed.unfolded.has(twig.id) : undefined}
        full={item?.folds ? !!next && (depthIn(next, flow) ?? -1) > twig.depth : undefined}
        source={ed.source === twig.id}
        heads={twig.kind === "code" && /^toc\b/.test(twig.lang) ? heads : undefined}
        alone={alone}
        over={marks.get(twig.id)}
        under={beneath?.(blockFor(twig))}
      />
    );
  };
  return <>{tree(shown).map(draw)}</>;
}

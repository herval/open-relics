// A doc's blocks as its reader has them, to type in, with what's over them: the menus, what a block can be done with, and
// how words look. A dashboard's notes have the same.

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Files, Host } from "../../registry.js";
import { beside, Field, Menu, Popup } from "../view/ui.js";
import { same, wordsIn } from "./blocks.js";
import { edgeOf, isCaret, placeAt, placeFrom, whoseWords } from "./caret.js";
import { choicesOf } from "./choices.js";
import { ownIn, thingIn } from "./draw.js";
import * as edits from "./edits.js";
import { isDrawnFrom, newText } from "./edits.js";
import { linesOf, namesIn, sourceIn } from "./lines.js";
import { blockMenu, Bubble, Colors, Gutter, LinkPanel, LinkTip, Offers, ThingPanel, useSelected } from "./menus.js";
import type { Editing } from "./state.js";
import { TableTools } from "./tables.js";
import { Blocks, dressing, notesOf, type Marked, type With } from "./view.js";
import type { DocWays, DocMark } from "./ways.js";
import { pictureOf } from "./words.js";

// Which block the caret is in, and what's selected that has no words to show that by.
function Marks({ ed }: { ed: Editing }) {
  const sel = useSelected(ed);
  useLayoutEffect(() => {
    const { root } = ed;
    if (!root) return;
    const some = new Set(sel && !isCaret(sel) ? ed.selected().filter((block) => !ed.typesIn(block)).map(({ id }) => String(id)) : []);
    for (const el of root.querySelectorAll<HTMLElement>("[data-on],[data-here]")) {
      if (!some.has(el.dataset.b!)) el.removeAttribute("data-on");
      if (el.dataset.b !== String(sel?.focus.id)) el.removeAttribute("data-here");
    }
    for (const id of some) root.querySelector(`[data-b="${id}"]`)?.setAttribute("data-on", "");
    if (sel) root.querySelector(`[data-b="${sel.focus.id}"]`)?.setAttribute("data-here", "");
  });
  return null;
}
// What the app marks. A block is drawn again only when something of that is other than it was.
function useMarks({ doc, names, named }: Editing, over: DocWays["marks"]): ReadonlyMap<number, Marked> {
  const last = useRef<ReadonlyMap<number, Marked>>(new Map());
  return useMemo(() => {
    const now = new Map<number, Record<string, DocMark[]>>();
    for (const one of over?.(linesOf(doc, names, named), sourceIn(doc, names)) ?? []) {
      if (one.from >= one.to) continue;
      if (!now.has(one.id)) now.set(one.id, {});
      (now.get(one.id)![one.cell?.join(",") ?? ""] ??= []).push(one);
    }
    const all = new Map([...now].map(([id, own]) => [id, same(last.current.get(id), own) ? last.current.get(id)! : own]));
    return (last.current = all);
  }, [doc, names, named, over]);
}
/** Where a thing among the words is: before it. */
function placeOf(ed: Editing, el: HTMLElement): edits.Place | undefined {
  const line = el.closest<HTMLElement>("[data-w]");
  if (!ed.root || !line || !whoseWords(line) || !el.parentNode) return undefined;
  const place = placeFrom(ed.root, el.parentNode, [...el.parentNode.childNodes].indexOf(el));
  return place && ed.exact({ anchor: place, focus: place }).anchor;
}

export function Paper({ ed, files, host, label, ways }: {
  ed: Editing;
  /** What its words name: pictures, and other files. */
  files: Files;
  host?: Host;
  label: string;
  /** What the app adds. */
  ways?: DocWays;
}) {
  const [asks, setAsks] = useState<number | null>(null);
  const article = useRef<HTMLElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const { doc, names, open, still } = ed;
  const { names: own, show, card, captions } = ways ?? {};
  ed.ways = ways;
  ed.named = useMemo(() => own && ((words) => namesIn(words, own)), [own]);
  const marks = useMarks(ed, ways?.marks);
  const lists = JSON.stringify(choicesOf(doc));
  const notes = JSON.stringify([...notesOf(doc, (block) => wordsIn(block, names))]);
  const by = useMemo((): With => {
    const hues = new Map<string, string | undefined>();
    for (const { name, options } of JSON.parse(lists) as ReturnType<typeof choicesOf>)
      for (const { label, hue } of options) hues.set(`${name}: ${label}`, hue);
    const numbers = new Map(JSON.parse(notes) as [string, number][]);
    return { ed, files, hue: (says) => hues.get(says), note: (name) => numbers.get(name) ?? 1, still, show, card, captions };
    // The names too: each line is drawn again by those that there are now.
  }, [ed, files, lists, notes, still, show, card, captions, own]);
  // The lines draw themselves by these, before this is told that they're there.
  ed.host = host;
  ed.dress = useMemo(() => dressing(by), [by]);
  ed.now = flushSync;

  useLayoutEffect(() => ed.listen(article.current!), [ed, ed.epoch]);
  useLayoutEffect(() => ed.drawn());

  // What isn't words takes a press by itself. Pressed again, it shows what it's drawn from.
  const again = useRef(false);
  function pick(e: React.PointerEvent | React.MouseEvent): boolean {
    const el = e.target as HTMLElement;
    again.current = false;
    if (still || e.button || el.closest("input,textarea,button,select,.or-size,.or-source,.or-under,.or-own a[href]")) return false;
    const own = el.closest<HTMLElement>('[data-b][contenteditable="false"]');
    if (!own) return false;
    const id = Number(own.dataset.b);
    again.current = ed.picked()?.id === id && ed.source !== id;
    e.preventDefault();
    ed.focus();
    ed.over(null);
    ed.pick(id);
    return true;
  }
  // A finger may be there to scroll, so what it's on is picked by the click. That doesn't say what it was made with: on an
  // iPhone a tap's says "mouse" (WebKit 282988). And one that a script makes has no press before it.
  const finger = useRef(true);
  const press = (e: React.PointerEvent) => {
    finger.current = e.pointerType !== "mouse";
    if (!finger.current) pick(e);
  };
  // Whoever ticks a box goes on where they were.
  const down = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).matches('input[type="checkbox"]')) e.preventDefault();
  };
  function click(e: React.MouseEvent) {
    const el = e.target as HTMLElement;
    const tapped = finger.current && pick(e);
    finger.current = true;
    const now = again.current ? ed.picked() : undefined;
    if (now && isDrawnFrom(now) && el.closest<HTMLElement>("[data-b]")?.dataset.b === String(now.id)) return ed.show(now.id);
    if (tapped) return;
    if (el.closest(".or-under")) return;
    const to = el.closest<HTMLElement>("a[data-h]")?.dataset.h;
    const goes = to && (still || e.metaKey || e.ctrlKey) ? ed.leads(to) : undefined;
    if (goes) return goes();
    const one = el.closest<HTMLElement>("[data-n]");
    const shown = one && ownIn(one);
    if (shown?.kind === "sign") {
      const at = !still && /^[ x]$/.test(shown.says) && placeOf(ed, one!);
      if (at) e.preventDefault();
      return at ? ed.do(edits.ticked(ed.doc, at)) : undefined;
    }
    if (shown) return ways?.open?.({ kind: "name", source: shown.source, says: shown.says }, one!);
    const own = el.closest<HTMLElement>("[data-t]");
    const alone = still && el.localName === "img" ? el.closest<HTMLElement>('[data-is="picture"]') : null;
    const thing = own ? thingIn(own) : alone ? ed.wordsAt({ id: Number(alone.dataset.b) })?.things.get(0) : undefined;
    if (still && thing?.kind === "image") {
      const { kind, source, says, src } = thing;
      return ways?.open?.({ kind, source, says, src }, el);
    }
    const place = own && placeOf(ed, own);
    if (!thing || !place || (still && thing.kind !== "note")) return;
    if (thing.kind === "check") {
      e.preventDefault();
      const done = thing.says === " ";
      return ed.do(edits.withThing(ed.doc, place, { ...thing, says: done ? "x" : " ", source: done ? "[x]" : "[ ]" }));
    }
    if (thing.kind === "note") {
      const note = ed.doc.blocks.find((block) => block.kind === "text" && block.note === thing.says);
      return note && ed.caret({ id: note.id, at: 0 });
    }
    ed.over({ is: "thing", place, by: own });
  }
  // Beside a line's words, between two blocks and under the last is nothing to have the caret in.
  function around(e: React.MouseEvent) {
    const [el, root] = [e.target as HTMLElement, article.current!];
    const { clientX: x, clientY: y } = e;
    if (still || e.button || el.closest('[data-w],[data-b][contenteditable="false"],.or-under,input,button,textarea') || !page.current?.contains(el)) return;
    const all = [...root.querySelectorAll<HTMLElement>("[data-b]")];
    const rects = all.map((one) => one.getBoundingClientRect());
    const next = rects.findIndex((r) => r.bottom >= y);
    const mine = () => {
      e.preventDefault();
      ed.focus();
    };
    // Under the last block there's always a line to go on in.
    if (next < 0) {
      if (el !== page.current && el !== root) return;
      const last = ed.block(Number(all.at(-1)!.dataset.b));
      mine();
      if (last?.kind === "text" && !last.item && !last.level && last.note === undefined && !ed.wordsAt(last)?.text) return ed.caret({ id: last.id, at: 0 });
      const line = newText();
      return ed.do({ doc: edits.settled(ed.doc, [...ed.doc.blocks, line]), from: { id: line.id, at: 0 } });
    }
    if (!root.contains(el)) return;
    // The browser may have it far from there, where none of those beside it has words.
    const near = rects[next].top <= y || !next ? [next] : [next - 1, next];
    const own = placeAt(root, x, y);
    if (own && near.some((i) => Number(all[i].dataset.b) === own.id)) return;
    const lines = near.filter((i) => all[i].matches("[data-w]") || all[i].querySelector("[data-w]"));
    mine();
    if (!lines.length) {
      const [id] = near.map((i) => Number(all[i].dataset.b));
      return near.length > 1 ? ed.do(edits.split(ed.doc, { id, at: 1 })) : ed.pick(id);
    }
    const far = (i: number) => Math.max(rects[i].top - y, y - rects[i].bottom, 0);
    const [i] = lines.sort((a, b) => far(a) - far(b));
    const { left, right, top, bottom } = rects[i];
    const within = (at: number, from: number, to: number) => Math.max(from + 2, Math.min(to - 2, at));
    const place = placeAt(root, within(x, left, right), within(y, top, bottom));
    ed.caret(place && place.id === Number(all[i].dataset.b) ? place : edgeOf(all[i], y > bottom));
  }
  const asked = asks === null ? undefined : ed.wordsAt({ id: asks })?.things.get(0);
  return (
    <div ref={page} className="or-paper" onMouseDown={around}>
      <article
        key={`${ed.path} ${ed.epoch}`}
        ref={article}
        contentEditable={still ? undefined : true}
        suppressContentEditableWarning
        tabIndex={still ? 0 : undefined}
        role="textbox"
        aria-multiline="true"
        aria-readonly={still || undefined}
        aria-label={label}
        onPointerDown={press}
        onMouseDown={down}
        onClick={click}
      >
        <Blocks by={by} host={host} doc={doc} names={names} marks={marks} under={ways?.under} />
      </article>
      <Marks ed={ed} />
      {!still && (
        <>
          <Gutter ed={ed} page={page} />
          <TableTools ed={ed} page={page} />
          <Offers ed={ed} />
          <LinkTip ed={ed} />
        </>
      )}
      <Bubble ed={ed} />
      {open?.is === "link" && <LinkPanel ed={ed} />}
      {open?.is === "color" && <Colors ed={ed} />}
      {open?.is === "thing" && <ThingPanel key={`${open.place.id} ${open.place.at}`} ed={ed} place={open.place} by={open.by} />}
      {open?.is === "block" && (
        <Menu
          at={beside(open.by ?? article.current!)}
          by={open.by}
          label="Block"
          items={blockMenu(ed, open.id, () => setAsks(open.id))}
          close={(back) => {
            ed.over(null);
            if (back) ed.focus();
          }}
        />
      )}
      {asks !== null && asked && (
        <Popup at={() => article.current?.querySelector(`[data-b="${asks}"]`)?.getBoundingClientRect()} label="Description" close={() => setAsks(null)}>
          <Field
            label="Description"
            value={asked.says}
            done={(says) => {
              setAsks(null);
              ed.do(edits.withThing(ed.doc, { id: asks, at: 0 }, pictureOf(asked, { says: says.trim() })));
              ed.focus();
            }}
          />
        </Popup>
      )}
    </div>
  );
}

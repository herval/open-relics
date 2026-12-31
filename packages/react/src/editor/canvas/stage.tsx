// A canvas as it's edited: its screens and notes where its reader has them, what's picked of them, and what's over that.

import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Inside, looksOf, ScreenView, type Screen } from "../../canvas.js";
import { text } from "../../data.js";
import type { Files, Host } from "../../registry.js";
import { place, type Box } from "../../viewport.js";
import { around, type Guide } from "../boxes.js";
import { composes } from "../keys.js";
import { stay, Tool } from "../view/ui.js";
import { caretAt, Words } from "../view/words.js";
import type { Board } from "./board.js";
import { rowIn } from "./codec.js";
import { byLetters, whole, type Thing } from "./edits.js";
import { Hands } from "./hands.js";
import { Overs, Selected } from "./tools.js";

const nowhere = () => {};
/** A screen is drawn again only when some file is another one. */
const Drawn = memo(({ id, name, files, host }: Pick<Screen, "id" | "name"> & { files: Files; host?: Host }) => (
  <div inert className="or-preview">
    <ScreenView screen={{ id, name }} files={files} host={host} navigate={nowhere} preview />
  </div>
));

/* ---------- what's on it ---------- */

interface ThingProps {
  board: Board;
  thing: Thing;
  files: Files;
  host?: Host;
}
const KINDS: Readonly<Record<string, string>> = { sticky: "Sticky note", title1: "Title", rect: "Box", oval: "Oval", section: "Section", image: "Picture" };
const wordsOf = ({ note }: Thing): string => text(note?.kind === "image" ? note.data.alt : note?.data.text);
/** What it's said to be, and that it's picked. */
const about = (thing: Thing, on: boolean): string => {
  const { screen, note } = thing;
  const says = wordsOf(thing).replace(/\s+/g, " ").slice(0, 80);
  return `${screen ? `${screen.name}, screen` : `${KINDS[note!.kind] ?? "Note"}${says && `: ${says}`}`}${on ? ", selected" : ""}`;
};
/** How it's found, and reached by the keyboard. */
const found = ({ board, thing }: ThingProps) => ({
  "data-path": thing.path,
  tabIndex: 0,
  role: "group",
  "aria-label": about(thing, board.picked.has(thing.path)),
  onFocus(e: React.FocusEvent<HTMLElement>) {
    if (e.target !== e.currentTarget || board.picked.has(thing.path) || !e.currentTarget.matches(":focus-visible")) return;
    board.pick(thing.path);
    board.reveal([thing.path]);
  },
});
const leaves = (board: Board, lines: boolean) => (e: KeyboardEvent) => {
  if (e.key !== "Escape" && !(e.key === "Enter" && (!lines || e.metaKey || e.ctrlKey))) return false;
  e.stopPropagation();
  board.leave();
  return true;
};
/** Has the keyboard once it's there: at a letter, after the last, or with all of it selected. */
function useCaret(board: Board, path: string) {
  const el = useRef<HTMLDivElement>(null);
  const join = board.typing?.path === path ? board.typing.join : undefined;
  useLayoutEffect(() => {
    const field = join === undefined ? null : el.current!.querySelector("textarea");
    if (!field) return;
    const { as, at } = board.typing!;
    caretAt(field, as === "name" ? "all" : "end");
    if (at !== undefined) field.setSelectionRange(at, at);
  }, [board, join]);
  return el;
}
function ScreenThing(props: ThingProps) {
  const { board, thing, files, host } = props;
  const { path } = thing;
  const { id, name, radius, frameless } = thing.screen!;
  const el = useCaret(board, path);
  const { typing } = board;
  return (
    <div ref={el} className="or-screen" style={{ ...place(thing), borderRadius: radius }} data-frameless={frameless} {...found(props)}>
      <Drawn id={id} name={name} files={files} host={host} />
      <div className="or-name">
        {typing?.path === path ? (
          <Words
            label="What the screen is called"
            hint={name}
            value={text(rowIn(board.rows, path).title)}
            set={(typed) => board.typed(typed)}
            keys={leaves(board, false)}
            leave={() => board.leave()}
          />
        ) : (
          name
        )}
      </div>
    </div>
  );
}
const HOLLOW = new Set(["rect", "oval", "section"]);
function NoteThing(props: ThingProps) {
  const { board, thing, files, host } = props;
  const { path } = thing;
  const note = thing.note!;
  const { kind } = note;
  const el = useCaret(board, path);
  const typing = board.typing?.path === path;
  const title = kind === "title1";
  const looks = looksOf(note);
  const filled = looks.background !== "transparent";
  const hollow = HOLLOW.has(kind) && !filled;
  useLayoutEffect(() => {
    const { current: box } = el;
    if (byLetters(thing)) return board.drawn(path, box!.offsetWidth, box!.offsetHeight);
    const words = typing && box!.querySelector<HTMLElement>(".or-words");
    if (!words) return;
    const { paddingTop, paddingBottom, borderTopWidth, borderBottomWidth } = getComputedStyle(box!);
    board.tall(Math.ceil([paddingTop, paddingBottom, borderTopWidth, borderBottomWidth].reduce((sum, by) => sum + Number.parseFloat(by), words.offsetHeight)));
  });
  return (
    <div
      ref={el}
      className="or-annotation"
      data-note={kind}
      data-hollow={hollow || undefined}
      data-plain={(!filled && kind !== "image") || undefined}
      style={{ ...place(note), ...(title && { width: "max-content", height: "auto" }), ...looks, ...(note.data.color ? { "--ink": looks.color } : {}) } as CSSProperties}
      {...found(props)}
    >
      {hollow && (
        // Pressed at its edge: what's inside is another's.
        <svg className="or-rim" aria-hidden="true">
          {kind === "oval" ? <ellipse cx="50%" cy="50%" rx="50%" ry="50%" /> : <rect width="100%" height="100%" />}
        </svg>
      )}
      {typing ? (
        <Words
          label={title ? "Title" : "Words"}
          hint={title ? "Title" : "Type something"}
          lines={!title}
          value={text(note.data.text)}
          set={(typed) => board.typed(typed)}
          keys={leaves(board, !title)}
          leave={() => board.leave()}
        />
      ) : kind === "image" ? (
        <Inside note={note} files={files} host={host} />
      ) : (
        <span>{text(note.data.text)}</span>
      )}
    </div>
  );
}

/* ---------- over it, as large however close it is ---------- */

const CURSOR: Readonly<Record<string, string>> = { n: "ns", s: "ns", e: "ew", w: "ew", ne: "nesw", sw: "nesw", nw: "nwse", se: "nwse" };
const CORNERS = ["nw", "ne", "se", "sw"];
/** Those that there's room for. One that stays in shape has no sides to pull. */
const handlesOf = ({ note }: Thing, { w, h }: Box): string[] =>
  Math.min(w, h) < 18 ? ["se"] : note?.kind === "title1" || note?.kind === "image" || Math.min(w, h) < 56 ? CORNERS : Object.keys(CURSOR);
const Rect = ({ x, y, w, h, by = 0, is }: Box & { by?: number; is: string }) => (
  <rect className={is} x={x - by} y={y - by} width={w + 2 * by} height={h + 2 * by} />
);
function Marks({ board, quiet, pulls }: { board: Board; quiet: boolean; pulls: boolean }) {
  const { view, trial, sweep, picks } = board;
  if (!view) return null;
  const one = picks.length === 1 ? picks[0] : undefined;
  const all = around(picks);
  const line = ({ x, y, from, to }: Guide) => {
    const [a, b] = [view.on({ x: x ?? from, y: y ?? from, w: 0, h: 0 }), view.on({ x: x ?? to, y: y ?? to, w: 0, h: 0 })];
    return `M${a.x} ${a.y}L${b.x} ${b.y}`;
  };
  const out = (thing: Thing) => (thing.note?.kind === "title1" ? 4 : 0);
  const handles = () => {
    const box = view.on(one!);
    const by = out(one!);
    return handlesOf(one!, box).map((name) => {
      const x = name.includes("w") ? box.x - by : name.includes("e") ? box.x + box.w + by : box.x + box.w / 2;
      const y = name.includes("n") ? box.y - by : name.includes("s") ? box.y + box.h + by : box.y + box.h / 2;
      return (
        // Of a small one, some is left to press.
        <g key={name} data-h={name} style={{ cursor: `${CURSOR[name]}-resize`, "--third": `${Math.min(box.w, box.h) / 3}px` } as CSSProperties}>
          <circle className="or-reach" cx={x} cy={y} />
          <circle className="or-pull" cx={x} cy={y} r="4.5" />
        </g>
      );
    });
  };
  const at = one && view.on(one);
  return (
    <svg className="or-marks" aria-hidden="true">
      {trial?.guides.map((guide, i) => <path key={i} className="or-guide" d={line(guide)} />)}
      {picks.map((thing) => <Rect key={thing.path} is="or-on" {...view.on(thing)} by={out(thing)} />)}
      {all && picks.length > 1 && <Rect is="or-all" {...view.on(all)} by={6} />}
      {sweep && <Rect is="or-sweep" {...view.on(sweep)} />}
      {one && !quiet && handles()}
      {at && pulls && one.note?.kind !== "title1" && (
        <text x={at.x + at.w / 2} y={at.y + at.h + 20} textAnchor="middle">
          {Math.round(one.w)} × {Math.round(one.h)}
        </text>
      )}
    </svg>
  );
}
/** What can be done to what's picked, over it, or under it where there's no room. */
function Float({ board, files }: { board: Board; files: (path: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const box = around(board.picks.map(whole));
    if (!box || !board.view) return;
    const { x, y, w, h } = board.view.on(box);
    const [wide, tall, W, H] = [el.offsetWidth, el.offsetHeight, el.parentElement!.clientWidth, el.parentElement!.clientHeight];
    const gap = 14;
    const top = y - tall - gap >= 8 ? y - tall - gap : y + h + gap + tall <= H - 8 ? y + h + gap : y + 8;
    el.style.left = `${Math.max(8, Math.min(W - wide - 8, x + (w - wide) / 2))}px`;
    el.style.top = `${Math.max(8, Math.min(H - tall - 8, top))}px`;
  });
  return (
    <div ref={ref} className="or-float" role="toolbar" aria-label="Selected" onMouseDown={stay}>
      <Selected board={board} files={files} />
    </div>
  );
}

/* ---------- all of it ---------- */

const given = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
export function Stage({ board, files, host, toFile }: {
  board: Board;
  /** What its screens are drawn of. */
  files: Files;
  host?: Host;
  toFile: (path: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const space = useRef<HTMLDivElement>(null);
  const [hands] = useState(() => new Hands(board));
  const [over, setOver] = useState(false);
  const [, seen] = useState(0);
  useLayoutEffect(() => {
    const off = new AbortController();
    board.show(space.current!, (e) => hands.press(e), off.signal);
    // Now that it says how large it is.
    seen((n) => n + 1);
    return () => off.abort();
  }, [board, hands]);
  const { view, things, typing } = board;
  const had = !!root.current?.contains(document.activeElement);
  // Nothing on it can have the keyboard before it's seen.
  useLayoutEffect(() => void (view && board.settle(had)));
  const quiet = hands.dragging || !!typing;
  const hand = (on: boolean) => {
    if (!view || view.hand === on) return;
    view.hand = on;
    space.current!.toggleAttribute("data-hand", on);
  };
  const dots = view && { "--z": view.z, transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` };
  function key(e: KeyboardEvent) {
    const on = e.target as Element;
    if (e.defaultPrevented || composes(e.nativeEvent) || on.closest("input,textarea,.or-ui-pop")) return;
    if (/^(Enter| )$/.test(e.key) && on.closest("button")) return;
    if (e.key === " ") hand(true);
    else if (!hands.key(e.nativeEvent)) return;
    e.preventDefault();
    e.stopPropagation();
  }
  const clip = (does: (e: ClipboardEvent) => boolean) => (e: React.ClipboardEvent) => {
    if ((e.target as Element).closest("input,textarea,.or-ui-pop") || !does(e.nativeEvent)) return;
    e.preventDefault();
  };
  const common = { board, files, host };
  return (
    <div
      ref={root}
      className="or-stage"
      data-over={over || undefined}
      onKeyDown={key}
      onKeyUp={(e) => e.key === " " && hand(false)}
      onBlur={(e) => e.currentTarget.contains(e.relatedTarget) || hand(false)}
      onCopy={clip((e) => hands.copy(e, false))}
      onCut={clip((e) => hands.copy(e, true))}
      onPaste={clip((e) => hands.paste(e))}
      onContextMenu={(e) => {
        const on = e.target as Element;
        if (on.closest("input,textarea") || !space.current!.contains(on)) return;
        e.preventDefault();
        // A finger that's held on it asks for this, and lets go of nothing else afterwards.
        view?.stop();
        const path = on.closest<HTMLElement>("[data-path]")?.dataset.path;
        if (path !== undefined && !board.picked.has(path)) board.pick(path);
        board.ask({ is: path === undefined ? "add" : "more", by: [e.clientX, e.clientY] });
      }}
      onDragOver={(e) => {
        if (!given(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setOver(true);
      }}
      onDragLeave={(e) => e.currentTarget.contains(e.relatedTarget as Node | null) || setOver(false)}
      onDrop={(e) => {
        setOver(false);
        if (!given(e)) return;
        e.preventDefault();
        void hands.give(e.dataTransfer.files, view?.at(e));
      }}
    >
      <div
        ref={space}
        className="or-space"
        tabIndex={0}
        role="region"
        aria-label="Canvas"
        // What has the keyboard is brought into view by where it's seen from.
        onScroll={(e) => e.currentTarget.scrollTo(0, 0)}
        // A browser would drag a picture by itself.
        onDragStart={(e) => e.preventDefault()}
      >
        <div className="or-plane" style={dots ?? { visibility: "hidden" }}>
          {things.map((thing) => (thing.note ? <NoteThing key={thing.path} {...common} thing={thing} /> : <ScreenThing key={thing.path} {...common} thing={thing} />))}
        </div>
        <Marks board={board} quiet={quiet} pulls={hands.pulls} />
      </div>
      {!things.length && <p className="or-none">Nothing's here yet. Add a screen or a note.</p>}
      {board.picks.length > 0 && !quiet && <Float board={board} files={toFile} />}
      <div className="or-float or-adds" onMouseDown={stay}>
        <Tool icon="plus" label="Add to the canvas" says="Add" opens on={board.over?.is === "add"} run={(by) => board.ask({ is: "add", by })} />
      </div>
      <div className="or-tools or-zoom" onMouseDown={stay}>
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => view?.zoom(1 / 1.3)}>
          −
        </button>
        <button type="button" aria-label="Fit" title="Fit" onClick={() => board.fit()}>
          {Math.round((view?.z ?? 1) * 100)}%
        </button>
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => view?.zoom(1.3)}>
          +
        </button>
      </div>
      <Overs board={board} files={toFile} give={(files, at) => void hands.give(files, at)} />
    </div>
  );
}

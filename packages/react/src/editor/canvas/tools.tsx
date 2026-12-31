// What can be done to a canvas's screens and notes: the tools over what's picked, and the menus and panels of those.

import { useRef, useState } from "react";
import type { Point } from "../../board-route.js";
import { SIZES } from "../../canvas.js";
import { color, hues, inks } from "../../colors.js";
import { text } from "../../data.js";
import type { Row } from "../rows.js";
import { numberIn } from "../view/number.js";
import { beside, Field, Icon, keys, Menu, Popup, Tool, type At, type Choice } from "../view/ui.js";
import type { Board, Over } from "./board.js";
import * as edits from "./edits.js";
import type { NoteKind, Thing } from "./edits.js";

const icon = (name: string) => <Icon name={name} />;
const sized = ({ w, h }: { w: number; h: number }) => `${Math.round(w)} × ${Math.round(h)}`;
const LETTERS: Readonly<Record<string, string>> = { s: "Small", m: "Medium", l: "Large", xl: "Extra large", xxl: "Huge" };
const PICTURES = "image/png,image/jpeg,image/gif,image/webp,image/avif,image/svg+xml";

/* ---------- over what's picked ---------- */

export function Selected({ board, files }: { board: Board; files: (path: string) => void }) {
  const { picks, over } = board;
  const [{ screen, note }] = picks;
  const opens = (is: Over["is"]) => ({ opens: true, on: over?.is === is && over.by instanceof HTMLElement, run: (by: HTMLElement) => board.ask({ is, by }) });
  const all = (...kinds: string[]) => picks.every(({ note }) => note && kinds.includes(note.kind));
  const words = all("sticky", "title1", "rect", "oval", "section");
  const looks = (name: "bold" | "italic") => picks.every(({ note }) => !!note!.data[name]);
  const look = (name: "bold" | "italic") => (
    <Tool icon={name} label={name === "bold" ? "Bold" : "Italic"} on={looks(name)} run={() => board.set({ [name]: looks(name) ? undefined : true })} />
  );
  return (
    <>
      {picks.length === 1 && screen && (
        <>
          <Tool icon="pen" label={`Edit ${screen.name}`} says="Edit" run={() => board.go(screen.id)} />
          <button
            type="button"
            className="or-ui-tool or-ui-turn"
            title="Size"
            aria-label={`Size: ${sized(screen)}`}
            aria-haspopup="menu"
            aria-expanded={over?.is === "size"}
            onClick={(e) => board.ask({ is: "size", by: e.currentTarget })}
          >
            {sized(screen)} <Icon name="down" size={14} />
          </button>
        </>
      )}
      {picks.length === 1 && note?.kind === "image" && (
        <>
          {board.link.attaches && <Picture board={board} thing={picks[0]} />}
          <Tool icon="text" label="Description" {...opens("alt")} />
        </>
      )}
      {words && (
        <>
          <button type="button" className="or-ui-tool" title="Colors" aria-label="Colors" aria-haspopup="dialog" aria-expanded={over?.is === "look"} onClick={(e) => board.ask({ is: "look", by: e.currentTarget })}>
            <i className="or-ui-dot" style={{ background: dotOf(picks[0]) }} />
          </button>
          <Tool icon="look" label="Size of the letters" {...opens("letters")} />
          {!all("title1") && look("bold")}
          {look("italic")}
        </>
      )}
      {picks.length > 1 && <Tool icon="row" label="Put in a row" run={() => board.do(edits.inRow(board.rows, picks.map(({ path }) => path)))} />}
      <Tool icon="more" label="More" {...opens("more")} />
      {over?.is === "more" && over.by instanceof HTMLElement && <More board={board} over={over} files={files} />}
    </>
  );
}
const dotOf = ({ note }: Thing): string => {
  const { fill, color: ink } = note!.data;
  return note!.kind === "sticky" || fill ? color(fill, note!.kind === "sticky" ? "#fff1ab" : "transparent") : color(ink, "#233037", true);
};
/** Another one in its place, as wide. */
function Picture({ board, thing }: { board: Board; thing: Thing }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <Tool icon="picture" label="Another picture" run={() => file.current!.click()} />
      <input
        ref={file}
        type="file"
        hidden
        accept={PICTURES}
        onChange={(e) => {
          const [one] = e.target.files ?? [];
          e.target.value = "";
          if (one)
            board.link.attach(one).then(
              (src) => void board.do(edits.change(board.rows, [thing.path], { src })),
              (e: Error) => board.link.say(e.message),
            );
        }}
      />
    </>
  );
}

/* ---------- menus ---------- */

/** Beside its button, or at a place on the screen. */
const atOf = (by: HTMLElement | Point): At =>
  by instanceof HTMLElement ? beside(by) : () => ({ left: by[0], right: by[0], top: by[1], bottom: by[1] });
const shown = (board: Board, over: Over) => ({
  at: atOf(over.by),
  by: over.by instanceof HTMLElement ? over.by : undefined,
  close(back: boolean) {
    if (board.over === over) board.ask(null);
    if (!back) return;
    if (over.by instanceof HTMLElement && over.by.isConnected) over.by.focus({ preventScroll: true });
    else board.focus();
  },
});
function More({ board, over, files }: { board: Board; over: Over; files: (path: string) => void }) {
  return <Menu {...shown(board, over)} label="More" items={moreOf(board, files)} />;
}
function moreOf(board: Board, files: (path: string) => void): (Choice | null)[] {
  const { picks, model, rows, page } = board;
  if (!picks.length) return [];
  const [{ path, screen }] = picks;
  const one = picks.length === 1 ? screen : undefined;
  const starts = edits.launchOf(rows).file === one?.id;
  const order = (by: 1 | -1, label: string, name: string): Choice[] => {
    const changes = edits.nudged(rows, one!.id, by);
    return Object.keys(changes).length ? [{ label, icon: icon(name), run: () => board.do(changes) }] : [];
  };
  // Among the notes: they're all under the screens.
  const stack = (top: boolean, label: string, name: string, says: string): Choice[] =>
    picks.every(({ note }) => note) && board.stacks(top) ? [{ label, icon: icon(name), says, run: () => board.stack(top) }] : [];
  return [
    ...(one ? [{ label: "Rename", icon: icon("pen"), run: () => board.type(path, "name") }] : []),
    { label: "Duplicate", icon: icon("copy"), says: keys("Mod+D"), run: () => board.put(board.taken) },
    ...(picks.length > 1 || one ? [{ label: "Put a section around", icon: icon("section"), run: () => board.note("section") }] : []),
    ...stack(true, "Bring to front", "front", "]"),
    ...stack(false, "Send to back", "rear", "["),
    ...(one ? [...order(-1, "Earlier in the order", "before"), ...order(1, "Later in the order", "after")] : []),
    ...(model.pages.length > 1
      ? [{ label: "Move to another page", icon: icon("open"), more: () => model.pages.flatMap(({ id, name }) => (id === page ? [] : [{ label: name, run: () => board.send(id) }])) }]
      : []),
    ...(one
      ? [
          { label: starts ? "Open the canvas with all screens" : "Open the canvas at this screen", icon: icon("screen"), run: () => board.do(edits.opensAt(rows, starts ? null : one.id)) },
          ...(typeof rows.get(one.id) === "string" ? [{ label: "Edit the file", icon: icon("source"), run: () => files(one.id) }] : []),
        ]
      : []),
    null,
    { label: "Delete", icon: icon("trash"), bad: true, run: () => board.remove() },
  ];
}
function sizesOf(board: Board): { label: string; w: number; h: number }[] {
  const all = [...edits.DEVICES];
  for (const { name, w, h } of board.model.screens) if (all.length < 7 && !all.some((one) => one.w === w && one.h === h)) all.push({ label: `As ${name}`, w, h });
  return all;
}
function sizeMenu(board: Board, { path, screen, w, h }: Thing, by: Over["by"]): (Choice | null)[] {
  const put = (fields: Row) => () => board.do(edits.change(board.rows, [path], fields));
  return [
    ...sizesOf(board).map((one) => ({
      label: one.label,
      says: sized(one),
      on: one.w === w && one.h === h,
      run: () => board.do(edits.placed(board.rows, new Map([[path, { w: one.w, h: one.h }]]))),
    })),
    { label: "Another size…", on: false, stays: true, run: () => board.ask({ is: "exact", by }) },
    null,
    { label: "Fill the window when opened", on: screen!.fill, run: put({ expand: screen!.fill ? undefined : "fill" }) },
    { label: "No shadow", on: screen!.frameless, run: put({ frameless: screen!.frameless ? undefined : true }) },
  ];
}
function lettersMenu(board: Board): Choice[] {
  const { picks } = board;
  return Object.entries(LETTERS).map(([name, label]) => ({
    label,
    says: `${SIZES[name]} px`,
    on: picks.every(({ note }) => note!.size === SIZES[name]),
    // A title that had to fit is as large as that now.
    run: () => board.do(edits.change(board.rows, picks.map(({ path }) => path), { size: name }, { title1: { w: undefined, maxW: undefined } })),
  }));
}
function addMenu(board: Board, at: Point | undefined, picture: () => void): Choice[] {
  const { model, link } = board;
  const on = new Set(model.screens.map(({ id }) => id));
  const files = Object.keys(link.files).filter((path) => /\.html?$/i.test(path) && !on.has(path) && typeof board.rows.get(path) === "string");
  const last = model.screens.filter(({ page }) => page === board.page).at(-1);
  const [phone] = edits.DEVICES;
  const note = (kind: NoteKind, label: string, name: string) => ({ label, icon: icon(name), run: () => board.note(kind, {}, at) });
  return [
    {
      label: "Screen",
      icon: icon("screen"),
      more: () => [
        ...sizesOf(board).map(({ label, w, h }) => ({ label, says: sized({ w, h }), run: () => board.screen({ w, h }, at) })),
        ...(files.length ? [null] : []),
        ...files.map((file) => ({ label: file, icon: icon("doc"), run: () => board.screen({ w: last?.w ?? phone.w, h: last?.h ?? phone.h, file }, at) })),
      ],
    },
    note("sticky", "Sticky note", "sticky"),
    note("title1", "Title", "text"),
    note("section", "Section", "section"),
    note("rect", "Box", "box"),
    note("oval", "Oval", "oval"),
    ...(board.link.attaches ? [{ label: "Picture…", icon: icon("picture"), run: picture }] : []),
  ];
}
/** Its pages, and what it's called. */
function pagesMenu(board: Board, by: Over["by"]): (Choice | null)[] {
  const { model, rows, page } = board;
  const { pages } = model;
  const at = pages.findIndex(({ id }) => id === page);
  const move = (step: 1 | -1, label: string, name: string): Choice[] =>
    pages[at + step] ? [{ label, icon: icon(name), run: () => board.do(edits.movePage(rows, page, step)) }] : [];
  const several = pages.length > 1;
  return [
    ...(several ? pages.map(({ id, name }) => ({ label: name, on: id === page, run: () => board.turn(id) })) : []),
    null,
    {
      label: "Add a page",
      icon: icon("plus"),
      stays: true,
      run() {
        const { id, changes } = edits.addPage(rows);
        if (!board.do(changes)) return board.ask(null);
        board.turn(id);
        board.ask({ is: "page", by });
      },
    },
    ...(several
      ? [
          { label: "Rename this page", icon: icon("pen"), stays: true, run: () => board.ask({ is: "page", by }) },
          ...move(-1, "Move earlier", "before"),
          ...move(1, "Move later", "after"),
        ]
      : []),
    { label: "Rename the canvas", icon: icon("text"), stays: true, run: () => board.ask({ is: "title", by }) },
    null,
    ...(several
      ? [
          {
            label: "Delete this page",
            icon: icon("trash"),
            bad: true,
            run() {
              const { name } = pages[at];
              if (!board.do(edits.removePage(rows, page))) return;
              board.turn((pages[at + 1] ?? pages[at - 1]).id);
              board.link.say(`Deleted ${name}, with everything there.`);
            },
          },
        ]
      : []),
  ];
}

/* ---------- panels ---------- */

function Px({ label, value, least, set }: { label: string; value: number; least: number; set: (value: number) => void }) {
  const [typed, type] = useState<string | null>(null);
  const right = (n: number | null | undefined): n is number => typeof n === "number" && n >= least && n <= 20_000;
  return (
    <label className="or-set">
      <span>{label}</span>
      <input
        inputMode="numeric"
        size={6}
        value={typed ?? String(Math.round(value))}
        aria-invalid={(typed !== null && !right(numberIn(typed))) || undefined}
        onChange={(e) => {
          type(e.target.value);
          const n = numberIn(e.target.value);
          if (right(n)) set(Math.round(n));
        }}
        onBlur={() => type(null)}
      />
    </label>
  );
}
function Swatches({ label, of, now, pick }: { label: string; of: Readonly<Record<string, string>>; now: unknown; pick: (name: string) => void }) {
  return (
    <div role="group" aria-label={label}>
      <small>{label}</small>
      {Object.entries(of).map(([name, hex]) => (
        <button key={name} type="button" title={name[0].toUpperCase() + name.slice(1)} aria-label={`${label}: ${name}`} aria-pressed={now === name} onClick={() => pick(name)}>
          {of === inks ? <b style={{ color: hex }}>A</b> : <i className="or-ui-dot" style={{ background: hex }} />}
        </button>
      ))}
    </div>
  );
}
export function Overs({ board, files, give }: { board: Board; files: (path: string) => void; give: (files: Iterable<File>, at?: Point) => void }) {
  const { over, picks, view } = board;
  const input = useRef<HTMLInputElement>(null);
  // Where on the canvas somebody asked for it.
  const place = useRef<Point>(undefined);
  const [one] = picks;
  const put = over && shown(board, over);
  const at = over && !(over.by instanceof HTMLElement) ? view?.at({ clientX: over.by[0], clientY: over.by[1] }) : undefined;
  const picture = () => {
    place.current = at;
    input.current!.click();
  };
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={PICTURES}
        onChange={(e) => {
          give([...(e.target.files ?? [])], place.current);
          e.target.value = "";
        }}
      />
      {over?.is === "add" && <Menu {...put!} label="Add to the canvas" items={addMenu(board, at, picture)} />}
      {over?.is === "more" && !(over.by instanceof HTMLElement) && <More board={board} over={over} files={files} />}
      {over?.is === "size" && one?.screen && <Menu {...put!} label="Size" items={sizeMenu(board, one, over.by)} />}
      {over?.is === "letters" && one?.note && <Menu {...put!} label="Size of the letters" items={lettersMenu(board)} />}
      {over?.is === "exact" && one?.screen && <Exact board={board} thing={one} over={over} />}
      {over?.is === "look" && one?.note && (
        <Popup {...put!} label="Colors" className="or-ui-colors">
          {picks.every(({ note }) => note!.kind !== "title1") && <Swatches label="Fill" of={hues} now={one.note.data.fill} pick={(fill) => board.set({ fill })} />}
          <Swatches label={picks.every(({ note }) => !/^(rect|oval|section)$/.test(note!.kind)) ? "Words" : "Words and edge"} of={inks} now={one.note.data.color} pick={(color) => board.set({ color })} />
          <div>
            <button type="button" onClick={() => board.set({ fill: undefined, color: undefined })}>
              Clear
            </button>
          </div>
        </Popup>
      )}
      {over?.is === "alt" && one?.note && (
        <Popup {...put!} label="Description">
          <Field
            label="Description"
            hint="For people who can't see the picture"
            value={text(one.note.data.alt)}
            done={(alt) => {
              put!.close(true);
              board.set({ alt: alt.trim() || undefined });
            }}
          />
        </Popup>
      )}
    </>
  );
}
function Exact({ board, thing, over }: { board: Board; thing: Thing; over: Over }) {
  const { path, w, h } = thing;
  const [join] = useState(() => `size ${Date.now()}`);
  const put = (box: { w?: number; h?: number }) => board.do(edits.placed(board.rows, new Map([[path, box]])), join);
  return (
    <Popup {...shown(board, over)} label="Size">
      <div className="or-sizes">
        <Px label="Width" value={w} least={edits.leastOf(thing)} set={(w) => put({ w })} />
        <Px label="Height" value={h} least={edits.leastOf(thing)} set={(h) => put({ h })} />
        <Px label="Corners" value={thing.screen!.radius} least={0} set={(radius) => board.do(edits.change(board.rows, [path], { radius }), join)} />
      </div>
    </Popup>
  );
}
/** What's in the bar: which page it is, or what the canvas is called. */
export function Turn({ board }: { board: Board }) {
  const { model, page, over, rows } = board;
  const name = model.pages.find(({ id }) => id === page)!.name;
  const put = over && /^(pages|page|title)$/.test(over.is) ? shown(board, over) : null;
  return (
    <>
      <button type="button" className="or-ui-tool or-ui-turn" aria-haspopup="menu" aria-expanded={!!put} onClick={(e) => board.ask(put ? null : { is: "pages", by: e.currentTarget })}>
        <span>{model.pages.length > 1 ? name : model.title}</span> <Icon name="down" size={14} />
      </button>
      {over?.is === "pages" && <Menu {...put!} label="Pages" items={pagesMenu(board, over.by)} />}
      {over?.is === "page" && (
        <Popup {...put!} label="What the page is called">
          <Field
            key={page}
            label="What the page is called"
            value={name}
            done={(typed) => {
              put!.close(true);
              if (typed.trim()) board.do(edits.namePage(rows, page, typed.trim().slice(0, 120)));
            }}
          />
        </Popup>
      )}
      {over?.is === "title" && (
        <Popup {...put!} label="What the canvas is called">
          <Field
            label="What the canvas is called"
            value={text(model.raw.title)}
            done={(typed) => {
              put!.close(true);
              board.do(edits.entitled(typed.trim().slice(0, 120)));
            }}
          />
        </Popup>
      )}
    </>
  );
}
/** While a screen's alone: which one it is, and the others. */
export function Alone({ board }: { board: Board }) {
  const [by, setBy] = useState<HTMLElement | null>(null);
  const { model, open } = board;
  const screen = model.screens.find(({ id }) => id === open);
  return (
    <>
      <Tool icon="back" label="All screens" run={() => board.go(null)} />
      <button type="button" className="or-ui-tool or-ui-turn" aria-haspopup="menu" aria-expanded={!!by} onClick={(e) => setBy(by ? null : e.currentTarget)}>
        <span>{screen?.name}</span> <Icon name="down" size={14} />
      </button>
      {by && (
        <Menu
          at={beside(by)}
          by={by}
          label="Screens"
          close={(back) => {
            setBy(null);
            if (back) by.focus({ preventScroll: true });
          }}
          items={model.screens.map(({ id, name }) => ({ label: name, on: id === open, run: () => board.go(id) }))}
        />
      )}
    </>
  );
}

// The editor of a dashboard: its panels as its reader draws them, each to be typed in where it is, moved, and made wider.

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { readGrid, record, single, type Grid, type Panel } from "../../data.js";
import { useGrid } from "../../dashboard.js";
import { Designed } from "../../designed.js";
import { DashboardGrid } from "../../layout.js";
import type { Files, Host, Params } from "../../registry.js";
import { composes, keyOf } from "../keys.js";
import { Pages } from "../page/editor.js";
import { difference, GONE, type Row } from "../rows.js";
import { drag } from "../view/drag.js";
import { useField } from "../view/field.js";
import { useLink, useOthers, type ViewProps } from "../view/link.js";
import { beside, Icon, keys, Menu, Said, stay, Tool, type Choice } from "../view/ui.js";
import { caretAt, Words, wordsAt } from "../view/words.js";
import { Board, cardOf } from "./board.js";
import { HEAD, headIn, MARKER, ORDER, panelIn, panelsIn, pathOf } from "./codec.js";
import * as edits from "./edits.js";
import { Tick, Waits } from "./fields.js";
import { Asked, Asks, FORMS, Json, own, type FormProps } from "./forms.js";
import { Store } from "./store.js";
import { FOLLOWS, perOf, shownOf, sortOf, SORTS, TIME } from "./values.js";
import type { PanelWays } from "./ways.js";

export default function DashboardEditor({ session, host, look, at, read, preview, panels }: ViewProps) {
  const link = useLink(session, (of) => new Store(of, panels?.most));
  // One that draws itself is a page.
  if (!link.live.rows.has(ORDER)) return <Pages link={link} host={host} look={look} at={at} read={read} preview={preview} />;
  return <Panels link={link} host={host} ways={panels} />;
}

/* ---------- where the keyboard goes ---------- */

const FIELDS = 'textarea,input:not([type="checkbox"]),[contenteditable="true"]';
const FIRST = ['[name="first"]', '[name="cell-0-0"]', '[name="line-0"]', '[name="value-0"]', FIELDS];
const first = (card: Element | null | undefined): HTMLElement | undefined => {
  for (const some of FIRST) {
    const field = card?.querySelector<HTMLElement>(`.or-form :is(${some})`);
    if (field) return field;
  }
  return undefined;
};
interface Point {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
}
/** The field with the words that were pressed, or the one that's there now, at the same letter. */
function typeAt(card: HTMLElement, x: number, y: number, was?: { says: string; at: number }): void {
  const far = (el: Element) => {
    const box = el.getBoundingClientRect();
    return Math.abs(box.top + box.height / 2 - y) + Math.abs(box.left - x) / 9;
  };
  const same = [...card.querySelectorAll<HTMLElement>(".or-words")].filter((el) => was && el.dataset.says === was.says);
  const words = same.sort((a, b) => far(a) - far(b))[0]?.querySelector("textarea");
  if (words) {
    words.focus({ preventScroll: true });
    return words.setSelectionRange(was!.at, was!.at);
  }
  const el = document.elementFromPoint(x, y);
  const on = el && card.contains(el) ? (el.closest<HTMLElement>(FIELDS) ?? el.closest(".or-words,td,th,li")?.querySelector("textarea")) : null;
  const field = on ?? card.querySelector<HTMLElement>('.or-form [contenteditable="true"]');
  if (!field) return card.focus({ preventScroll: true });
  field.focus({ preventScroll: true });
  const spot = (document as Point).caretPositionFromPoint?.(x, y);
  const range = spot ? undefined : document.caretRangeFromPoint?.(x, y);
  const [node, offset] = spot ? [spot.offsetNode, spot.offset] : range ? [range.startContainer, range.startOffset] : [];
  if (field.isContentEditable) return node && field.contains(node) ? getSelection()!.collapse(node, offset) : undefined;
  const at = node === field ? offset! : (field as HTMLTextAreaElement).value.length;
  (field as HTMLTextAreaElement).setSelectionRange?.(at, at);
}

/* ---------- a panel ---------- */

type Draw = (panel: Panel) => ReactNode;
/** What its reader has. It's drawn again only when that's something else. */
const Drawn = memo(({ panel, body }: { panel: Panel; body: Draw }) => body(panel));

interface CardProps {
  board: Board;
  panel: Panel;
  params: Params;
  body: Draw;
  files: Files;
  host?: Host;
  ways?: PanelWays;
  /** The filters that somebody has picked a value of. */
  picked: readonly { id: string; title: string; value: string }[];
}
const named = (panel: Panel) => panel.title || sortOf(panel);
function Form(props: CardProps) {
  const { board, panel, params, body, picked, ways } = props;
  if (board.raw) return <Raw board={board} panel={panel} />;
  if (ways?.theirs?.includes(panel.type)) return body(panel);
  const { data } = shownOf(panel, params);
  const asks = panel.type !== "filter" && !ways?.without?.includes("questions") && <Asks board={board} panel={panel} data={data} />;
  if (panel.dataset || panel.query)
    return (
      <>
        <Asked board={board} panel={panel} body={body} ways={ways} />
        {asks}
      </>
    );
  const set: FormProps["set"] = (make, join) => board.say(panel.id, make, join);
  const Fields = Object.hasOwn(FORMS, panel.type) ? FORMS[panel.type] : undefined;
  return (
    <>
      {Fields ? <Fields {...props} data={data} set={set} /> : <Json label="Data" value={data} set={(now) => set(() => now as FormProps["data"], "json")} whole />}
      {FOLLOWS.has(panel.type) && picked.length > 0 && (
        <div className="or-sets">
          {picked.map(({ id, title, value }) => (
            <Tick
              key={id}
              label={`Other ${{ table: "rows", list: "lines" }[panel.type] ?? "numbers"} for ${picked.length > 1 ? `${title}: ` : ""}${value}`}
              on={!!perOf(panel, id, value)}
              set={(on) => board.follow(panel.id, id, value, on)}
            />
          ))}
        </div>
      )}
      {asks}
    </>
  );
}
/** All of it, as it's in the file. */
function Raw({ board, panel }: Pick<CardProps, "board" | "panel">) {
  const { id, ...rest } = panel;
  return (
    <Json
      whole
      label={`${named(panel)}, as JSON`}
      value={rest}
      check={(now) => {
        const { datasets } = headIn(board.rows);
        try {
          readGrid(JSON.stringify({ datasets, panels: [{ ...(now as Row), id }] }));
          return undefined;
        } catch (e) {
          return (e as Error).message;
        }
      }}
      set={(now) =>
        board.change((rows) => {
          const { id: _, ...was } = panelIn(rows, id) ?? { id };
          return { [pathOf(id)]: { set: difference(was as Row, now as Row) } };
        }, `${id} json`)
      }
    />
  );
}
interface PlaceProps {
  span: number;
  /** It's in the air, on its way somewhere else. */
  held: boolean;
  grab: (e: React.PointerEvent<HTMLElement>, id: string) => void;
}
function Card(props: CardProps & PlaceProps) {
  const { board, panel, span, held, body, grab, ways } = props;
  const { id, title, type } = panel;
  const card = useRef<HTMLElement>(null);
  const open = board.open === id;
  const filter = type === "filter";
  const label = named(panel);
  function show(e: React.MouseEvent) {
    if (open || filter || (e.target as Element).closest("button,a,input")) return;
    const { clientX: x, clientY: y } = e;
    const was = wordsAt(card.current!, x, y);
    opened(board, id, card.current!, (by) => typeAt(card.current!, x, y + by, was));
  }
  const close = () => {
    flushSync(() => board.edit(null));
    card.current?.querySelector<HTMLElement>(".or-tools > button")?.focus({ preventScroll: true });
  };
  const start = () => opened(board, id, card.current!, () => (first(card.current) ?? card.current!).focus({ preventScroll: true }));
  function key(e: React.KeyboardEvent) {
    if (e.defaultPrevented || composes(e.nativeEvent)) return;
    if (!open && e.key === "Enter" && e.target === card.current) {
      e.preventDefault();
      start();
    }
    if (!open) return;
    if (e.key !== "Escape" && !(e.key === "Enter" && (e.metaKey || e.ctrlKey))) return;
    e.preventDefault();
    close();
  }
  // From its grip, by the keyboard.
  function step(e: React.KeyboardEvent) {
    const on = getComputedStyle(card.current!).direction === "rtl" ? -1 : 1;
    const by = { ArrowLeft: -on, ArrowUp: -1, ArrowRight: on, ArrowDown: 1 }[e.key] as 1 | -1 | undefined;
    if (!by || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    const root = card.current!.closest(".or-editor");
    flushSync(() => board.do(edits.nudge(board.rows, id, by), `move ${id}`));
    const now = cardOf(root, id);
    now?.querySelector<HTMLElement>(".or-grip")?.focus({ preventScroll: true });
    now?.scrollIntoView({ block: "nearest" });
  }
  const menu = (by: HTMLElement) => board.show(board.over?.is === "menu" && board.over.id === id ? null : { is: "menu", id, by });
  return (
    <section
      ref={card}
      className={[filter ? "or-card or-choices" : "or-card or-panel", ways?.look?.(panel)].filter(Boolean).join(" ")}
      data-p={id}
      data-type={type}
      data-open={open || undefined}
      data-lifted={held || undefined}
      style={{ "--span": span } as CSSProperties}
      tabIndex={-1}
      aria-label={label}
      onClick={show}
      onKeyDown={key}
      onPointerDown={(e) => {
        // With a mouse, from anywhere on one that's closed.
        if (!open && !filter && e.pointerType === "mouse" && !e.button && !(e.target as Element).closest("button,a,input")) grab(e, id);
      }}
    >
      <span className="or-tools" onMouseDown={stay}>
        {open ? (
          <Tool icon="check" label="Done" run={close} />
        ) : (
          <Tool icon="pen" label={`Edit ${label}`} run={start} />
        )}
        <button
          type="button"
          className="or-ui-tool or-grip"
          title={filter ? "More" : "Drag to move, press for more"}
          aria-label={`${label}: more`}
          aria-haspopup="menu"
          aria-expanded={board.over?.is === "menu" && board.over.id === id}
          onPointerDown={(e) => !e.button && !filter && grab(e, id)}
          onClick={(e) => (filter || !e.detail) && menu(e.currentTarget)}
          onKeyDown={step}
        >
          <Icon name={filter ? "more" : "grip"} />
        </button>
      </span>
      {filter && <Drawn panel={panel} body={body} />}
      {open ? (
        <>
          <h3>
            <Words
              name="title"
              label="Title"
              hint="Title"
              value={title ?? ""}
              set={(typed) => board.field(id, "title", () => typed.slice(0, 120) || undefined, "title")}
              keys={(e) => {
                if (e.key !== "Enter" || e.metaKey || e.ctrlKey) return false;
                caretAt(first(card.current));
                return true;
              }}
            />
          </h3>
          <div className="or-form">
            <Form key={String(board.raw)} {...props} />
          </div>
        </>
      ) : (
        !filter && (
          <>
            {title && <h3>{title}</h3>}
            <Drawn panel={panel} body={body} />
          </>
        )
      )}
      {ways?.under?.(panel)}
      {!filter && <Wide board={board} id={id} span={span} />}
    </section>
  );
}
/** Another one may close over it: it stays where it is on the screen, or is `by` lower where the page can't be scrolled. */
function opened(board: Board, id: string, card: HTMLElement, then: (by: number) => void): void {
  const { top } = card.getBoundingClientRect();
  const by = () => card.getBoundingClientRect().top - top;
  flushSync(() => board.edit(id));
  for (let at: Element | null = card; at && by(); at = at.parentElement) at.scrollTop += by();
  then(by());
}

/** Its right edge, to make it wider by. */
function Wide({ board, id, span }: { board: Board; id: string; span: number }) {
  const [on, setOn] = useState(false);
  return (
    <i
      className="or-wide"
      title="Drag to change the width"
      data-on={on || undefined}
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        e.stopPropagation();
        const grid = e.currentTarget.closest(".or-grid")!;
        const column = (grid.clientWidth + Number.parseFloat(getComputedStyle(grid).columnGap || "0")) / 12;
        const way = getComputedStyle(grid).direction === "rtl" ? -1 : 1;
        const from = e.clientX;
        const step = `width ${id} ${Date.now()}`;
        const to = (columns: number) => {
          const near = edits.WIDTHS.reduce((a, b) => (Math.abs(b.span - columns) < Math.abs(a.span - columns) ? b : a));
          board.change((rows) => edits.resize(rows, id, near.width), step);
        };
        drag(e, {
          start: () => setOn(true),
          go: (x) => to(span + ((x - from) * way) / column),
          done(there) {
            setOn(false);
            if (!there) to(span);
          },
        });
      }}
    />
  );
}

/* ---------- all of them ---------- */

interface Drop {
  spot: edits.Spot;
  at: { left: number; top: number; width: number; height: number };
}
/** Where a panel would go that's let go of here, and the line that shows it. */
function dropAt(root: HTMLElement, id: string, x: number, y: number): Drop | null {
  const grid = root.querySelector<HTMLElement>(".or-grid")!;
  const cards = [...grid.querySelectorAll<HTMLElement>("[data-p]")];
  const far = (el: Element) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
  };
  const near = cards.reduce((a, b) => (far(b) < far(a) ? b : a));
  const by = near.dataset.p!;
  const stack = near.closest<HTMLElement>(".or-stack");
  if (by === id) return null;
  const [box, own, all] = [near.getBoundingClientRect(), root.getBoundingClientRect(), grid.getBoundingClientRect()];
  const place = (stack ?? near).getBoundingClientRect();
  const [across, down] = [(x - box.left) / box.width, (y - box.top) / box.height];
  const gap = Number.parseFloat(getComputedStyle(grid).rowGap || "0") || 8;
  const at = (left: number, top: number, width: number, height: number) => ({ left: left - own.left, top: top - own.top, width, height });
  const flat = (rect: DOMRect, over: boolean) => at(rect.left, (over ? rect.top - gap / 2 : rect.bottom + gap / 2) - 2, rect.width, 4);
  // One that's as wide as they all are has nothing beside it.
  if (box.width > all.width * 0.7) {
    const over = down < 0.5;
    if (stack) return { spot: { by, side: over ? "over" : "under" }, at: flat(box, over) };
    return { spot: { by, side: over ? "before" : "after" }, at: flat(box, over) };
  }
  if (across < 0.3 || across > 0.7) {
    const left = across < 0.3;
    const rtl = getComputedStyle(grid).direction === "rtl";
    return {
      spot: { by, side: left === rtl ? "after" : "before" },
      at: at((left ? place.left - gap / 2 : place.right + gap / 2) - 2, place.top, 4, place.height),
    };
  }
  const over = down < 0.5;
  return { spot: { by, side: over ? "over" : "under" }, at: flat(box, over) };
}

function Name({ board, title }: { board: Board; title: string }) {
  const field = useField<HTMLInputElement>(title, (typed) => board.do({ [HEAD]: { set: { title: typed || GONE } } }, "title"));
  return <input {...field} className="or-end or-name" aria-label="What the dashboard is called" placeholder="Name of the dashboard" maxLength={120} />;
}
function Panels({ link, host, ways }: { link: Board["link"]; host?: Host; ways?: PanelWays }) {
  const [board] = useState(() => new Board(link));
  const root = useRef<HTMLElement>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const { rows } = link.live;
  const files = useOthers(link.files, (path) => path === MARKER);
  const model = useMemo((): Grid => ({ datasets: {}, ...headIn(rows), panels: panelsIn(rows) }), [rows]);
  // The host is asked again only for what's something else to ask for, and not since a panel is somewhere else.
  const asked = JSON.stringify(
    model.panels
      .flatMap(({ id, type, dataset, query, markers, shape }) => (dataset || query || markers ? [[id, type, dataset, query, markers, shape] as const] : []))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  const asks = useMemo(() => model, [asked, model.datasets]);
  // A click is for changing it, here: nothing's asked of the app, and its buttons are there to be seen.
  const quiet = useMemo((): Host => Object.create(host ?? {}, { ask: { value: () => {} } }), [host]);
  const { params, body: read, filter } = useGrid(model, files, quiet, asks);
  board.params = params;
  board.named = ways?.id;
  const body = useCallback((panel: Panel) => own(ways, panel, params) ?? read(panel), [ways, read, params]);
  const choices = useCallback((panel: Panel) => own(ways, panel, params) ?? filter(panel), [ways, filter, params]);

  const filters = model.panels.filter(({ type }) => type === "filter");
  const panels = model.panels.filter(({ type }) => type !== "filter");
  const picked = filters.flatMap(({ id, title, data }) => {
    const value = single(params[id]);
    return data?.kind !== "time" && data?.kind !== "search" && typeof value === "string" ? [{ id, title: title || id, value }] : [];
  });

  // A press anywhere else closes the one that's open, but not words that are selected in it with the mouse let go of outside.
  useEffect(() => {
    const inside = (el: EventTarget) => el instanceof Element && el.matches("[data-open],.or-ui-pop,.or-bar,.or-ui-said,.or-add-one,.or-filter");
    const outside = (e: Event) => !e.composedPath().some(inside);
    let from = true;
    const down = (e: Event) => void (from = outside(e));
    const click = (e: MouseEvent) => {
      if (!board.open || !(from || e.detail === 0) || !outside(e)) return;
      // The menu that it opened stays, beside where its button is by then.
      const { over } = board;
      flushSync(() => board.edit(null));
      if (over) board.show(over);
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("click", click);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("click", click);
    };
  }, [board]);
  // The app may take all of it off its page.
  useLayoutEffect(() => () => void board.settle(), [board]);
  // From a phone's own undo, or an app's menu.
  useEffect(() => {
    const el = root.current!;
    const back = (e: InputEvent) => {
      if (e.defaultPrevented || !/^history/.test(e.inputType)) return;
      e.preventDefault();
      if (e.inputType === "historyUndo") board.undo();
      else board.redo();
    };
    el.addEventListener("beforeinput", back);
    return () => el.removeEventListener("beforeinput", back);
  }, [board]);
  // What was undone may be out of sight.
  useLayoutEffect(() => {
    board.root = root.current;
    board.drawn();
    const { seen } = board;
    if (!seen) return;
    board.seen = null;
    const card = cardOf(root.current, seen);
    card?.scrollIntoView({ block: "nearest" });
    card?.animate?.([{ outline: "2px solid var(--accent)" }, { outline: "2px solid transparent" }], { duration: 900 });
  });

  function keyed(e: React.KeyboardEvent) {
    if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.altKey || composes(e.nativeEvent)) return;
    const key = keyOf(e.nativeEvent);
    if (key !== "z" && !(key === "y" && e.ctrlKey)) return;
    e.preventDefault();
    if (key === "y" || e.shiftKey) board.redo();
    else board.undo();
  }
  const grab = (e: React.PointerEvent<HTMLElement>, id: string) => {
    const grip = e.currentTarget;
    let to: Drop | null = null;
    drag(e, {
      start() {
        setHeld(id);
        board.show(null);
      },
      go(x, y) {
        to = dropAt(root.current!, id, x, y);
        setDrop(to);
      },
      done(there) {
        setHeld(null);
        setDrop(null);
        if (there && to) board.do(edits.move(board.rows, id, to.spot));
      },
      press() {
        if (grip.matches(".or-grip")) board.show(board.over?.is === "menu" && board.over.id === id ? null : { is: "menu", id, by: grip });
      },
    });
  };
  const add = (sort: (typeof SORTS)[number], after?: string) => {
    flushSync(() => board.add(sort, after));
    const card = board.open ? cardOf(root.current, board.open) : undefined;
    // Words first where there's not much else, and what it's called for the others.
    const field = ["note", "doc", "link"].includes(sort.type) ? first(card) : card?.querySelector<HTMLElement>('[name="title"]');
    (field ?? card)?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: "nearest" });
  };
  const common = { board, params, files, host: quiet, ways, picked };
  const { over } = board;
  const panel = over?.is === "menu" ? board.panel(over.id) : undefined;
  const times = !ways?.without?.includes("time") && !filters.some(({ id }) => id === "range") && (Object.keys(model.datasets).length > 0 || panels.some(({ query }) => query));
  const adds: Choice[] = [...SORTS, ...(times ? [TIME] : [])].map((sort) => ({
    label: sort.label,
    icon: <Icon name={sort.icon} />,
    run: () => add(sort, over?.is === "add" ? over.after : undefined),
  }));
  return (
    <Waits.Provider value={board.waits}>
      <section ref={root} tabIndex={-1} className="or-dashboard or-dash" data-held={held ? "" : undefined} onKeyDown={keyed}>
        <div className="or-bar" role="toolbar" aria-label="Dashboard" onMouseDown={stay}>
          <span className="or-ui-group">
            <Tool icon="undo" label={`Undo (${keys("Mod+Z")})`} off={!link.live.undoes} run={() => board.undo()} />
            <Tool icon="redo" label={`Redo (${keys("Mod+Shift+Z")})`} off={!link.live.redoes} run={() => board.redo()} />
          </span>
          <Tool icon="plus" label="Add a panel" says="Add" opens on={over?.is === "add"} run={(by) => board.show(over?.is === "add" ? null : { is: "add", by, after: board.open ?? undefined })} />
          {!ways?.without?.includes("name") && <Name board={board} title={typeof model.title === "string" ? model.title : ""} />}
        </div>
        <Designed files={files} host={host}>
          {filters.map((one) => (
            <Card key={one.id} {...common} panel={one} body={choices} span={12} held={false} grab={grab} />
          ))}
          <DashboardGrid panels={panels} renderPanel={(one, _stacked, span) => <Card {...common} panel={one} body={body} span={span} held={held === one.id} grab={grab} />}>
            <button type="button" className="or-add-one or-add-panel" data-alone={panels.length ? undefined : ""} onClick={(e) => board.show(over?.is === "add" ? null : { is: "add", by: e.currentTarget })}>
              <Icon name="plus" /> Add a panel
            </button>
          </DashboardGrid>
          {over?.is === "menu" && panel && (
            <Menu key={panel.id} at={beside(over.by)} by={over.by} label={named(panel)} items={menuOf(board, panel, root, !ways?.without?.includes("questions") && !ways?.theirs?.includes(panel.type))} close={(back) => {
              board.show(null);
              if (back) (over.by as HTMLElement).focus({ preventScroll: true });
            }} />
          )}
        </Designed>
        {held && drop && <div className="or-drop" style={drop.at} />}
        {over?.is === "add" && <Menu at={beside(over.by)} by={over.by} label="Add a panel" items={adds} close={() => board.show(null)} />}
        <Said said={link.said} />
      </section>
    </Waits.Provider>
  );
}

/** `asks`: it may have buttons that ask the app something. */
function menuOf(board: Board, panel: Panel, root: React.RefObject<HTMLElement | null>, asks: boolean): (Choice | null)[] {
  const { id, type } = panel;
  const { rows } = board;
  const icon = (name: string) => <Icon name={name} />;
  const go = (by: 1 | -1) => ({
    run: () => {
      board.seen = id;
      board.do(edits.nudge(rows, id, by));
    },
  });
  const can = (by: 1 | -1) => Object.keys(edits.nudge(rows, id, by)).length > 0;
  const filter = type === "filter";
  const buttons = Array.isArray(panel.buttons) ? panel.buttons.filter(record).length : 0;
  const wide = edits.placeWith(rows, id)?.[0];
  const span = wide && edits.WIDTHS.find(({ width }) => width === (wide.width ?? (wide.type === "metric" ? "quarter" : "half")));
  return [
    ...(filter
      ? []
      : [
          {
            label: "Width",
            icon: icon("size"),
            says: span?.label,
            more: () => edits.WIDTHS.map(({ width, label }) => ({ label, on: span?.width === width, run: () => board.do(edits.resize(board.rows, id, width)) })),
          },
        ]),
    ...(can(-1) ? [{ label: filter ? "Move up" : "Move earlier", icon: icon(filter ? "up" : "before"), ...go(-1) }] : []),
    ...(can(1) ? [{ label: filter ? "Move down" : "Move later", icon: icon(filter ? "under" : "after"), ...go(1) }] : []),
    ...(filter ? [] : [{ label: "Duplicate", icon: icon("copy"), run: () => board.duplicate(id) }]),
    ...(filter || !asks || buttons >= 4
      ? []
      : [
          {
            label: "Add a button that asks",
            icon: icon("ask"),
            run: () => {
              flushSync(() => {
                board.edit(id);
                board.field(id, "buttons", (was) => [...(Array.isArray(was) ? was : []), { label: "Ask about this", ask: "What stands out here?" }]);
              });
              const field = cardOf(root.current, id)?.querySelector<HTMLInputElement>(`[name="button-${buttons}"]`);
              field?.focus({ preventScroll: true });
              field?.select();
              field?.scrollIntoView({ block: "nearest" });
            },
          },
        ]),
    {
      label: board.open === id && board.raw ? "Edit as usual" : "Edit as JSON",
      icon: icon("source"),
      run: () => {
        flushSync(() => board.edit(id, !(board.open === id && board.raw)));
        first(cardOf(root.current, id))?.focus({ preventScroll: true });
      },
    },
    null,
    { label: "Delete", icon: icon("trash"), bad: true, run: () => board.remove(id) },
  ];
}

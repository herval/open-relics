// What each kind of panel has to type in, where its reader shows what it says. A list's lines, a table's cells and a number
// look as they do there. Under them is what can't be seen in the drawing: a chart's numbers, or where a number turns bad.

import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { choicesOf } from "../../filters.js";
import { record, scalar, type Grid, type Panel } from "../../data.js";
import { asset } from "../../files.js";
import { Sparkline } from "../../metric.js";
import { asApp } from "../../own.js";
import { MetricPanel, PanelBody } from "../../panels.js";
import type { Files, Host, PanelData } from "../../registry.js";
import { StatusBadge } from "../../status.js";
import { compareCells } from "../../table.js";
import { Looks } from "../doc/menus.js";
import { Paper } from "../doc/paper.js";
import { Editing } from "../doc/state.js";
import { same, type Row } from "../rows.js";
import { useField } from "../view/field.js";
import { beside, Field, Icon, Menu, pickFile, Popup, stay, Tool, type Choice } from "../view/ui.js";
import { caretAt, Words, type Key } from "../view/words.js";
import { words } from "../weave.js";
import { Text, type Board } from "./board.js";
import { Cells, type Items } from "./cells.js";
import * as charts from "./charts.js";
import { headIn, panelsIn } from "./codec.js";
import { begin, several, withChoice } from "./edits.js";
import { atEnd, atStart, Box, NumBox, Pick, Setting, Tick, useKeys, useNext, useTyped, useWaiting } from "./fields.js";
import * as values from "./values.js";
import { list, wordsOf } from "./values.js";
import type { PanelWays } from "./ways.js";

export interface FormProps {
  board: Board;
  panel: Panel;
  /** What its data says for the filters as they are, with none of its rows left out. */
  data: PanelData;
  /** `make`: that with what's changed in it, from before all that was done with the same `join`, which is one step to undo. */
  set: (make: (data: PanelData) => PanelData, join?: string) => void;
  files: Files;
  host?: Host;
  ways?: PanelWays;
}
const icon = (name: string) => <Icon name={name} />;
export const STATUSES = [["ok", "Good"], ["warn", "Warning"], ["bad", "Bad"], ["idle", "Idle"]] as const;
const WAYS = [["", "Either way"], ["up", "Up"], ["down", "Down"]] as const;
// For a key that did something, whatever that was.
const did = (_: unknown): true => true;
const optional = (typed: string): string | undefined => typed || undefined;
const some = (fields: Row): Row | undefined => (Object.keys(fields).length ? fields : undefined);
const numbersOf = (value: unknown): (number | null)[] => (Array.isArray(value) ? value.map((v) => (typeof v === "number" ? v : null)) : []);

/** What the app draws of a panel itself. Nothing: it leaves that to its reader. */
export const own = (ways: PanelWays | undefined, panel: Panel, params: NonNullable<Host["params"]>): ReactNode => asApp(ways?.draw?.(panel, params));

/** A panel that's open, drawn as when it's closed. What the filters leave of it is in its data by now. */
function shown({ panel, data: { per: _, match: __, ...data }, files, host, ways }: FormProps): ReactNode {
  return own(ways, { ...panel, data }, {}) ?? <PanelBody panel={panel} data={data} files={files} host={host} />;
}

/** Where a number, or a chart's, is one to look at. */
function Limits({ board, panel }: Pick<FormProps, "board" | "panel">) {
  const { warn, bad } = panel.thresholds ?? {};
  const set = (key: "warn" | "bad") => (value: number | undefined) =>
    board.field(panel.id, "thresholds", (was) => some(values.withFields((was as Row) ?? {}, { [key]: value })), key);
  return (
    <>
      <Setting label="Warning at">
        <NumBox value={warn} set={set("warn")} />
      </Setting>
      <Setting label="Bad at">
        <NumBox value={bad} set={set("bad")} />
      </Setting>
    </>
  );
}

/* ---------- a note ---------- */

function Note({ board, panel, files, host }: FormProps) {
  const [text] = useState(() => new Text(board, panel.id));
  const [ed] = useState(() => new Editing(text, host?.breaks));
  // The words may be others: undone, or changed by somebody else.
  useLayoutEffect(() => board.link.subscribe(text.tell), [board, text]);
  useSyncExternalStore(text.subscribe, () => text.n);
  return (
    <>
      <div className="or-prose">
        <Paper ed={ed} files={files} host={host} label={panel.title || values.sortOf(panel)} />
      </div>
      <span className="or-touch" onMouseDown={stay}>
        <Looks ed={ed} />
      </span>
    </>
  );
}

/* ---------- a number ---------- */

function Metric({ board, panel, data, set, ways }: FormProps) {
  const field = (key: string) => (typed: string) => set((data) => values.withFields(data, { [key]: typed }), key);
  const status = record(data.status) ? data.status.status : data.status;
  return (
    <>
      <div className="or-metric">
        <div className="or-figure">
          <Words name="first" label="The number" hint="0" value={wordsOf(data.value)} set={(typed) => set((data) => ({ ...data, value: values.typedAs(typed, data.value) }), "value")} />
          <span className="or-unit">
            <Words label="Unit" hint="unit" value={wordsOf(data.unit)} set={field("unit")} />
          </span>
        </div>
        <div className="or-detail">
          <Tone panel={panel} data={data}>
            <Words label="Change" hint="+8%" value={wordsOf(data.change)} set={field("change")} />
          </Tone>
          <Words label="Compared to" hint="since yesterday" value={wordsOf(data.vs)} set={field("vs")} />
        </div>
        {Array.isArray(data.series) && <Sparkline values={numbersOf(data.series)} />}
      </div>
      <div className="or-sets">
        <Pick says label="Good when it goes" value={(wordsOf(data.good) || "") as ""} options={WAYS as never} set={(good) => set((data) => values.withFields(data, { good: optional(good) }))} />
        <Pick
          says
          label="Status"
          value={wordsOf(status) as ""}
          options={[["", "None"], ...STATUSES] as never}
          set={(now) => set((data) => values.withFields(data, { status: now && record(data.status) ? { ...data.status, status: now } : optional(now) }))}
        />
        {!ways?.without?.includes("limits") && <Limits board={board} panel={panel} />}
        <Numbers label="Line under the number" value={data.series} set={(series) => set((data) => values.withFields(data, { series }), "series")} />
      </div>
    </>
  );
}
// Its reader says which way is good.
function Tone({ panel, data, children }: Pick<FormProps, "panel" | "data"> & { children: ReactNode }) {
  const { tone } = (MetricPanel({ data, panel }) as { props: { tone?: string } }).props;
  return <span data-tone={tone}>{children}</span>;
}
/** Numbers in a row, with commas or spaces between. Where there's nothing between two commas is a gap. */
function Numbers({ label, value, set, check }: {
  label: string;
  value: unknown;
  set: (now: (number | null)[] | undefined) => void;
  /** Whether it can be these. */
  check?: (all: readonly (number | null)[]) => boolean;
}) {
  const read = (typed: string): (number | null)[] | undefined => {
    const parts = typed.split(/[,;]/);
    // One more may come after the last comma.
    if (!parts.at(-1)!.trim()) parts.pop();
    const all = parts.flatMap((part) => (part.trim() ? part.trim().split(/\s+/).map(values.numberIn) : [null]));
    return all.every((n) => n !== undefined) && (check?.(all) ?? true) ? all : undefined;
  };
  const says = (all: readonly (number | null)[]) => all.map((n) => n ?? "").join(", ") + (all.at(-1) === null ? "," : "");
  const typed = useTyped(
    says(numbersOf(value)),
    (typed) => {
      const all = read(typed);
      return all && says(all);
    },
    (typed) => {
      const all = read(typed);
      set(all?.length ? all : undefined);
    },
  );
  const field = useField<HTMLInputElement>(typed.value, typed.type);
  return (
    <Setting label={label}>
      <input {...field} data-wide="" placeholder="3, 5, 4, 8" aria-invalid={typed.bad || undefined} onBlur={typed.leave} />
    </Setting>
  );
}

/* ---------- lines ---------- */

/** What's typed for an address is one, or none, or it says that it can't be. */
function addressed(board: Board, typed: string, set: (now: string | undefined) => void): void {
  const now = values.addressIn(typed);
  if (now || !typed.trim()) set(now);
  else board.link.say(`“${typed.trim().slice(0, 60)}” isn't an address.`);
}
function Lines({ board, panel, data, set, ways }: FormProps) {
  const tasks = panel.type === "tasks";
  const boxes = tasks || data.check === true;
  const box = useRef<HTMLUListElement>(null);
  const lines = useKeys(list(data.items));
  const [here, setHere] = useState("");
  const [menu, setMenu] = useState<{ key: string; is: "more" | "status" | "link"; by: HTMLElement } | null>(null);
  const next = useNext();
  const items = values.itemsOf(data);
  // What a line has besides its words is called so in a list, and otherwise in what's to do.
  const [under, side] = tasks ? ["note", "for"] : ["sub", "label"];
  const at = (i: number, part = "line") => box.current?.querySelector<HTMLTextAreaElement>(`[name="${part}-${i}"]`);
  const go = (i: number, to: "start" | "end" | number = "end"): boolean => {
    const field = at(i);
    if (field) caretAt(field, typeof to === "number" ? "end" : to);
    if (field && typeof to === "number") field.setSelectionRange(to, to);
    return !!field;
  };
  const put = (i: number, fields: Row, join?: string) => i >= 0 && set((data) => values.withItem(data, i, fields), join);
  const blank = (text: string) => (tasks ? { text, done: false } : { text });
  const type = (i: number, text: string) => {
    if (i >= items.length) lines.took();
    set((data) => values.withItem(data, i, i < list(data.items).length ? { text } : blank(text)), `line ${i}`);
  };
  const move = (i: number, by: 1 | -1) => {
    if (!items[i] || !items[i + by]) return;
    next(() => void go(i + by));
    set((data) => values.moveItem(data, i, i + by));
  };
  const keys = (i: number) => (e: Key) => {
    const { selectionStart: from, selectionEnd: to, value } = e.currentTarget;
    const there = i < items.length;
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) return did(move(i, e.key === "ArrowUp" ? -1 : 1));
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && boxes && there) return did(put(i, { done: items[i].done === true ? undefined : true }));
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    if (e.key === "ArrowDown" && atEnd(e.currentTarget)) return go(i + 1);
    if (e.key === "ArrowUp" && atStart(e.currentTarget)) return go(i - 1);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const tall = e.currentTarget.scrollHeight > 1.8 * Number.parseFloat(getComputedStyle(e.currentTarget).lineHeight);
      return !tall && go(i + (e.key === "ArrowUp" ? -1 : 1));
    }
    if (e.key === "Enter" && there) {
      // What's after the caret goes on in the next line, without what's selected.
      next(() => void go(i + 1, "start"));
      set((data) => values.addItem(from === value.length ? data : values.withItem(data, i, { text: value.slice(0, from) }), i + 1, blank(value.slice(to))));
      return true;
    }
    if (e.key === "Backspace" && there && atStart(e.currentTarget)) {
      if (!i && value) return true;
      const over = wordsOf(items[i - 1]?.text);
      next(() => void go(Math.max(0, i - 1), i ? over.length : "end"));
      // It takes the place of one with nothing in it, with all that it has.
      const bare = i > 0 && !over && Object.keys(items[i - 1]).every((key) => key === "text" || key === "done");
      set((data) => (bare && value ? values.dropItem(data, i - 1) : values.dropItem(i && value ? values.withItem(data, i - 1, { text: over + value }) : data, i)));
      return true;
    }
    return false;
  };
  const paste = (i: number) => (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = values.linesIn(e.clipboardData.getData("text/plain"));
    if (pasted.length < 2) return false;
    const { selectionStart: from, selectionEnd: to, value } = e.currentTarget;
    const [first, ...rest] = pasted;
    next(() => void go(i + rest.length));
    if (i >= items.length) lines.took();
    set((data) => {
      const now = values.withItem(data, i, { ...(i < list(data.items).length ? {} : blank("")), text: value.slice(0, from) + first });
      return values.addItem(now, i + 1, ...rest.map((text, k) => blank(k === rest.length - 1 ? text + value.slice(to) : text)));
    });
    return true;
  };
  const more = (i: number): Items => {
    const item = items[i];
    return [
      ...(tasks
        ? []
        : [
            { label: "Status", icon: icon("choice"), more: () => statuses(i) },
            { label: item.link ? "Change the link…" : "Link…", icon: icon("link"), stays: true, run: () => setMenu({ ...menu!, is: "link" }) },
            { label: "Asks for an OK", icon: icon("ask"), on: item.ask === "ok", run: () => put(i, { ask: item.ask === "ok" ? undefined : "ok" }) },
          ]),
      null,
      ...(i ? [{ label: "Move up", icon: icon("up"), run: () => move(i, -1) }] : []),
      ...(i < items.length - 1 ? [{ label: "Move down", icon: icon("under"), run: () => move(i, 1) }] : []),
      { label: "Delete", icon: icon("trash"), bad: true, run: () => set((data) => values.dropItem(data, i)) },
    ];
  };
  const statuses = (i: number): Choice[] => {
    // Somebody else may put one above it while this is open.
    const key = lines.all[i];
    return ([["", "None"], ...STATUSES] as const).map(([status, label]) => ({
      label,
      on: wordsOf(items[i]?.status) === status,
      run: () => put(lines.at(key), { status: optional(status) }),
    }));
  };
  const open = (key: string, is: "more" | "status" | "link") => (by: HTMLElement) => setMenu(menu?.by === by ? null : { key, is, by });
  const about = menu ? lines.at(menu.key) : -1;
  return (
    <>
      <ul className={"or-list or-lines" + (tasks ? " or-tasks" : "")} ref={box}>
        {[...items, null].map((item, i) => {
          const key = item ? lines.all[i] : lines.next;
          const name = item ? wordsOf(item.text) || `Line ${i + 1}` : "A new line";
          const [below, beside_] = [wordsOf(item?.[under]), wordsOf(item?.[side])];
          const status = wordsOf(item?.status);
          return (
            <li key={key} data-done={item?.done === true || undefined} data-next={item ? undefined : ""} onFocus={() => setHere(key)}>
              {boxes ? (
                <input type="checkbox" aria-label={`${name}: done`} disabled={!item} checked={item?.done === true} onChange={(e) => put(i, { done: e.target.checked || (tasks ? false : undefined) })} />
              ) : (
                <button type="button" className="or-line-status" disabled={!item} title="Status" aria-label={`${name}: status`} aria-haspopup="menu" onMouseDown={stay} onClick={(e) => open(key, "status")(e.currentTarget)}>
                  {status ? <StatusBadge value={{ status, text: " " }} /> : <i />}
                </button>
              )}
              <div>
                <Words name={`line-${i}`} label={item ? `Line ${i + 1}` : "A new line"} hint={item ? "" : tasks ? "Something to do" : "A line"} value={wordsOf(item?.text)} set={(text) => type(i, text)} keys={keys(i)} paste={paste(i)} />
                {item && (below || here === key) && (
                  <small>
                    <Words label={`Note of line ${i + 1}`} hint="Note" value={below} set={(typed) => put(i, { [under]: typed }, `${under} ${i}`)} />
                  </small>
                )}
                {item?.ask === "ok" && <span className="or-decision">{item.ok === true ? "Approved" : item.ok === false ? "Declined" : "Asks for an OK"}</span>}
              </div>
              {item && (beside_ || here === key) && (
                <Words className="or-line-side" label={tasks ? `Who line ${i + 1} is for` : `Label of line ${i + 1}`} hint={tasks ? "who" : "label"} value={beside_} set={(typed) => put(i, { [side]: typed }, `${side} ${i}`)} />
              )}
              {item && !!item.link && <Tool icon="link" label={`Link of line ${i + 1}`} opens run={open(key, "link")} />}
              {item && (
                <button type="button" className="or-line-more" aria-label={`${name}: more`} aria-haspopup="menu" onMouseDown={stay} onClick={(e) => open(key, "more")(e.currentTarget)}>
                  <Icon name="more" size={15} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {!tasks && !ways?.without?.includes("boxes") && (
        <div className="or-sets">
          <Tick label="With boxes to tick" on={data.check === true} set={(on) => set((data) => values.withFields(data, { check: on || undefined }))} />
        </div>
      )}
      {menu && about >= 0 && menu.is !== "link" && (
        <Menu key={menu.key + menu.is} at={beside(menu.by)} by={menu.by} label={menu.is === "status" ? "Status" : "Line"} items={menu.is === "status" ? statuses(about) : more(about)} close={() => setMenu((now) => (now?.is === menu.is ? null : now))} />
      )}
      {menu && about >= 0 && menu.is === "link" && (
        <Popup at={beside(menu.by)} by={menu.by} label="Link" close={() => setMenu(null)}>
          <Field
            label="Address"
            hint="https://…"
            value={wordsOf(items[about].link)}
            done={(typed) => {
              setMenu(null);
              addressed(board, typed, (link) => put(about, { link }));
            }}
          />
        </Popup>
      )}
    </>
  );
}

/* ---------- a table ---------- */

const FORMATS = [["number", "A number"], ["percent", "A percentage"], ["currency", "Money"], ["date", "A day"], ["datetime", "A day and a time"]] as const;
const MONEY: readonly string[] = ["USD", "EUR", "GBP", "BRL", "MXN", "COP", "ARS", "CLP", "JPY", "INR"];
const KINDS: readonly (readonly [values.CellKind, string])[] = [["words", "Words or a number"], ...STATUSES, ["meter", "A bar, 0 to 100"]];
function Table({ board, panel, data, set, ways }: FormProps) {
  const [columns, rows] = [values.columnsOf(data), values.rowsOf(data)];
  const [cols, lines] = [useKeys(columns), useKeys(rows)];
  const by = values.sortedBy(data);
  // They're in the order that its reader has them in, and stay in it while somebody types.
  const kept = useRef<{ by: string; all: readonly string[] }>({ by: "", all: [] });
  const key = by ? `${cols.all[by.col]} ${by.down}` : "";
  if (kept.current.by !== key) {
    const all = rows.map((_, i) => i);
    if (by) all.sort((a, b) => compareCells(values.cellAt(data, a, by.col), values.cellAt(data, b, by.col)) * (by.down ? -1 : 1));
    kept.current = { by: key, all: all.map((i) => lines.all[i]) };
  } else kept.current.all = by ? values.inOrder(kept.current.all, lines.all) : lines.all;
  const shown = kept.current.all.slice(0, values.ROWS_MAX);
  const places = new Map(lines.all.map((key, i) => [key, i]));
  const i = (r: number) => places.get(shown[r]) ?? rows.length;
  const [here, setHere] = useState<{ row: string; col: string } | null>(null);
  // What a filter's value has in columns of its own is by itself. Otherwise they're the same for all of them.
  const { per } = values.shownOf(panel, board.params);
  const alone = per && Array.isArray(values.perOf(panel, per.filter, per.value)?.columns);
  const whole: FormProps["set"] = (make, join) => (alone ? set(make, join) : board.whole(panel.id, make, join));
  const put = (at: number) => set((data) => values.addRow(data, at));
  const cell = (r: number, c: number) => values.cellAt(data, i(r), c);
  const [r, c] = here ? [shown.indexOf(here.row), cols.at(here.col)] : [-1, -1];
  const filters = panelsIn(board.rows).filter(({ type, data }) => type === "filter" && data?.kind !== "time");
  const match = record(data.match) ? data.match : {};
  const format = (c: number) => values.formatOf(data, columns[c]);
  const shownAs = (c: number): Items => {
    const now = format(c);
    const pick = (label: string, to: Row | undefined, on: boolean, more?: Items): Items[number] => ({
      label,
      on,
      ...(more ? { more: () => more } : { run: () => whole((data) => values.withFormat(data, columns[c], to)) }),
    });
    const decimals = typeof now?.decimals === "number" ? { decimals: now.decimals } : {};
    const kept = wordsOf(now?.currency);
    const money = (kept && !MONEY.includes(kept) ? [kept, ...MONEY] : MONEY).map((currency) => pick(currency, { kind: "currency", currency, ...decimals }, kept === currency));
    const counts = ["number", "percent", "currency"].includes(String(now?.kind));
    return [
      pick("As written", undefined, !now),
      ...FORMATS.map(([kind, label]) => (kind === "currency" ? pick(label, undefined, now?.kind === kind, money) : pick(label, { kind, ...(kind.startsWith("date") ? {} : decimals) }, now?.kind === kind))),
      null,
      ...(counts ? [undefined, 0, 1, 2, 3].map((n) => pick(n === undefined ? "Decimals as they are" : `${n} decimal${n === 1 ? "" : "s"}`, { ...now, decimals: n } as Row, now?.decimals === n)) : []),
    ];
  };
  return (
    <>
      <Cells
        label={panel.title || "Table"}
        names={columns}
        rows={shown.map((_, r) => columns.map((_, c) => values.cellWords(cell(r, c))))}
        lines={{ ...lines, all: shown }}
        cols={cols}
        hint={(r, c) => (r < 0 ? `Column ${c + 1}` : r === rows.length && !c ? "Add a row" : "")}
        rename={(c, name) => whole((data) => values.nameColumn(data, c, name) ?? data, `name ${c}`)}
        reads={(r, c, typed) => {
          if (r < 0) return values.nameColumn(data, c, typed) && typed.slice(0, 80);
          const now = values.typedCell(typed, cell(r, c));
          return now === undefined ? undefined : values.cellWords(now);
        }}
        type={(r, c, typed) => {
          const at = i(r);
          set((data) => values.typeCell(data, at, c, typed) ?? data, `cell ${at} ${c}`);
        }}
        fill={(r, c, grid) => {
          // What's pasted goes down the rows as they're in the file.
          const at = r < 0 ? r : i(r);
          set((data) => values.fillTable(data, at, c, grid));
        }}
        drop={(r) => set((data) => values.dropRow(data, i(r)))}
        move={by ? undefined : (r, to) => set((data) => values.moveRow(data, r, r + to))}
        addColumn={() => whole((data) => values.addColumn(data, columns.length))}
        here={(r, c) => setHere({ row: shown[r] ?? lines.next, col: cols.all[c] })}
        sorted={by}
        full={rows.length >= values.ROWS_MAX}
        numeric={(c) => c > 0 && rows.length > 0 && rows.every((_, n) => ["", "number"].includes(numericKind(values.cellAt(data, n, c))))}
        look={(r, c) => {
          const has = cell(r, c);
          const is = values.kindOf(has);
          if (is === "meter") return <meter min={0} max={100} value={(has as { meter: number }).meter} />;
          return is === "words" ? null : <StatusBadge value={{ status: is, text: " " }} />;
        }}
        columnMenu={(c) => [
          { label: "Smallest first", icon: icon("up"), on: by?.col === c && !by.down, run: () => whole((data) => ({ ...data, sort: columns[c] })) },
          { label: "Largest first", icon: icon("under"), on: by?.col === c && by.down, run: () => whole((data) => ({ ...data, sort: `-${columns[c]}` })) },
          ...(by?.col === c ? [{ label: "As they're written", icon: icon("x"), on: false, run: () => whole((data) => values.withFields(data, { sort: undefined })) }] : []),
          null,
          { label: "Shown as", icon: icon("figure"), says: FORMATS.find(([kind]) => kind === format(c)?.kind)?.[1], more: () => shownAs(c) },
          null,
          { label: "Add one before", icon: icon("plus"), run: () => whole((data) => values.addColumn(data, c)) },
          { label: "Add one after", icon: icon("plus"), run: () => whole((data) => values.addColumn(data, c + 1)) },
          ...(c ? [{ label: "Move left", icon: icon("before"), run: () => whole((data) => values.moveColumn(data, c, c - 1)) }] : []),
          ...(c < columns.length - 1 ? [{ label: "Move right", icon: icon("after"), run: () => whole((data) => values.moveColumn(data, c, c + 1)) }] : []),
          null,
          ...(columns.length > 1 ? [{ label: "Delete the column", icon: icon("trash"), bad: true, run: () => whole((data) => values.dropColumn(data, c)) }] : []),
        ]}
        rowMenu={(r) => [
          ...(rows.length < values.ROWS_MAX
            ? [
                { label: "Add one above", icon: icon("plus"), run: () => put(i(r)) },
                { label: "Add one below", icon: icon("plus"), run: () => put(i(r + 1)) },
              ]
            : []),
          ...(!by && r ? [{ label: "Move up", icon: icon("up"), run: () => set((data) => values.moveRow(data, r, r - 1)) }] : []),
          ...(!by && r < rows.length - 1 ? [{ label: "Move down", icon: icon("under"), run: () => set((data) => values.moveRow(data, r, r + 1)) }] : []),
          null,
          { label: "Delete the row", icon: icon("trash"), bad: true, run: () => set((data) => values.dropRow(data, i(r))) },
        ]}
      />
      {rows.length > shown.length && <p className="or-asked">{`These are the first ${shown.length} of ${rows.length} rows. The others stay as they are.`}</p>}
      {
        <div className="or-sets">
          {r >= 0 && c >= 0 && (
            <Pick says label="This cell" value={values.kindOf(cell(r, c))} options={KINDS} set={(to) => set((data) => values.withCell(data, i(r), c, values.asKind(values.cellAt(data, i(r), c), to)))} />
          )}
          {filters.map(({ id, title }) => (
            <Pick
              key={id}
              says
              label={`${title || id} picks rows by`}
              value={wordsOf(match[id])}
              options={[["", "Nothing"], ["*", "Any column"], ...[...new Set(columns)].filter((name) => name && name !== "*").map((name) => [name, name] as const)]}
              set={(name) => whole((data) => values.withFields(data, { match: some(values.withFields(record(data.match) ? data.match : {}, { [id]: name })) }))}
            />
          ))}
          {!ways?.without?.includes("export") && <Tick label="Offer the rows as a file" on={panel.export === true} set={(on) => board.field(panel.id, "export", () => on || undefined)} />}
        </div>
      }
    </>
  );
}
const numericKind = (cell: unknown): string => {
  if (cell == null || cell === "") return "";
  return scalar(cell) && /^[\s$€£+−-]*[\d.,]+\s*[%kKmMbB]?$/.test(String(cell)) ? "number" : "words";
};

/* ---------- a chart ---------- */

export const CHARTS: readonly (readonly [values.ChartKind, string])[] = [
  ["line", "Line"], ["area", "Area"], ["bar", "Bars"], ["stacked", "Stacked bars"], ["combo", "Bars and lines"], ["scatter", "Dots"], ["bubble", "Bubbles"],
  ["pie", "Pie"], ["donut", "Donut"], ["funnel", "Funnel"], ["waterfall", "Waterfall"], ["histogram", "Histogram"], ["box", "Box plot"],
  ["heatmap", "Heatmap"], ["calendar", "Calendar"], ["radar", "Radar"], ["multiples", "Small charts"],
  ["treemap", "Treemap"], ["sunburst", "Sunburst"], ["sankey", "Flows"], ["gantt", "Plan"], ["states", "States over time"],
];
const kinds = (...all: values.ChartKind[]): ReadonlySet<unknown> => new Set(all);
// What each of them has a use for.
const WITH_GOAL = kinds("line", "area", "bar", "stacked", "combo", "scatter", "bubble", "waterfall", "box", "multiples");
const WITH_LIMITS = kinds("line", "area", "bar", "stacked", "combo", "scatter", "bubble", "heatmap", "calendar");
const WITH_MARKS = kinds("line", "area", "bar", "stacked", "combo");
const WITH_BEFORE = kinds("line", "area", "bar", "stacked", "combo", "radar", "multiples");
const WITH_TIMES = kinds("gantt", "states");
const goalOf = (data: PanelData): Row => (record(data.target) ? data.target : {});
const isCounted = (data: PanelData): boolean => data.kind === "histogram" && Array.isArray(data.edges);
function Chart(props: FormProps) {
  const { board, panel, data, set, ways } = props;
  const kind = values.chartKind(data);
  const form = charts.formOf(data);
  // Kinds are tried one after another: each is made of what was there before the first, so nothing's lost on the way.
  const tried = useRef<{ from: PanelData; to: PanelData }>(undefined);
  const become = (to: values.ChartKind) =>
    set((data) => {
      const from = tried.current && same(tried.current.to, data) ? tried.current.from : data;
      const now = charts.asChart(from, to);
      tried.current = { from, to: now };
      return now;
    });
  return (
    <>
      {shown(props)}
      <div className="or-sets">
        <Pick label="Kind of chart" value={kind ?? wordsOf(data.kind)} options={CHARTS} set={(to) => become(to as values.ChartKind)} />
        {kind && <Turns kind={kind} said={data} put={(fields, join) => set((data) => values.withFields(data, fields), join)} />}
      </div>
      {!kind ? (
        <Json label="Data" value={data} set={(now) => set(() => now as PanelData, "json")} whole />
      ) : form === "dots" ? (
        <Dots {...props} />
      ) : form === "numbers" ? (
        <Numbered {...props} />
      ) : (
        <Entries key={form} {...props} of={form} />
      )}
      {kind && <Around {...{ board, panel, data, set, ways, kind }} />}
    </>
  );
}
/** How a kind of chart is drawn, where there's more than one way to. */
function Turns({ kind, said, put }: { kind: values.ChartKind; said: Row; put: (fields: Row, join?: string) => void }) {
  const tick = (key: string, label: string) => <Tick label={label} on={said[key] === true} set={(on) => put({ [key]: on || undefined })} />;
  const whole = (lo: number, hi: number) => (n: number) => Math.max(lo, Math.min(hi, Math.round(n)));
  if (kind === "bar" || kind === "stacked") return tick("horizontal", "Across");
  if (kind === "area" || kind === "combo") return tick("stacked", "Stacked");
  if (kind === "histogram" && !Array.isArray(said.edges))
    return (
      <Setting label="About how many bars">
        <NumBox value={said.bins} to={whole(2, 50)} set={(bins) => put({ bins }, "bins")} />
      </Setting>
    );
  if (kind === "radar")
    return (
      <Setting label="Value at the edge">
        <NumBox value={said.max} to={(n) => (n > 0 ? n : 1)} set={(max) => put({ max }, "max")} />
      </Setting>
    );
  if (kind === "waterfall")
    return (
      <Setting label="Name of the total">
        <Box value={wordsOf(said.total)} hint="None" max={60} set={(total) => put({ total }, "total")} />
      </Setting>
    );
  return null;
}
/** What's around the drawing: units, a goal, and what's in the middle. */
function Around({ board, panel, data, set, ways, kind }: Pick<FormProps, "board" | "panel" | "data" | "set" | "ways"> & { kind: values.ChartKind }) {
  const field = (key: string, label: string, hint?: string) => (
    <Setting label={label}>
      <Box value={wordsOf(data[key])} hint={hint} set={(typed) => set((data) => values.withFields(data, { [key]: typed }), key)} />
    </Setting>
  );
  const goal = goalOf(data);
  const dots = values.isDots(kind);
  const middle = record(data.center) ? data.center : {};
  const center = (key: string, label: string, hint: string) => (
    <Setting label={label}>
      <Box
        value={wordsOf(middle[key])}
        hint={hint}
        set={(typed) => set((data) => values.withFields(data, { center: some(values.withFields(record(data.center) ? data.center : {}, { [key]: typed })) }), `center ${key}`)}
      />
    </Setting>
  );
  if (WITH_TIMES.has(kind)) return null;
  return (
    <div className="or-sets">
      {field("unit", dots ? "Unit up" : "Unit")}
      {dots && field("x_unit", "Unit across")}
      {kind === "bubble" && field("size_unit", "Unit of size")}
      {kind === "combo" && values.seriesOf(data).some(({ right }) => right === true) && field("right_unit", "Unit at the right")}
      {kind === "donut" && center("value", "In the middle", "Their sum")}
      {kind === "donut" && center("label", "under that", "")}
      {WITH_GOAL.has(kind) && (
        <Setting label="Goal">
          <NumBox value={goal.value} set={(value) => set((data) => values.withFields(data, { target: value === undefined ? undefined : { ...goalOf(data), value } }), "goal")} />
        </Setting>
      )}
      {WITH_GOAL.has(kind) && goal.value !== undefined && (
        <Setting label="called">
          <Box value={wordsOf(goal.label)} hint="Goal" set={(label) => set((data) => ({ ...data, target: values.withFields(goalOf(data), { label }) }), "goal's name")} />
        </Setting>
      )}
      {WITH_LIMITS.has(kind) && !ways?.without?.includes("limits") && <Limits board={board} panel={panel} />}
    </div>
  );
}
function Numbered({ panel, data, set: put }: FormProps) {
  const [marks, setMarks] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const kind = values.chartKind(data);
  const set: FormProps["set"] = (make, join) => put((data) => charts.fitted(make(data)), join);
  const [series, labels, n] = [values.seriesOf(data), values.labelsOf(data), values.lengthOf(data)];
  const says = (s: number, r: number) => {
    const all = series[s].values;
    return Array.isArray(all) ? wordsOf(all[r]) : "";
  };
  const rows = Array.from({ length: n }, (_, r) => [wordsOf(labels[r]), ...series.map((_, s) => says(s, r))]);
  const lines = useKeys(rows);
  const cols = useKeys(["", ...series.map(({ values: _, ...one }) => one)]);
  // Values that are to be counted have no labels.
  const from = kind === "histogram" ? 1 : 0;
  const marking = WITH_MARKS.has(kind) && data.horizontal !== true;
  const marked = marks === null || !marking ? -1 : lines.at(marks);
  const most = values.seriesMax(kind);
  const line = kind === "heatmap" ? "Row" : "Line";
  const turn = (s: number, key: string, label: string, name: string): Items[number] => ({
    label,
    icon: icon(name),
    on: series[s][key] === true,
    run: () => set((data) => values.withSeries(data, s, { [key]: values.seriesOf(data)[s][key] === true ? undefined : true })),
  });
  return (
    <div ref={box}>
      {kind === "histogram" && (
        <div className="or-sets">
          <Tick label="They're counted already" on={isCounted(data)} set={(on) => set((data) => values.withFields(data, { edges: on ? [] : undefined }))} />
          {isCounted(data) && (
            <Numbers
              label="Where each bar begins, and the last one ends"
              value={data.edges}
              set={(edges) => edges && put((data) => values.withFields(data, { edges }), "edges")}
              check={(edges) => edges.length === n + 1 && edges.every((edge, i) => edge !== null && (!i || edge > edges[i - 1]!))}
            />
          )}
        </div>
      )}
      <Cells
        label={`The numbers of ${panel.title || "the chart"}`}
        names={["", ...series.map(({ name }) => wordsOf(name))].slice(from)}
        rows={rows.map((row) => row.slice(from))}
        lines={lines}
        cols={{ all: cols.all.slice(from) }}
        hint={(r, c) => (r < 0 ? (c + from ? `${line} ${c + from}` : kind === "calendar" ? "Day" : "Labels") : r === n ? (c + from ? "0" : kind === "calendar" ? "2027-01-04" : "Label") : "")}
        rename={(c, name) => c + from && set((data) => values.withSeries(data, c + from - 1, { name }), `name ${c + from}`)}
        reads={(r, c, typed) => {
          if (r < 0 || (!(c + from) && kind !== "calendar")) return typed;
          if (!(c + from)) return charts.dayIn(typed);
          const number = values.numberIn(typed);
          return number === undefined ? undefined : wordsOf(number);
        }}
        type={(r, c, typed) =>
          set((data) => (c + from ? values.withValue(data, r, c + from - 1, values.numberIn(typed) ?? null) : values.withLabel(data, r, kind === "calendar" ? charts.dayIn(typed)! : typed)), `cell ${r} ${c + from}`)
        }
        fill={(r, c, grid) => set((data) => values.fillChart(data, r, c + from, grid))}
        drop={(r) => set((data) => charts.dropPoint(data, r))}
        move={(r, by) => set((data) => values.movePoint(data, r, r + by))}
        addColumn={series.length < most ? () => set((data) => values.addSeries(data, series.length)) : undefined}
        numeric={(c) => c + from > 0}
        full={n >= values.POINTS_MAX}
        look={(r, c) => (!(c + from) && r < n && marking && values.markerAt(data, labels[r]) ? <i className="or-marked" title={wordsOf(values.markerAt(data, labels[r])!.label)} /> : null)}
        columnMenu={(at) => {
          const c = at + from;
          if (!c) return undefined;
          const menu = [
            ...(kind === "combo" ? [turn(c - 1, "line", "Drawn as a line", "chart"), turn(c - 1, "right", "By a scale at the right", "after")] : []),
            ...(WITH_BEFORE.has(kind) ? [turn(c - 1, "before", "The period before", "rule")] : []),
            null,
            ...(c > 1 ? [{ label: "Move left", icon: icon("before"), run: () => set((data) => values.moveSeries(data, c - 1, c - 2)) }] : []),
            ...(c < series.length ? [{ label: "Move right", icon: icon("after"), run: () => set((data) => values.moveSeries(data, c - 1, c)) }] : []),
            ...(series.length > 1 ? [{ label: `Delete the ${line.toLowerCase()}`, icon: icon("trash"), bad: true, run: () => set((data) => values.dropSeries(data, c - 1)) }] : []),
          ];
          return menu.some(Boolean) ? menu : undefined;
        }}
        rowMenu={(r) => [
          ...(marking
            ? [
                { label: values.markerAt(data, labels[r]) ? "Change the mark…" : "Mark on the chart…", icon: icon("note"), stays: true, run: () => setMarks(lines.all[r]) },
                ...(values.markerAt(data, labels[r]) ? [{ label: "Take the mark off", icon: icon("x"), run: () => set((data) => values.withMarker(data, labels[r], undefined)) }] : []),
              ]
            : []),
          null,
          ...(n < values.POINTS_MAX
            ? [
                { label: "Add one above", icon: icon("plus"), run: () => set((data) => values.addPoint(data, r)) },
                { label: "Add one below", icon: icon("plus"), run: () => set((data) => values.addPoint(data, r + 1)) },
              ]
            : []),
          ...(r ? [{ label: "Move up", icon: icon("up"), run: () => set((data) => values.movePoint(data, r, r - 1)) }] : []),
          ...(r < n - 1 ? [{ label: "Move down", icon: icon("under"), run: () => set((data) => values.movePoint(data, r, r + 1)) }] : []),
          null,
          { label: "Delete the row", icon: icon("trash"), bad: true, run: () => set((data) => charts.dropPoint(data, r)) },
        ]}
      />
      {marked >= 0 && (
        <Popup at={() => box.current?.querySelector(`[name="cell-${marked}-0"]`)?.getBoundingClientRect()} label="What happened then" close={() => setMarks(null)}>
          <Field
            label="What happened then"
            value={wordsOf(values.markerAt(data, labels[marked])?.label)}
            done={(label) => {
              setMarks(null);
              set((data) => values.withMarker(data, labels[marked], label.trim()));
            }}
          />
        </Popup>
      )}
    </div>
  );
}
const DOTS: Readonly<Record<string, readonly [name: string, hint: string]>> = { "": ["Group", "Group"], x: ["Across", "0"], y: ["Up", "0"], size: ["Size", "0"], label: ["Label", ""] };
function Dots({ panel, data, set }: FormProps) {
  const points = values.pointsOf(data);
  const series = values.seriesOf(data);
  const lines = useKeys(points.map(({ point }) => point));
  const fields = values.dotFields(data);
  const number = (c: number) => ["x", "y", "size"].includes(fields[c]);
  return (
    <Cells
      label={`The dots of ${panel.title || "the chart"}`}
      names={fields.map((field) => DOTS[field][0])}
      rows={points.map(({ s, point }) => fields.map((field) => wordsOf(field ? point[field] : series[s].name)))}
      lines={lines}
      cols={{ all: fields }}
      hint={(r, c) => (r === points.length ? DOTS[fields[c]][1] : "")}
      reads={(_, c, typed) => {
        const value = values.typedDot(fields[c], typed);
        return value === undefined ? undefined : String(value);
      }}
      later={(c) => !c}
      type={(r, c, typed) => set((data) => (c ? values.withPoint(data, r, { [fields[c]]: values.typedDot(fields[c], typed) }) : values.regroup(data, r, typed)), `dot ${r} ${c}`)}
      fill={(r, c, grid) => set((data) => values.fillDots(data, Math.max(0, r), c, grid))}
      drop={(r) => set((data) => values.dropDot(data, r))}
      numeric={number}
      rowMenu={(r) => [{ label: "Delete the dot", icon: icon("trash"), bad: true, run: () => set((data) => values.dropDot(data, r)) }]}
    />
  );
}
/** Boxes, parts, flows and spans of time: a row each. */
function Entries({ panel, data, set, of }: FormProps & { of: charts.Entries }) {
  const all = charts.entriesOf(data, of);
  const columns = charts.columnsFor(data, of);
  const lines = useKeys(all);
  const [here, setHere] = useState("");
  const on = of === "spans" ? lines.all.indexOf(here) : -1;
  const n = all.length;
  const full = n >= charts.MOST[of];
  const status = (r: number) => STATUSES.find(([one]) => one === all[r]?.status)?.[0];
  return (
    <>
      <Cells
        label={`What's in ${panel.title || "the chart"}`}
        names={columns.map(({ name }) => name)}
        rows={all.map((_, r) => columns.map((column) => charts.saysOf(data, of, r, column)))}
        lines={lines}
        cols={{ all: columns.map(({ key }) => key) }}
        hint={(r, c) => (r === n ? columns[c].hint : columns[c].key === "end" ? "Goes on" : "")}
        reads={(r, c, typed) => {
          const value = charts.typedEntry(data, of, r, columns[c], typed);
          return value === undefined ? undefined : charts.saysOf(charts.withEntry(data, of, r, columns[c].key, value), of, r, columns[c]);
        }}
        type={(r, c, typed) =>
          set((data) => {
            const value = charts.typedEntry(data, of, r, columns[c], typed);
            return value === undefined ? data : charts.withEntry(data, of, r, columns[c].key, value);
          }, `entry ${r} ${c}`)
        }
        fill={(r, c, grid) => set((data) => charts.fillEntries(data, of, Math.max(0, r), c, grid))}
        drop={(r) => set((data) => charts.dropEntry(data, of, r))}
        move={(r, by) => set((data) => charts.moveEntry(data, of, r, r + by))}
        numeric={(c) => charts.isNumber(columns[c])}
        full={full}
        here={(r) => setHere(lines.all[r] ?? lines.next)}
        look={(r, c) => (!c && of === "spans" && status(r) ? <StatusBadge value={{ status: status(r)!, text: " " }} /> : null)}
        rowMenu={(r) => [
          ...(full
            ? []
            : [
                { label: "Add one above", icon: icon("plus"), run: () => set((data) => charts.addEntry(data, of, r)) },
                { label: "Add one below", icon: icon("plus"), run: () => set((data) => charts.addEntry(data, of, r + 1)) },
              ]),
          ...(r ? [{ label: "Move up", icon: icon("up"), run: () => set((data) => charts.moveEntry(data, of, r, r - 1)) }] : []),
          ...(r < n - 1 ? [{ label: "Move down", icon: icon("under"), run: () => set((data) => charts.moveEntry(data, of, r, r + 1)) }] : []),
          null,
          { label: "Delete the row", icon: icon("trash"), bad: true, run: () => set((data) => charts.dropEntry(data, of, r)) },
        ]}
      />
      {on >= 0 && (
        <div className="or-sets">
          <Pick says label="Status of this one" value={status(on) ?? ""} options={[["", "None"], ...STATUSES] as never} set={(now) => set((data) => charts.withEntry(data, of, on, "status", optional(now) ?? null))} />
        </div>
      )}
    </>
  );
}

/* ---------- a link ---------- */

function Link({ data, set }: FormProps) {
  const url = wordsOf(data.url);
  const domain = /^https?:\/\/([^/?#]+)/i.exec(url)?.[1];
  const field = (key: string) => (typed: string) => set((data) => values.withFields(data, { [key]: typed }), key);
  const typed = useTyped(url, values.addressIn, (typed) => set((data) => ({ ...data, url: values.addressIn(typed) }), "url"));
  const address = useField<HTMLInputElement>(typed.value, typed.type);
  return (
    <>
      <div className="or-link-card">
        {domain && <small>{domain}</small>}
        <strong>
          <Words label="Name" hint={domain ?? "Name"} value={wordsOf(data.title)} set={field("title")} />
        </strong>
        <span>
          <Words lines label="A line about the page" hint="A line about the page" value={wordsOf(data.text)} set={field("text")} />
        </span>
      </div>
      <div className="or-sets">
        <Setting label="Address">
          <input {...address} name="first" data-wide="" inputMode="url" autoCapitalize="off" spellCheck={false} aria-invalid={typed.bad || undefined} onBlur={typed.leave} />
        </Setting>
      </div>
    </>
  );
}

/* ---------- options ---------- */

interface SideProps {
  /** Which of the options it's of, and what that's called. */
  i: number;
  name: string;
  side: "pros" | "cons";
  data: PanelData;
  set: FormProps["set"];
  go: (name: string) => void;
}
const said = (data: PanelData, i: number, side: string): string[] => list(values.itemsOf(data)[i]?.[side]).map(wordsOf);
/** What's good about one, or bad, a line each. */
function Side({ i, name, side, data, set, go }: SideProps) {
  const all = said(data, i, side);
  const lines = useKeys(all);
  const next = useNext();
  const put = (make: (all: string[]) => string[], join?: string) =>
    set((data) => {
      const now = make(said(data, i, side));
      return values.withOption(data, i, { [side]: now.length ? now : undefined });
    }, join);
  return [...all, null].map((says, k) => (
    <div key={says === null ? lines.next : lines.all[k]} data-side={side} data-next={says === null ? "" : undefined}>
      <b>{side === "pros" ? "+" : "−"}</b>{" "}
      <Words
        name={`${side}-${i}-${k}`}
        label={`${side === "pros" ? "For" : "Against"} ${name || `option ${i + 1}`}, ${k + 1}`}
        hint={says === null ? (side === "pros" ? "A reason for" : "A reason against") : ""}
        value={says ?? ""}
        set={(typed) => {
          if (says === null) lines.took();
          put((all) => (k < all.length ? all.map((one, n) => (n === k ? typed : one)) : [...all, typed]), `${side} ${i} ${k}`);
        }}
        keys={(e) => {
          if (e.key === "Enter") {
            if (says === null) return true;
            if (k === all.length - 1) return did(go(`${side}-${i}-${k + 1}`));
            next(() => go(`${side}-${i}-${k + 1}`));
            put((all) => [...all.slice(0, k + 1), "", ...all.slice(k + 1)]);
            return true;
          }
          if (e.key !== "Backspace" || says !== "" || !atStart(e.currentTarget)) return false;
          next(() => go(`${side}-${i}-${Math.max(0, k - 1)}`));
          put((all) => all.filter((_, n) => n !== k));
          return true;
        }}
      />
    </div>
  ));
}
function Options({ board, data, set, files, host }: FormProps) {
  const box = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ key: string; by: HTMLElement } | null>(null);
  const next = useNext();
  const items = values.itemsOf(data);
  const lines = useKeys(list(data.items));
  const put = (i: number, fields: Row, join?: string) => set((data) => values.withOption(data, i, fields), join);
  const go = (name: string) => {
    const field = box.current?.querySelector(`[name="${name}"]`);
    if (field) caretAt(field);
  };
  const add = () => {
    next(() => go(`option-${items.length}`));
    set((data) => values.addItem(data, items.length, { name: "" }));
  };
  // It may be somewhere else by the time that the picture's there, or gone.
  const picture = (key: string) =>
    pickFile("image/*", (file) => {
      board.link.attach(file).then(
        (image) => (lines.at(key) < 0 ? board.link.say("That option isn't there any more.") : put(lines.at(key), { image })),
        (e: Error) => board.link.say(e.message),
      );
    });
  const about = menu ? lines.at(menu.key) : -1;
  return (
    <>
      <div className="or-options-grid" ref={box}>
        {items.map((item, i) => {
          const src = item.image ? asset(wordsOf(item.image), files, host) : undefined;
          const name = wordsOf(item.name);
          return (
            <div key={lines.all[i]} data-picked={item.pick === true || item.chosen === true}>
              {src && <img src={src} alt="" />}
              <Tick label="Recommended" on={item.pick === true} set={(on) => put(i, { pick: on || undefined })} />
              <strong>
                <Words name={`option-${i}`} label={`Option ${i + 1}`} hint={`Option ${i + 1}`} value={name} set={(name) => put(i, { name: name.slice(0, 120) }, `name ${i}`)} />
              </strong>
              <p>
                <Words lines label={`About option ${i + 1}`} hint="What that means" value={wordsOf(item.text)} set={(text) => put(i, { text }, `text ${i}`)} />
              </p>
              <Side side="pros" {...{ i, name, data, set, go }} />
              <Side side="cons" {...{ i, name, data, set, go }} />
              <button type="button" className="or-line-more" aria-label={`${name || `Option ${i + 1}`}: more`} aria-haspopup="menu" onClick={(e) => setMenu(menu?.key === lines.all[i] ? null : { key: lines.all[i], by: e.currentTarget })}>
                <Icon name="more" size={15} />
              </button>
            </div>
          );
        })}
        {items.length < 12 && (
          <button type="button" name="first" className="or-add-one" onClick={add}>
            <Icon name="plus" size={16} /> Add an option
          </button>
        )}
      </div>
      {menu && about >= 0 && (
        <Menu
          key={menu.key}
          at={beside(menu.by)}
          by={menu.by}
          label="Option"
          close={() => setMenu(null)}
          items={[
            ...(board.link.attaches ? [{ label: items[about].image ? "Another picture…" : "Picture…", icon: icon("picture"), run: () => picture(menu.key) }] : []),
            ...(items[about].image ? [{ label: "Take the picture out", icon: icon("x"), run: () => put(about, { image: undefined }) }] : []),
            null,
            ...(about ? [{ label: "Move earlier", icon: icon("before"), run: () => set((data) => values.moveItem(data, about, about - 1)) }] : []),
            ...(about < items.length - 1 ? [{ label: "Move later", icon: icon("after"), run: () => set((data) => values.moveItem(data, about, about + 1)) }] : []),
            { label: "Delete", icon: icon("trash"), bad: true, run: () => set((data) => values.dropItem(data, about)) },
          ]}
        />
      )}
    </>
  );
}

/* ---------- boxes and arrows ---------- */

const STATES = [["", "Plain"], ["on", "Going on"], ["done", "Done"], ["failed", "Failed"], ["off", "Off"]] as const;
function Diagram(props: FormProps) {
  const { data, set } = props;
  const box = useRef<HTMLDivElement>(null);
  const next = useNext();
  const [boxes, arrows] = [values.boxesOf(data), values.arrowsOf(data)];
  const [lines, ways] = [useKeys(boxes), useKeys(arrows)];
  const code = useField<HTMLTextAreaElement>(wordsOf(data.mermaid), (mermaid) => set((data) => ({ ...data, mermaid }), "mermaid"));
  const drawn = shown(props);
  if (typeof data.mermaid === "string")
    return (
      <>
        {drawn}
        <textarea {...code} className="or-code" name="first" aria-label="The diagram, in Mermaid" spellCheck={false} rows={Math.max(5, code.value.split("\n").length + 1)} />
      </>
    );
  const all = boxes.map((one, i) => [values.boxId(one), wordsOf(one.title) || `Box ${i + 1}`] as const);
  const add = () => {
    next(() => caretAt(box.current?.querySelector(`[name="box-${boxes.length}"]`)));
    set((data) => {
      const now = values.addBox(data);
      // On from the last one, as most are.
      const [last, made] = values.boxesOf(now).slice(-2).map(values.boxId);
      return made && now !== data ? values.addArrow(now, last, made) : now;
    });
  };
  const put = (i: number, fields: Row, join?: string) => set((data) => values.withBox(data, i, fields), join);
  const End = ({ i, end }: { i: number; end: "from" | "to" }) => {
    const ends = values.endsOf(data, i, end);
    return (
      <Pick
        label={`Arrow ${i + 1}: ${end}`}
        value={wordsOf(arrows[i][end])}
        options={all.filter(([id]) => ends.includes(id))}
        set={(box) => set((data) => values.withArrow(data, i, values.bent(values.arrowsOf(data)[i], end, box)))}
      />
    );
  };
  const free = arrows.length < 60 ? values.freeArrow(data) : undefined;
  return (
    <>
      {boxes.length > 0 && drawn}
      <div className="or-parts" ref={box}>
        {boxes.map((one, i) => (
          <div key={lines.all[i]}>
            <Box
              name={`box-${i}`}
              label={`Box ${i + 1}`}
              hint={`Box ${i + 1}`}
              value={wordsOf(one.title)}
              set={(title) => put(i, { title }, `box ${i}`)}
              keys={(e) => e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.nativeEvent.isComposing && add()}
            />
            <Box label={`Under box ${i + 1}`} hint="Second line" value={wordsOf(one.text)} set={(text) => put(i, { text }, `under ${i}`)} />
            <Pick label={`State of box ${i + 1}`} value={wordsOf(one.state) as ""} options={STATES as never} set={(state) => put(i, { state: optional(state) })} />
            <Tool icon="trash" label={`Delete ${all[i][1]}`} run={() => set((data) => values.dropBox(data, i))} />
          </div>
        ))}
        {arrows.map((one, i) => (
          <div key={`arrow ${ways.all[i]}`}>
            {End({ i, end: "from" })}
            <Icon name="after" size={15} />
            {End({ i, end: "to" })}
            <Box label={`Words on arrow ${i + 1}`} hint="Words" max={40} value={wordsOf(one.label)} set={(label) => set((data) => values.withArrow(data, i, { label }), `arrow ${i}`)} />
            <Tool icon="trash" label={`Delete arrow ${i + 1}`} run={() => set((data) => values.dropArrow(data, i))} />
          </div>
        ))}
        <div>
          {boxes.length < 30 && (
            <button type="button" name="first" className="or-add-one" onClick={add}>
              <Icon name="plus" size={16} /> Add a box
            </button>
          )}
          {free && (
            <button type="button" className="or-add-one" onClick={() => set((data) => values.addArrow(data, ...free))}>
              <Icon name="plus" size={16} /> Add an arrow
            </button>
          )}
          {!boxes.length && (
            <button type="button" className="or-add-one" onClick={() => set(() => ({ mermaid: "flowchart LR\n  A[First] --> B[Then]" }))}>
              Write it in Mermaid
            </button>
          )}
        </div>
      </div>
    </>
  );
}

/* ---------- a live block, and any other ---------- */

const PARTS = [["html", "HTML"], ["css", "CSS"], ["js", "JavaScript"], ["data", "Data"]] as const;
function Html(props: FormProps) {
  const { data, set } = props;
  const [part, setPart] = useState<(typeof PARTS)[number][0]>("html");
  return (
    <>
      {wordsOf(data.html) && shown(props)}
      <div className="or-sets">
        <Pick label="Code" value={part} options={PARTS} set={setPart} />
        <Setting label="Height">
          <NumBox value={data.height} hint="300" to={(n) => Math.max(40, Math.min(1600, n))} set={(height) => set((data) => values.withFields(data, { height }), "height")} />
        </Setting>
      </div>
      {part === "data" ? (
        <Json key="data" value={data.data} set={(now) => set((data) => values.withFields(data, { data: now }), "data")} label="Data" />
      ) : (
        <Later
          key={part}
          label={PARTS.find(([one]) => one === part)![1]}
          value={wordsOf(data[part])}
          set={(text) => set((data) => (part === "html" ? { ...data, html: text } : values.withFields(data, { [part]: text })), part)}
        />
      )}
    </>
  );
}
/** Text that takes a moment to draw: it goes in once nothing's been typed for a while. */
function Later({ label, value, set }: { label: string; value: string; set: (text: string) => void }) {
  // `of`: what it was typed in. That may have become something else since, and what's typed is so in that too.
  const [typed, type] = useState<{ text: string; of: string } | null>(null);
  const text = typed ? words(typed.of, typed.text, value) : value;
  const now = useRef({ text: "", typed: false, set });
  now.current = { text, typed: !!typed, set };
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const give = () => {
    clearTimeout(wait.current);
    if (now.current.typed) now.current.set(now.current.text);
    now.current.typed = false;
  };
  const keep = () => {
    give();
    type(null);
  };
  useLayoutEffect(() => give, []);
  useWaiting(() => {
    keep();
    return false;
  });
  const field = useField<HTMLTextAreaElement>(text, (text) => {
    type({ text, of: value });
    clearTimeout(wait.current);
    wait.current = setTimeout(keep, 600);
  });
  return <textarea {...field} className="or-code" name="first" aria-label={label} spellCheck={false} rows={Math.min(24, Math.max(6, text.split("\n").length + 1))} onBlur={keep} />;
}
export function Json({ label, value, set, whole, check }: {
  label: string;
  value: unknown;
  set: (now: unknown) => void;
  /** It has to be an object, and not nothing. */
  whole?: boolean;
  /** Why it can't be this. */
  check?: (now: unknown) => string | undefined;
}) {
  const said = useMemo(() => (value === undefined ? "" : JSON.stringify(value, null, 2)), [value]);
  // It's shown as it's typed, for as long as what's there is what it says, or what it said when that could be read last.
  const [typed, type] = useState<{ text: string; is: unknown; of: string } | null>(null);
  const read = (text: string): { value: unknown } | { error: string } => {
    if (!text.trim() && !whole) return { value: undefined };
    try {
      const now: unknown = JSON.parse(text);
      const error = whole && !record(now) ? "Write an object: { … }" : check?.(now);
      return error ? { error } : { value: now };
    } catch (e) {
      return { error: (e as Error).message };
    }
  };
  const [text, now] = useMemo(() => {
    if (!typed) return [said, null];
    const now = read(typed.text);
    if (same(typed.is, value)) return [typed.text, now];
    // It's something else by now. What can't be read yet is in that.
    if ("value" in now) return [said, null];
    const text = words(typed.of, typed.text, said);
    return [text, read(text)];
  }, [typed, value, said]);
  const error = now && "error" in now ? now.error : "";
  useWaiting(() => {
    if (error) type(null);
    return !!error;
  });
  const field = useField<HTMLTextAreaElement>(text, (text) => {
    const now = read(text);
    type("value" in now ? { text, is: now.value, of: JSON.stringify(now.value, null, 2) ?? "" } : { text, is: value, of: said });
    if ("value" in now) set(now.value);
  });
  return (
    <>
      <textarea {...field} className="or-code" name="first" aria-label={label} aria-invalid={!!error || undefined} spellCheck={false} rows={Math.min(24, Math.max(6, text.split("\n").length + 1))} />
      {error && <p role="alert">{error}</p>}
    </>
  );
}

/* ---------- a filter ---------- */

const PERIODS = ["15m", "1h", "4h", "12h", "24h", "2d", "7d", "30d", "90d"];
function Filter({ board, panel, data, set, ways }: FormProps) {
  const begins = !ways?.without?.includes("begins");
  const box = useRef<HTMLDivElement>(null);
  const next = useNext();
  const all = list(data.values).map(wordsOf);
  const lines = useKeys(all);
  const put = (make: (all: readonly unknown[]) => unknown[]) => set((data) => ({ ...data, values: make(list(data.values)) }));
  const go = (k: number) => caretAt(box.current?.querySelector(`[name="value-${k}"]`));
  const { params, datasets } = headIn(board.rows);
  const now = record(params) ? params[panel.id] : undefined;
  const first = list(now).length ? list(now).map(wordsOf).join(", ") : wordsOf(now);
  const shown = choicesOf(panel, { datasets: record(datasets) ? (datasets as Grid["datasets"]) : {}, panels: panelsIn(board.rows) });
  const missing = all.filter((says) => says && !shown.values.includes(says));
  if (data.kind === "search")
    return (
      <div className="or-sets">
        <Setting label="Hint in the empty box">
          <Box wide value={wordsOf(data.hint)} hint={panel.title || panel.id} max={80} name="first" set={(hint) => set((data) => values.withFields(data, { hint }), "hint")} />
        </Setting>
      </div>
    );
  if (data.kind === "time") {
    // One that isn't among those here stays where it is.
    const after = (one: string) => (value: unknown) => PERIODS.indexOf(String(value)) > PERIODS.indexOf(one);
    const tick = (one: string) => (on: boolean) =>
      put((all) => {
        const at = all.findIndex(after(one));
        return on ? [...all.slice(0, at < 0 ? all.length : at), one, ...(at < 0 ? [] : all.slice(at))] : all.filter((value) => value !== one);
      });
    return (
      <div className="or-sets">
        {PERIODS.map((one) => (
          <Tick key={one} label={one} on={all.includes(one)} set={tick(one)} />
        ))}
        {begins && <Pick says label="Begins with" value={first} options={all.map((one) => [one, one] as const)} set={(value) => board.do(begin(board.rows, panel.id, value))} />}
      </div>
    );
  }
  return (
    <>
      <div className="or-values" ref={box}>
        {[...all, null].map((says, k) => (
          <span key={says === null ? lines.next : lines.all[k]} data-next={says === null ? "" : undefined}>
            <Words
              name={`value-${k}`}
              label={says === null ? "A new choice" : `Choice ${k + 1}`}
              hint={says === null ? "Add a choice" : ""}
              value={says ?? ""}
              set={(typed) => {
                if (says === null) lines.took();
                board.change((rows) => withChoice(rows, panel.id, k, typed.slice(0, 80)), `${panel.id} value ${k}`);
              }}
              paste={(e) => {
                const pasted = values.linesIn(e.clipboardData.getData("text/plain")).map((line) => line.slice(0, 80));
                if (pasted.length < 2) return false;
                next(() => go(k + pasted.length));
                put((all) => [...all.slice(0, k), ...pasted, ...all.slice(k + 1)].slice(0, Math.max(60, all.length)));
                return true;
              }}
              keys={(e) => {
                if (e.key === "Enter") return did(go(k + 1));
                if (e.key === "ArrowLeft" && atStart(e.currentTarget) && k) return did(go(k - 1));
                if (e.key === "ArrowRight" && atEnd(e.currentTarget)) return did(go(k + 1));
                if (e.key !== "Backspace" || says === null || says) return false;
                next(() => go(Math.max(0, k - 1)));
                put((all) => all.filter((_, n) => n !== k));
                return true;
              }}
            />
            {says !== null && (
              <button type="button" aria-label={`Take out ${says}`} onClick={() => put((all) => all.filter((_, n) => n !== k))}>
                <Icon name="x" size={13} />
              </button>
            )}
          </span>
        ))}
      </div>
      <div className="or-sets">
        {shown.all !== undefined && (
          <Setting label="For all of them">
            <Box value={wordsOf(data.all)} hint="All" set={(typed) => set((data) => values.withFields(data, { all: typed.slice(0, 60) }), "all")} />
          </Setting>
        )}
        {begins && (
          <Pick
            says
            label="Begins with"
            value={first}
            options={[["", shown.all ?? "None of them"], ...shown.values.filter(Boolean).map((one) => [one, one] as const)]}
            set={(value) => board.do(begin(board.rows, panel.id, !value ? null : shown.multiple ? [value] : value))}
          />
        )}
        <Tick label="Several values at once" on={data.multiple === true} set={(on) => board.do(several(board.rows, panel.id, on))} />
      </div>
      {data.multiple === true && !shown.multiple && <p className="or-asked">One at a time: a query here takes no more.</p>}
      {missing.length > 0 && <p className="or-asked">{`Not shown: a query here doesn't take ${missing.join(", ")}.`}</p>}
    </>
  );
}

/* ---------- what it asks the app ---------- */

/** Words that there have to be some of: with none, what was there stays. */
function Said({ value, set, max, ...rest }: { value: string; set: (typed: string) => void; max: number; label: string; name?: string; wide?: boolean }) {
  const typed = useTyped(value, (typed) => (typed.trim() ? typed : undefined), set);
  const field = useField<HTMLInputElement>(typed.value, typed.type);
  return <input {...field} name={rest.name} aria-label={rest.label} data-wide={rest.wide || undefined} maxLength={max} onBlur={typed.leave} />;
}
/** The questions that a panel asks the app that it's in: when it's clicked, and by the buttons under it. */
export function Asks({ board, panel, data }: Pick<FormProps, "board" | "panel" | "data">) {
  const clicks = panel.type === "table" || panel.type === "chart";
  const buttons = list(panel.buttons).filter(record);
  const lines = useKeys(buttons);
  if (!clicks && !buttons.length) return null;
  const put = (make: (all: Row[]) => Row[], join?: string) =>
    board.field(panel.id, "buttons", (was) => {
      const now = make(list(was).filter(record));
      return now.length ? now : undefined;
    }, join);
  const field = (i: number, key: string) => (typed: string) => put((all) => all.map((one, k) => (k === i ? { ...one, [key]: typed } : one)), `button ${i} ${key}`);
  const names = panel.type === "chart" ? charts.clickedOf(panel.data?.kind ?? panel.shape?.kind) : values.columnsOf(data).filter((name) => name && !/[{}]/.test(name)).slice(0, 6);
  return (
    <>
      {clicks && (
        <div className="or-sets or-asks">
          <Setting label={panel.type === "table" ? "A click on a row asks" : "A click on a mark asks"}>
            <Box wide value={wordsOf(panel.ask)} hint={names.length ? `Tell me more about {${names[0]}}` : "Nothing"} max={500} set={(typed) => board.field(panel.id, "ask", () => typed || undefined, "ask")} />
          </Setting>
          {!!panel.ask && names.length > 0 && <span className="or-asked">{`${names.map((name) => `{${name}}`).join(", ")}: what was clicked.`}</span>}
        </div>
      )}
      {buttons.length > 0 && (
        <div className="or-parts or-asks">
          {buttons.map((one, i) => (
            <div key={lines.all[i]}>
              <Said name={`button-${i}`} label={`Button ${i + 1}`} max={60} value={wordsOf(one.label)} set={field(i, "label")} />
              <Said wide label={`What button ${i + 1} asks`} max={500} value={wordsOf(one.ask)} set={field(i, "ask")} />
              <Tool icon="trash" label={`Delete button ${i + 1}`} run={() => put((all) => all.filter((_, k) => k !== i))} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/* ---------- what a query fills ---------- */

const REDUCES = [["", "As usual"], ["last", "The last one"], ["avg", "Their average"], ["sum", "Their sum"], ["max", "The highest"], ["min", "The lowest"]] as const;
/** Its numbers are asked for each time somebody looks. What can be changed is how they're shown. */
export function Asked({ board, panel, body, ways }: Pick<FormProps, "board" | "panel" | "ways"> & { body: (panel: Panel) => ReactNode }) {
  const shape = panel.shape ?? {};
  const put = (fields: Row, join?: string) => board.field(panel.id, "shape", (was) => some(values.withFields((was as Row) ?? {}, fields)), join);
  const { datasets } = headIn(board.rows);
  const dataset = panel.dataset && record(datasets) ? datasets[panel.dataset] : undefined;
  const source = record(dataset) ? dataset.source : panel.query;
  const text = record(source) ? wordsOf(source.text) : "";
  const { type } = panel;
  const kind = values.chartKind(shape);
  return (
    <>
      {body(panel)}
      <div className="or-sets">
        {type === "chart" && <Pick label="Kind of chart" value={kind ?? wordsOf(shape.kind)} options={CHARTS.filter(([one]) => one === kind || charts.formOf({ kind: one }) === "numbers")} set={(kind) => put({ kind })} />}
        {type === "chart" && kind && <Turns kind={kind} said={shape} put={put} />}
        {type === "metric" && <Pick says label="From several" value={wordsOf(shape.reduce) as ""} options={REDUCES as never} set={(reduce) => put({ reduce: optional(reduce) })} />}
        {(type === "metric" || type === "chart") && (
          <Setting label="Unit">
            <Box value={wordsOf(shape.unit)} set={(unit) => put({ unit }, "unit")} />
          </Setting>
        )}
        {type === "metric" && (
          <>
            <Setting label="Decimals">
              <NumBox value={shape.decimals} to={(n) => Math.max(0, Math.min(10, Math.round(n)))} set={(decimals) => put({ decimals }, "decimals")} />
            </Setting>
            <Pick says label="Good when it goes" value={wordsOf(shape.good) as ""} options={WAYS as never} set={(good) => put({ good: optional(good) })} />
            <Tick label="Line under the number" on={shape.spark !== false} set={(on) => put({ spark: on })} />
          </>
        )}
        {(type === "metric" || (type === "chart" && WITH_LIMITS.has(kind))) && <Limits board={board} panel={panel} />}
        {type === "table" && !ways?.without?.includes("export") && <Tick label="Offer the rows as a file" on={panel.export === true} set={(on) => board.field(panel.id, "export", () => on || undefined)} />}
      </div>
      <p className="or-asked">
        {`Filled by ${record(dataset) && dataset.title ? `“${wordsOf(dataset.title)}”` : "a query"}${record(source) && source.source ? `, from ${wordsOf(source.source)}` : ""}, each time somebody looks.`}
        {text && <code>{text}</code>}
      </p>
    </>
  );
}

export const FORMS: Readonly<Record<string, ComponentType<FormProps>>> = {
  note: Note,
  doc: Note,
  metric: Metric,
  list: Lines,
  tasks: Lines,
  table: Table,
  chart: Chart,
  link: Link,
  options: Options,
  diagram: Diagram,
  html: Html,
  filter: Filter,
};

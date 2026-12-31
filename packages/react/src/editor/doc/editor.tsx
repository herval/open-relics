// The editor of a doc: its blocks as its reader has them, to type in, with a bar over them, and its tabs.

import { useState } from "react";
import { Designed } from "../../designed.js";
import { settingsOf } from "../../doc.js";
import { keyOf } from "../keys.js";
import { Live } from "../live.js";
import { difference, isObj, type Row, type RowChanges } from "../rows.js";
import { useField, useKept } from "../view/field.js";
import { useLink, useOthers, type ViewProps } from "../view/link.js";
import { beside, Field, Icon, keys, Menu, Popup, Said, stay, Tool, type Choice } from "../view/ui.js";
import { isHidden, shapeOf } from "./edits.js";
import { AddMenu, Looks, SHAPES, Turner, useSelected } from "./menus.js";
import { Paper } from "./paper.js";
import { Editing } from "./state.js";

/* ---------- what the doc's settings say ---------- */

const settingsIn = (ed: Editing): Row => {
  const row = ed.link.live.rows.get("doc.json");
  return isObj(row) ? row : {};
};
function set(ed: Editing, make: (was: Row) => Row, more: RowChanges = {}): void {
  const was = settingsIn(ed);
  const now = make(was);
  const there = ed.link.live.rows.has("doc.json");
  ed.link.live.edit({ ...more, "doc.json": there ? { set: difference(was, now) } : { put: now } });
}
const without = (row: Row, key: string, value: unknown): Row => {
  const { [key]: _, ...rest } = row;
  return value === undefined || value === "" ? rest : { ...row, [key]: value };
};

/* ---------- its tabs ---------- */

interface Tab {
  id: string;
  name: string;
}
function Tabs({ ed, items }: { ed: Editing; items: readonly Tab[] }) {
  const [names, setNames] = useState<{ path: string; by: HTMLElement } | null>(null);
  const open = ed.open?.is === "tab" ? ed.open : null;
  if (items.length < 2 && !names) return null;
  const there = (path: string) => ed.link.live.rows.has(path);
  const list = () => (settingsIn(ed).tabs as Row[] | undefined) ?? [];
  const at = (path: string) => list().findIndex(({ file }) => file === path);
  const move = (path: string, by: number) => () => {
    const tabs = [...list()];
    const [one] = tabs.splice(at(path), 1);
    tabs.splice(at(path) + by, 0, one);
    set(ed, (was) => ({ ...was, tabs }));
  };
  const menu = (path: string): (Choice | null)[] => [
    { label: "Rename…", icon: <Icon name="pen" />, run: () => setNames({ path, by: open!.by as HTMLElement }) },
    ...(at(path) > 0 ? [{ label: "Move left", icon: <Icon name="before" />, run: move(path, -1) }] : []),
    ...(at(path) >= 0 && at(path) < list().length - 1 ? [{ label: "Move right", icon: <Icon name="after" />, run: move(path, 1) }] : []),
    ...(at(path) >= 0
      ? [{
          label: "Delete the tab",
          icon: <Icon name="trash" />,
          bad: true,
          run: () => {
            const next = items[Math.max(0, items.findIndex(({ id }) => id === path) - 1)].id;
            set(ed, (was) => without(was, "tabs", list().length > 1 ? list().filter(({ file }) => file !== path) : undefined), there(path) ? { [path]: null } : {});
            ed.go(next);
          },
        }]
      : []),
  ];
  return (
    <div className="or-tabs" role="tablist" aria-label="Tabs">
      {items.map(({ id, name }) => (
        <span key={id} data-on={id === ed.path || undefined}>
          <button type="button" role="tab" aria-selected={id === ed.path} disabled={!there(id)} title={there(id) ? undefined : `Missing ${id}`} onClick={() => ed.go(id)}>
            {name}
          </button>
          {!ed.still && (id === ed.path || !there(id)) && (
            <button type="button" className="or-tab-more" aria-label={`${name}: more`} aria-haspopup="menu" onClick={(e) => ed.over(open ? null : { is: "tab", path: id, by: e.currentTarget })}>
              <Icon name="down" size={14} />
            </button>
          )}
        </span>
      ))}
      {!ed.still && <Tool icon="plus" label="Add a tab" opens on={names?.path === ""} run={(by) => setNames({ path: "", by })} />}
      {open && <Menu at={beside(open.by)} by={open.by} label="Tab" items={menu(open.path)} close={() => ed.over(null)} />}
      {names && (
        <Popup at={beside(names.by)} by={names.by} label="Name" close={() => setNames(null)}>
          <Field
            label="The tab's name"
            value={items.find(({ id }) => id === names.path)?.name ?? ""}
            button={names.path ? "Rename" : "Add"}
            done={(typed) => {
              const title = typed.trim().slice(0, 200);
              setNames(null);
              if (!title) return;
              if (names.path === "doc.md") set(ed, (was) => ({ ...was, title }));
              else if (names.path) set(ed, (was) => ({ ...was, tabs: list().map((tab) => (tab.file === names.path ? { ...tab, title } : tab)) }));
              else addTab(ed, title);
            }}
          />
        </Popup>
      )}
    </div>
  );
}
function addTab(ed: Editing, title: string): void {
  const { rows } = ed.link.live;
  const tabs = (settingsIn(ed).tabs as Row[] | undefined) ?? [];
  if (tabs.length >= 100) return ed.link.say("A doc has 100 tabs at most.");
  const plain = title.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "tab";
  const taken = (id: string) => rows.has(`tabs/${id}.md`) || tabs.some((tab) => tab.id === id || tab.file === `tabs/${id}.md`);
  let id = plain;
  for (let n = 2; taken(id); n++) id = `${plain}-${n}`;
  const file = `tabs/${id}.md`;
  set(ed, (was) => ({ ...was, tabs: [...tabs, { id, title, file }] }), { [file]: { put: `# ${title.replace(/([\\`*_[\]<>$@])/g, "\\$1")}\n` } });
  ed.go(file);
}

/* ---------- the bar ---------- */

const FONTS: readonly [string | undefined, string][] = [[undefined, "Plain letters"], ["serif", "Serif letters"], ["mono", "Letters of one width"]];
const WIDTHS: readonly [string | undefined, string][] = [[undefined, "A column to read"], ["wide", "Wide"], ["full", "As wide as the window"]];
function Bar({ ed, raw, setRaw, more }: { ed: Editing; raw: boolean; setRaw: (on: boolean) => void; more: (by: HTMLElement) => void }) {
  useSelected(ed);
  const [adds, setAdds] = useState<{ id: number; by: HTMLElement } | null>(null);
  const [tab, setTab] = useState<HTMLElement | null>(null);
  const { live } = ed.link;
  const { open } = ed;
  const range = raw ? undefined : ed.range();
  const here = range && ed.block(range[0].id);
  const shape = here && ed.typesIn(here) ? SHAPES.find((one) => one.shape === shapeOf(here)) : undefined;
  const looks = isObj(settingsIn(ed).look) ? (settingsIn(ed).look as Row) : {};
  const choose = (key: "font" | "width", all: typeof FONTS): Choice[] =>
    all.map(([value, label]) => ({ label, on: looks[key] === value, run: () => set(ed, (was) => without(was, "look", Object.keys(without(looks, key, value)).length ? without(looks, key, value) : undefined)) }));
  const last = () => ed.doc.blocks.filter((block) => !isHidden(block)).at(-1)!.id;
  return (
    <div className="or-bar" role="toolbar" aria-label="Doc" onMouseDown={stay}>
      <span className="or-ui-group">
        <Tool icon="undo" label={`Undo (${keys("Mod+Z")})`} off={!live.undoes} run={() => ed.undo()} />
        <Tool icon="redo" label={`Redo (${keys("Mod+Shift+Z")})`} off={!live.redoes} run={() => ed.redo()} />
      </span>
      {!raw && (
        <>
          <span className="or-ui-group">
            <Tool icon="plus" label="Add a block" opens on={!!adds} run={(by) => setAdds(adds ? null : { id: here?.id ?? last(), by })} />
            <Turner ed={ed} off={!shape} label={shape?.label ?? (here ? "Block" : "Text")} />
            <Tool icon="more" label="More" opens on={open?.is === "block" && !!open.by?.closest(".or-bar")} off={!here} run={more} />
          </span>
          <span className="or-touch">
            <Looks ed={ed} />
          </span>
        </>
      )}
      <span className="or-ui-group or-end">
        {!Array.isArray(settingsIn(ed).tabs) && <Tool icon="tab" label="Add a tab" opens on={!!tab} run={setTab} />}
        <Tool icon="look" label="Letters and width" opens on={open?.is === "look"} run={(by) => ed.over(open?.is === "look" ? null : { is: "look", by })} />
        <Tool icon="guide" label="What agents should know" opens on={open?.is === "guide"} run={(by) => ed.over(open?.is === "guide" ? null : { is: "guide", by })} />
        <Tool icon="source" label="Markdown" on={raw} run={() => setRaw(!raw)} />
      </span>
      {adds && <AddMenu ed={ed} id={adds.id} by={adds.by} close={() => setAdds(null)} />}
      {tab && (
        <Popup at={beside(tab)} by={tab} label="Name" close={() => setTab(null)}>
          <Field
            label="The tab's name"
            value=""
            button="Add"
            done={(typed) => {
              setTab(null);
              if (typed.trim()) addTab(ed, typed.trim().slice(0, 200));
            }}
          />
        </Popup>
      )}
      {open?.is === "look" && (
        <Menu at={beside(open.by)} by={open.by} label="Letters and width" items={[...choose("font", FONTS), null, ...choose("width", WIDTHS)]} close={() => ed.over(null)} />
      )}
      {open?.is === "guide" && <Guide ed={ed} by={open.by} />}
    </div>
  );
}
function Guide({ ed, by }: { ed: Editing; by: Element }) {
  const { guide } = settingsIn(ed);
  const kept = useKept(typeof guide === "string" ? guide : "", (typed) => set(ed, (row) => without(row, "guide", typed.trim() && typed)));
  const field = useField<HTMLTextAreaElement>(kept.text, kept.type);
  const close = () => {
    kept.leave();
    ed.over(null);
  };
  return (
    <Popup at={beside(by)} by={by} label="What agents should know" close={close} className="or-ui-guide">
      <label>
        What agents should know when they change this doc
        <textarea {...field} autoFocus rows={7} maxLength={20000} placeholder="Keep the steps in order, and the dates as they are." />
      </label>
      <button type="button" className="or-ui-go" onClick={close}>
        Done
      </button>
    </Popup>
  );
}

/* ---------- its Markdown ---------- */

// A field ends all its lines in one way. Those that nobody touched in it end as they did, and new ones as the first does.
function withEnds(was: string, typed: string): string {
  if (!was.includes("\r")) return typed;
  const ends = was.match(/\r\n?|\n/g) ?? [];
  const [olds, now] = [was.split(/\r\n?|\n/), typed.split("\n")];
  const most = Math.min(olds.length, now.length);
  let start = 0;
  while (start < most && olds[start] === now[start]) start++;
  const by = olds.length - now.length;
  return now.map((line, i) => (i < now.length - 1 ? line + ((i < start ? ends[i] : ends[i + by]) ?? ends[0]) : line)).join("");
}
function Raw({ ed }: { ed: Editing }) {
  const { path, doc, link } = ed;
  const field = useField<HTMLTextAreaElement>(doc.text.replace(/\r\n?/g, "\n"), (typed) =>
    link.live.edit({ [path]: { put: withEnds(ed.doc.text, typed) } }, `markdown ${path}`),
  );
  return <textarea {...field} className="or-markdown" aria-label="Markdown" autoFocus spellCheck={false} rows={Math.max(12, field.value.split("\n").length + 2)} />;
}

/* ---------- the doc ---------- */

const written = (path: string) => /\.md$/i.test(path) || path === "doc.json";
export default function DocEditor({ session, host, look: { edit }, doc: ways }: ViewProps) {
  const link = useLink(session, (of) => new Live(of));
  const [ed] = useState(() => new Editing(link, host?.breaks, ways));
  ed.still = !edit;
  const [raw, setRaw] = useState(false);
  const others = useOthers(link.files, written);
  const { open } = ed;

  let options: ReturnType<typeof settingsOf>;
  try {
    options = settingsOf(settingsIn(ed), String(link.live.rows.get("doc.md") ?? ""));
  } catch {
    return <p role="alert">Cannot open doc.json.</p>;
  }
  const { items, look } = options;

  // From a button of the editor too, but not from a field, which has its own.
  function keyed(e: React.KeyboardEvent) {
    if ((e.target as Element).closest("input,textarea,select,article") || !(e.metaKey || e.ctrlKey) || e.altKey) return;
    if (keyOf(e.nativeEvent) !== "z") return;
    e.preventDefault();
    if (e.shiftKey) ed.redo();
    else ed.undo();
    ed.focus();
  }
  const { bare } = ways ?? {};
  const own = (value: unknown) => (!bare && typeof value === "string" ? value : undefined);
  return (
    <section onKeyDown={keyed}>
      {edit && !bare && (
        <Bar
          ed={ed}
          raw={raw}
          setRaw={(on) => {
            ed.open = null;
            if (!on) ed.resume();
            setRaw(on);
          }}
          more={(by) => {
            const [here] = ed.selected();
            if (here) ed.over(open?.is === "block" ? null : { is: "block", id: here.id, by });
          }}
        />
      )}
      {!bare && <Tabs ed={ed} items={items} />}
      {raw && edit && !bare ? (
        <Raw key={ed.path} ed={ed} />
      ) : (
        <Designed files={others} host={host}>
          <div
            className="or-doc"
            data-bare={bare || undefined}
            data-still={ed.still || undefined}
            data-width={own(look.width)}
            data-font={own(look.font)}
          >
            <Paper key={ed.path} ed={ed} files={others} host={host} label={items.find(({ id }) => id === ed.path)?.name ?? "Doc"} ways={ways} />
          </div>
        </Designed>
      )}
      <Said said={link.said} />
    </section>
  );
}

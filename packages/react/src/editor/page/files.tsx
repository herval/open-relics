// A page's files, as text to change, and beside them the page as its readers have it.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { readDashboard } from "../../data.js";
import { natural } from "../../paths.js";
import type { Files, Host } from "../../registry.js";
import { ROWS } from "../form.js";
import { LOST } from "../live.js";
import { isObj, type RowChanges } from "../rows.js";
import type { Link } from "../view/link.js";
import { beside, Field, Icon, Popup, Tool } from "../view/ui.js";
import { weaves } from "../weave.js";
import { Code } from "./code.js";
import { badName, blank } from "./edits.js";
import { textIn } from "./words.js";

const manifest = (text: string): void => {
  if (!isObj(JSON.parse(text))) throw new Error("start with { and end with }.");
};
/**
 * Those that a host goes by have to be right: what's typed waits until it is. Without its manifest, a package has every
 * right that one can have.
 */
const CHECKS: Readonly<Record<string, (text: string) => unknown>> = {
  "dashboard.json": readDashboard,
  "relic.json": manifest,
  "agentbook.json": manifest,
};
const wrongIn = (link: Link, path: string, text: string): string | undefined => {
  try {
    if (Object.hasOwn(CHECKS, path)) CHECKS[path](text);
    else link.check(path, text);
    return undefined;
  } catch (e) {
    return (e as Error).message;
  }
};
interface Hold {
  text: string;
  /** What the file was as that was typed in it. */
  of: string;
}
export interface Held {
  /** What a file says, or what's typed in it and waits. */
  text(path: string): string;
  /** Why that waits. */
  wrong(path: string): string | undefined;
  type(path: string, text: string, join: string): void;
}
/** What's typed in a file and waits until it's right. It's here for as long as the editor is, and undone as any change is. */
export function useHeld(link: Link): Held {
  const [held, set] = useState<ReadonlyMap<string, Hold>>(new Map());
  const wrong = (path: string, text: string) => wrongIn(link, path, text);
  const hold = (path: string, one?: Hold) =>
    set((held) => {
      const all = new Map(held);
      if (one) all.set(path, one);
      else all.delete(path);
      return all;
    });
  // Others changed the file: what they did goes in it, which may make it right.
  useLayoutEffect(() => {
    for (const [path, { of, text }] of held) {
      const now = textIn(link, path);
      if (now === of) continue;
      const both = weaves(path)(of, text, now, () => link.say(LOST));
      if (wrong(path, both) !== undefined) hold(path, { of: now, text: both });
      else {
        hold(path);
        link.live.edit({ [path]: { put: both } });
      }
    }
  });
  useEffect(() => {
    if (!held.size) return;
    link.holds(Object.fromEntries([...held].map(([path, { text }]) => [path, wrong(path, text) ?? ""])));
    return () => link.holds({});
  }, [held]);
  return {
    text: (path) => held.get(path)?.text ?? textIn(link, path),
    wrong: (path) => (held.has(path) ? wrong(path, held.get(path)!.text) : undefined),
    type(path, text, join) {
      const was = held.get(path);
      const to = wrong(path, text) === undefined ? undefined : { of: textIn(link, path), text };
      if (!was && !to) return void link.live.edit({ [path]: { put: text } }, join);
      const aside = { path, back: () => hold(path, was), on: () => hold(path, to) };
      if (link.live.edit(to ? {} : { [path]: { put: text } }, to ? `held ${join}` : join, { aside })) hold(path, to);
    },
  };
}
/** What it was a moment ago, while it goes on changing: a page isn't drawn anew at each letter. */
function useCalm<T>(value: T, ms: number): T {
  const [calm, set] = useState(value);
  useEffect(() => {
    if (value === calm) return;
    const timer = setTimeout(() => set(value), ms);
    return () => clearTimeout(timer);
  }, [value, calm, ms]);
  return calm;
}
/** How far to move so that one between start and end is in sight between from and to: its start first. */
const toSee = (from: number, to: number, start: number, end: number) =>
  start < from ? start - from : end > to ? Math.min(end - to, start - from) : 0;

export function Texts({ link, held, host, texts, file, stays, pick, turns, without = (path) => ({ [path]: null }), children }: {
  link: Link;
  held: Held;
  host?: Host;
  /** Those that can be changed, by path. */
  texts: readonly string[];
  /** The one that is, or none. */
  file?: string;
  /** Those that there have to be. */
  stays: readonly string[];
  pick: (path: string) => void;
  turns: number;
  /** What takes one out. */
  without?: (path: string) => RowChanges;
  /** What's beside them. Null: nothing. */
  children: ((files: Files) => ReactNode) | null;
}) {
  const [adds, setAdds] = useState<HTMLElement | null>(null);
  const [bad, setBad] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const { live, files } = link;
  const calm = useCalm(files, 500);
  // The names may take more than there's room for, beside each other or below: the one that's open is in sight.
  useLayoutEffect(() => {
    const names = list.current;
    const on = names?.querySelector("[data-on]");
    if (!names || !on) return;
    const [all, one] = [names.getBoundingClientRect(), on.getBoundingClientRect()];
    names.scrollBy(toSee(all.left, all.right, one.left, one.right), toSee(all.top, all.bottom, one.top, one.bottom));
  }, [file]);
  const named = Object.keys(files).filter((path) => path !== ROWS && !link.kindOf(path));
  // One that was text and is taken out has no address, whatever the app's list says still.
  const more = (host?.paths ?? []).filter((path) => !Object.hasOwn(files, path) && host?.assetUrl?.(path));
  const others = [...new Set([...named, ...more])].sort(natural);
  const says = file === undefined ? undefined : held.wrong(file);
  const add = (typed: string) => {
    const path = typed.trim().replace(/^(?:\.?\/)+/, "");
    const no = badName(path, [...Object.keys(files), ...others], (path) => link.kindOf(path) === "text");
    if (no) return setBad(no);
    setAdds(null);
    if (live.edit({ [path]: { put: blank(path) } })) pick(path);
  };
  return (
    <div className="or-files">
      <div ref={list} className="or-names" role="group" aria-label="Files">
        {texts.map((path) => (
          <span key={path} data-on={path === file || undefined} data-held={held.wrong(path) && ""}>
            <button
              type="button"
              aria-pressed={path === file}
              title={held.wrong(path) ? `${path}: what's typed there isn't kept yet` : path}
              onClick={() => pick(path)}
            >
              {path}
            </button>
            {path === file && !stays.includes(path) && (
              <Tool
                icon="trash"
                label={`Delete ${path}`}
                run={() => {
                  if (live.edit(without(path))) link.say(`Deleted ${path}.`);
                }}
              />
            )}
          </span>
        ))}
        {others.map((path) => (
          <span key={path} title={path} data-off>
            {path}
          </span>
        ))}
        <button type="button" className="or-ui-tool or-add" aria-haspopup="dialog" aria-expanded={!!adds} onClick={(e) => (setBad(""), setAdds(e.currentTarget))}>
          <Icon name="plus" size={16} /> Add a file
        </button>
      </div>
      {adds && (
        <Popup at={beside(adds)} by={adds} label="A new file" close={() => setAdds(null)}>
          <Field label="Name" hint="about.html, css/site.css" value="" button="Add" done={add}>
            {bad && <p role="alert">{bad}</p>}
          </Field>
        </Popup>
      )}
      <div className="or-type">
        {file === undefined ? (
          <p className="or-none">There's no file here to change yet.</p>
        ) : (
          <Code
            key={file}
            path={file}
            text={held.text(file)}
            turns={turns}
            bad={!!says}
            set={(text, join) => held.type(file, text, join)}
          />
        )}
        {says && (
          <p className="or-wrong" role="status">
            Not kept yet: {says}
          </p>
        )}
      </div>
      {children && <div className="or-shown">{children(calm)}</div>}
    </div>
  );
}

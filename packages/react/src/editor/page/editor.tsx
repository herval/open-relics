// The editor of a page: its words, typed where they are on a still copy of it, its files, and the page as its readers have
// it. A dashboard that draws itself is one too, and any package is but for the words (all.tsx).

import { useLayoutEffect, useRef, useState } from "react";
import { natural } from "../../paths.js";
import type { Files } from "../../registry.js";
import { keyOf } from "../keys.js";
import { Live } from "../live.js";
import { useLink, type Link, type ViewProps } from "../view/link.js";
import { beside, Icon, keys, Menu, Said, stay, Tool } from "../view/ui.js";
import { drawnIn, isPage } from "./edits.js";
import { Texts, useHeld } from "./files.js";
import type { Still } from "./still.js";
import { textIn, Words } from "./words.js";

const HOME = "index.html";
type Mode = "words" | "files" | "page";
const MODES: readonly [Mode, string, string][] = [
  ["words", "Edit", "Type in the page"],
  ["files", "Files", "Change the files"],
  ["page", "Preview", "See what readers see"],
];

export default function PageEditor({ session, ...rest }: ViewProps) {
  return <Pages {...rest} link={useLink(session, (of) => new Live(of))} />;
}
/** `home`: for one that has only files, the one that it starts with, which there has to be. */
export function Pages({ link, host, look, at, read, preview, home }: Omit<ViewProps, "session"> & { link: Link; home?: string }) {
  const { live } = link;
  const first = home ?? HOME;
  const texts = [...live.rows].flatMap(([path, row]) => (typeof row === "string" ? [path] : []));
  texts.sort((a, b) => Number(b === first) - Number(a === first) || natural(a, b));
  const pages = texts.filter(isPage);
  const there = at && texts.includes(at) ? at : undefined;
  const [mode, setMode] = useState<Mode>(() => {
    if (home !== undefined || (there && !isPage(there))) return "files";
    return drawnIn(textIn(link, there ?? HOME)) === "all" ? "files" : "words";
  });
  const [wants, open] = useState({ page: there && isPage(there) ? there : HOME, file: there ?? first, here: false });
  const [turns, setTurns] = useState(0);
  const [list, setList] = useState<HTMLElement | null>(null);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const still = useRef<Still>(null);
  const held = useHeld(link);
  // One may be gone by somebody else's hand.
  const page = pages.includes(wants.page) ? wants.page : HOME;
  const file = [wants.file, page, first].find((path) => texts.includes(path)) ?? texts[0];

  const pick = (path: string) => open({ page: isPage(path) ? path : page, file: path, here: true });
  const go = (to: Mode) => {
    still.current?.end();
    if (to === "files" && mode === "words") pick(page);
    setMode(to);
  };
  const went = useRef(at);
  useLayoutEffect(() => {
    if (went.current === at) return;
    went.current = at;
    if (!there) return;
    if (!isPage(there)) go("files");
    pick(there);
  });
  // The files say where somebody is in any package: a slide is one too.
  const seen = preview === undefined ? read : preview && ((files: Files) => preview(files, home === undefined ? page : (file ?? "")));
  const modes = MODES.filter(([name]) => (name === "words" ? home === undefined : name === "files" || seen));
  const drawn = mode === "words" ? drawnIn(textIn(link, page)) : undefined;
  const step = (which: "undo" | "redo") => {
    still.current?.turned();
    const path = live[which]().find((path) => live.rows.has(path));
    setTurns(turns + 1);
    if (path) pick(path);
  };
  const key = (e: KeyboardEvent): void => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const key = keyOf(e);
    // There's nothing to save, and it isn't the app's page that somebody means.
    if (!/^[zys]$/.test(key)) return;
    e.preventDefault();
    if (key !== "s") step(key === "y" || e.shiftKey ? "redo" : "undo");
  };
  return (
    <div className="or-site" onKeyDown={(e) => (e.target as Element).closest(".or-ui-pop") || key(e.nativeEvent)}>
      <div className="or-bar" role="toolbar" aria-label="Tools" onMouseDown={stay}>
        <div className="or-ui-group">
          <Tool icon="undo" label={`Undo (${keys("Mod+Z")})`} off={!live.undoes} run={() => step("undo")} />
          <Tool icon="redo" label={`Redo (${keys("Mod+Shift+Z")})`} off={!live.redoes} run={() => step("redo")} />
        </div>
        {mode === "words" && pages.length > 1 && (
          <button type="button" className="or-ui-tool or-ui-turn" aria-haspopup="menu" aria-expanded={!!list} onClick={(e) => setList(list ? null : e.currentTarget)}>
            <span>{page}</span> <Icon name="down" size={14} />
          </button>
        )}
        <div ref={setTools} className="or-ui-group" />
        <div className="or-ui-group or-end" role="group" aria-label="What to change">
          {modes.length > 1 && modes.map(([name, label, title]) => (
            <button key={name} type="button" className="or-ui-tool" aria-pressed={mode === name} title={title} onClick={() => go(name)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {list && (
        <Menu
          at={beside(list)}
          by={list}
          label="Pages"
          close={(back) => {
            setList(null);
            if (back) list.focus();
          }}
          items={pages.map((path) => ({ label: path, on: path === page, run: () => pick(path) }))}
        />
      )}
      {mode === "words" && (
        <Words key={page} still={still} link={link} host={host} look={look} path={page} go={pick} keyed={key} tools={tools} title="Page" takes={wants.here}>
          {drawn && (
            <p className="or-by-scripts">
              {drawn === "all" ? "Scripts put the words there. " : "What scripts draw isn't here. "}
              {(drawn === "all" || seen) && (
                <button type="button" className="or-text-link" onClick={() => go(drawn === "all" ? "files" : "page")}>
                  {drawn === "all" ? "Change them in the files" : "See the preview"}
                </button>
              )}
            </p>
          )}
        </Words>
      )}
      {mode === "files" && (
        <Texts link={link} held={held} host={host} texts={texts} file={file} stays={[HOME, first]} pick={pick} turns={turns}>
          {seen}
        </Texts>
      )}
      {mode === "page" && <div className="or-shown">{seen?.(link.files)}</div>}
      <Said said={link.said} />
    </div>
  );
}

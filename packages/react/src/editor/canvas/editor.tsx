// The editor of a canvas: its screens and notes where they are, to be moved, named and made larger; each screen alone, to
// type in it as in any page; its files; and the canvas as its readers have it.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Canvas } from "../../canvas.js";
import { natural } from "../../paths.js";
import type { Files, Host } from "../../registry.js";
import { composes, keyOf } from "../keys.js";
import { drawnIn, isPage } from "../page/edits.js";
import { Texts, useHeld } from "../page/files.js";
import type { Still } from "../page/still.js";
import { textIn, Words } from "../page/words.js";
import { useLink, useOthers, type ViewProps } from "../view/link.js";
import { keys, Said, stay, Tool } from "../view/ui.js";
import { Board } from "./board.js";
import { boardAt, MARKER, modelOf, textsIn } from "./codec.js";
import * as edits from "./edits.js";
import { Stage } from "./stage.js";
import { Store } from "./store.js";
import { Alone, Turn } from "./tools.js";

const HOME = "index.html";
type Mode = "canvas" | "files" | "page";
const MODES: readonly [Mode, string, string][] = [
  ["canvas", "Edit", "Change screens and notes"],
  ["files", "Files", "Change the files"],
  ["page", "Preview", "See what readers see"],
];

export default function CanvasEditor({ session, host, look, at, preview }: ViewProps) {
  const link = useLink(session, (of) => new Store(of));
  const [board] = useState(() => new Board(link));
  const { live } = link;
  const [mode, setMode] = useState<Mode>("canvas");
  const [wants, setWants] = useState(at ?? HOME);
  const [turns, setTurns] = useState(0);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const still = useRef<Still>(null);
  const held = useHeld(link);
  const others = useOthers(link.files, (path) => path === MARKER);

  const texts = textsIn(live.rows);
  texts.sort((a, b) => Number(b === HOME) - Number(a === HOME) || natural(a, b));
  const { screens } = board.model;
  // One may be gone by somebody else's hand.
  const screen = screens.find(({ id }) => id === board.open && typeof live.rows.get(id) === "string");
  const file = texts.includes(wants) ? wants : (screen?.id ?? texts[0]);
  const alone = mode === "canvas" && screen;
  const gone = board.open !== null && !screen;
  useEffect(() => {
    if (gone) board.go(null);
  }, [board, gone]);
  // Where the app says: a screen, alone, or another of its files.
  const went = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (went.current === at) return;
    went.current = at;
    if (!at) return;
    if (screens.some(({ id }) => id === at)) {
      still.current?.end();
      setMode("canvas");
      board.go(at);
    } else if (texts.includes(at)) toFile(at);
  });
  const pick = (path: string) => {
    setWants(path);
    if (board.open !== null && board.open !== path && screens.some(({ id }) => id === path)) board.go(path);
  };
  const toFile = (path: string) => {
    still.current?.end();
    board.leave();
    setWants(path);
    setMode("files");
  };
  const go = (to: Mode) => {
    // The files of what's looked at.
    const [one] = board.picks;
    if (to === "files" && mode === "canvas") return toFile(screen?.id ?? (board.picks.length === 1 ? one.screen?.id : undefined) ?? wants);
    still.current?.end();
    board.leave();
    board.ask(null);
    setMode(to);
  };
  const step = (which: "undo" | "redo") => {
    still.current?.turned();
    const path = board.step(which).find((path) => typeof live.rows.get(path) === "string");
    setTurns(turns + 1);
    if (path) setWants(path);
  };
  const key = (e: KeyboardEvent): void => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || composes(e)) return;
    const key = keyOf(e);
    // There's nothing to save, and it isn't the app's page that somebody means.
    if (!/^[zys]$/.test(key)) return;
    const which = key === "y" || e.shiftKey ? "redo" : "undo";
    if (key !== "s" && e.target instanceof HTMLTextAreaElement && board.steps(which, e.target.value)) return;
    e.preventDefault();
    if (key !== "s") step(which);
  };
  const drawn = alone ? drawnIn(textIn(link, screen.id)) : undefined;
  // `file`: the screen that somebody is at.
  const seen = (files: Files, file: string | null) =>
    preview ? preview(files, file ?? "") : <Seen key={file} board={board} files={files} host={host} file={file} />;
  const modes = preview === null ? MODES.filter(([name]) => name !== "page") : MODES;
  return (
    <div className="or-site or-canvas-editor" onKeyDown={(e) => (e.target as Element).closest(".or-ui-pop") || key(e.nativeEvent)}>
      <div className="or-bar" role="toolbar" aria-label="Tools" onMouseDown={stay}>
        <div className="or-ui-group">
          <Tool icon="undo" label={`Undo (${keys("Mod+Z")})`} off={!live.undoes} run={() => step("undo")} />
          <Tool icon="redo" label={`Redo (${keys("Mod+Shift+Z")})`} off={!live.redoes} run={() => step("redo")} />
        </div>
        {mode === "canvas" && <div className="or-ui-group or-turns">{alone ? <Alone board={board} /> : <Turn board={board} />}</div>}
        <div ref={setTools} className="or-ui-group" />
        <div className="or-ui-group or-end" role="group" aria-label="What to change">
          {modes.map(([name, label, title]) => (
            <button key={name} type="button" className="or-ui-tool" aria-pressed={mode === name} title={title} onClick={() => go(name)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {mode === "canvas" && !alone && <Stage board={board} files={others} host={host} toFile={toFile} />}
      {alone && (
        <>
          {drawn && (
            <p className="or-by-scripts">
              {drawn === "all" ? "Scripts put the words there. " : "What scripts draw isn't here. "}
              {(drawn === "all" || preview !== null) && (
                <button type="button" className="or-text-link" onClick={() => go(drawn === "all" ? "files" : "page")}>
                  {drawn === "all" ? "Change them in the file" : "See the preview"}
                </button>
              )}
            </p>
          )}
          <Fitted w={screen.w} h={screen.h} fill={screen.fill} radius={screen.radius}>
            {(style) => (
              <Words
                key={screen.id}
                still={still}
                link={link}
                host={host}
                look={look}
                path={screen.id}
                go={(path) => (screens.some(({ id }) => id === path) ? board.go(path) : toFile(path))}
                keyed={key}
                leave={() => board.go(null)}
                tools={tools}
                title={screen.name}
                style={style}
                takes
              />
            )}
          </Fitted>
        </>
      )}
      {mode === "files" && (
        <Texts
          link={link}
          held={held}
          host={host}
          texts={texts}
          file={file}
          stays={[HOME]}
          pick={pick}
          turns={turns}
          // A screen goes with its file.
          without={(path) => (live.rows.has(boardAt(path)) ? edits.removed(live.rows, [boardAt(path)]) : { [path]: null })}
        >
          {preview === null ? null : (files) => seen(files, isPage(file) ? file : board.open)}
        </Texts>
      )}
      {mode === "page" && (
        <div className="or-shown">{seen(link.files, board.open)}</div>
      )}
      <Said said={link.said} />
    </div>
  );
}
/** As its readers have it, but that it starts with the screen that somebody was at. */
function Seen({ board, files, host, file }: { board: Board; files: Files; host?: Host; file: string | null }) {
  const model = modelOf(board.rows);
  const at = model.screens.find(({ id }) => id === file);
  return <Canvas model={at ? { ...model, first: at.page, focus: at.id } : { ...model, first: board.page }} files={files} host={host} beside />;
}
// No smaller than this, unless that's how wide it has to be.
const SMALL = 0.6;
/** A screen as large as it says, or smaller where there's no room for that. */
function Fitted({ w, h, fill, radius, children }: { w: number; h: number; fill: boolean; radius: number; children: (style?: React.CSSProperties) => React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current!;
    const seen = new ResizeObserver(measure);
    function measure() {
      const { width, height } = el.getBoundingClientRect();
      setRoom((was) => (was.w === width && was.h === height ? was : { w: width, h: height }));
    }
    measure();
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const across = Math.min(1, room.w / w);
  const k = Math.max(0.5, Math.min(across, Math.max(SMALL, room.h / h)));
  return (
    <div ref={box} className="or-alone" data-fill={fill || undefined}>
      <div style={fill ? undefined : { width: w * k, height: h * k }}>
        {children(fill ? undefined : { width: w, height: h, borderRadius: radius, transform: `scale(${k})` })}
      </div>
    </div>
  );
}

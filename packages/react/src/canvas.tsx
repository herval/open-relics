import { useEffect, useRef, useState, type CSSProperties } from "react";
import { record, uniqueIds } from "./data.js";
import { asset, color, jsonObject, number, resolvePath, text } from "./files.js";
import { StaticHtml } from "./page.js";
import { defineReader, type Files, type Host } from "./registry.js";
import { Fit, Picker, Viewport, place, type Box } from "./viewport.js";

export type Screen = Box & { id: string; page: string; name: string; fill: boolean; radius: number; frameless: boolean };
export type Annotation = Box & { id: string; page: string; kind: string; data: Record<string, unknown>; size: number };
export type CanvasModel = ReturnType<typeof canvasOf>;
export const SIZES: Readonly<Record<string, number>> = { s: 14, m: 18, l: 24, xl: 36, xxl: 56 };
// How large one is that doesn't say.
const [TITLE, WORDS] = [72, 18];
// About how wide a letter is in most faces, for its size: a slim one, one that fills a square, a broad one, a tall one, and
// any other.
const WIDE: readonly (readonly [RegExp, number])[] = [
  [/[\sijl.,:;!|'’`()[\]]/, 0.28],
  [/[frtI"“”*/\\+-]/, 0.4],
  [/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\p{Extended_Pictographic}\u3000-\u303f\uff00-\uff60]/u, 1],
  [/[mwMW@%&—…→]/, 0.88],
  [/[\p{Lu}\p{Nd}$#?]/u, 0.66],
];
const wide = (words: string) =>
  words.length > 400 ? words.length * 0.55 : [...words].reduce((sum, letter) => sum + (WIDE.find(([of]) => of.test(letter))?.[1] ?? 0.57), 0);
// What's around the words of a sticky note, on both sides, and how far apart its lines are (readers.css).
const [EDGES, LINE] = [32, 1.25];
const title = (path: string) =>
  path
    .split("/")
    .pop()!
    .replace(/\.html?$/i, "")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (s) => s.toUpperCase());

// Further out than a browser can show anything, and larger.
const FAR = 10_000_000;
const near = (at: number) => Math.max(-FAR, Math.min(FAR, at));
/** How large something is that says so: a size of nothing, or of less, is none. */
const sized = (value: unknown, otherwise: number) => Math.min(FAR, number(value) > 0 ? number(value) : otherwise);

export const readCanvas = (source: string) => canvasOf(jsonObject(source));
/** `named`: its notes by what they're called, the lowest first, where that isn't what `raw` says. */
export function canvasOf(raw: Record<string, unknown>, named?: readonly (readonly [string, unknown])[]) {
  const launch = record(raw.launch) ? raw.launch : {};
  const pages = (Array.isArray(raw.pages) ? raw.pages : [])
    .filter(record)
    .map((p, i) => ({ id: text(p.id), name: text(p.name, "Page " + (i + 1)) }));
  if (!pages.length) pages.push({ id: "p1", name: "Page 1" });
  uniqueIds(pages);
  function page(id: unknown) {
    return pages.find((p) => p.id === id)?.id ?? pages[0].id;
  }
  const boards = new Map<string, unknown>();
  if (record(raw.boards)) {
    const order = Array.isArray(raw.order) ? raw.order : ([] as unknown[]);
    for (const name of [...order, ...Object.keys(raw.boards)]) {
      if (typeof name === "string" && Object.hasOwn(raw.boards, name)) boards.set(name, raw.boards[name]);
    }
  } else if (Array.isArray(raw.artboards)) {
    for (const entry of raw.artboards) {
      if (!record(entry) || typeof entry.file !== "string" || boards.has(entry.file)) throw Error("Invalid artboard.");
      boards.set(entry.file, entry);
    }
  } else throw Error("Missing screens.");
  const cursors = new Map<string, number>();
  const screens: Screen[] = [];
  for (const [id, b] of boards) {
    if (!record(b) || resolvePath(id) !== id) throw Error("Invalid screen.");
    const group = page(b.page);
    const x = near(number(b.x, cursors.get(group) ?? 0)),
      w = near(number(b.w, 1280)),
      h = near(number(b.h, 800));
    if (w <= 0 || h <= 0) throw Error("Invalid screen dimensions.");
    screens.push({
      id,
      name: text(b.title, title(id)),
      x,
      y: near(number(b.y)),
      w,
      h,
      page: group,
      fill: b.expand === "fill",
      radius: number(b.radius, 2),
      frameless: b.frameless === true,
    });
    cursors.set(group, x + w + 80);
  }
  const all = record(raw.notes) ? raw.notes : Array.isArray(raw.annotations) ? raw.annotations : [];
  const notes = named ?? Object.entries<unknown>(all);
  const annotations: Annotation[] = [];
  for (const [id, n] of notes) {
    if (!record(n)) continue;
    const kind = text(n.kind, "sticky");
    const said = text(n.size);
    const title = kind === "title1";
    const size = sized(n.size, Object.hasOwn(SIZES, said) ? SIZES[said] : title ? TITLE : WORDS);
    // A title is one line, and smaller where there's no room for that.
    const long = Math.max(0.28, title ? wide(text(n.text)) : 0) * size;
    const w = sized(n.w, title ? Math.min(sized(n.maxW, Infinity), long) : 220);
    const across = Math.max(size, w - EDGES) / size;
    const lines = title ? 1 : text(n.text).split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(wide(line) / across)), 0);
    annotations.push({
      id,
      data: n,
      page: page(n.page),
      kind,
      x: near(number(n.x)),
      y: near(number(n.y)),
      w,
      h: sized(n.h, title ? size * 1.35 : Math.max(120, EDGES + lines * size * LINE)),
      size: title ? Math.min(size, (size * w) / long) : size,
    });
  }
  const first = page(launch.page);
  const focus =
    launch.view === "focused"
      ? (screens.find((s) => s.id === launch.file) ?? screens.find((s) => s.page === first))
      : undefined;
  return {
    raw,
    title: text(raw.title, "Canvas"),
    screens,
    pages,
    annotations,
    first: focus?.page ?? first,
    focus: focus?.id,
  };
}

export const looksOf = ({ data, kind, size, h }: Annotation): CSSProperties => ({
  // As tall as its words take, and at least as it says, or as the app does.
  ...(kind === "sticky" && { height: "auto", minHeight: number(data.h) > 0 ? h : `var(--or-note-height, ${h}px)` }),
  background: color(data.fill, kind === "sticky" ? "#fff1ab" : "transparent"),
  color: color(data.color, "#233037", true),
  fontSize: size,
  fontWeight: data.bold || kind === "title1" ? 650 : 400,
  fontStyle: data.italic ? "italic" : undefined,
});
export function Inside({ note, files, host }: { note: Annotation; files: Files; host?: Host }) {
  const { data, kind } = note;
  const src = kind === "image" ? asset(text(data.src), files, host) : undefined;
  return src ? <img alt={text(data.alt)} src={src} /> : <>{text(data.text)}</>;
}
function Note(props: { note: Annotation; files: Files; host?: Host }) {
  const { note } = props;
  return (
    <div data-note={note.kind} className="or-annotation" style={{ ...place(note), ...looksOf(note) }}>
      <Inside {...props} />
    </div>
  );
}

/** A screen as it's shown: in a frame that the host has for it, or drawn here. */
export function ScreenView({
  screen,
  files,
  host,
  navigate,
  preview,
}: {
  screen: Pick<Screen, "id" | "name">;
  files: Files;
  host?: Host;
  navigate: (path: string) => void;
  /** It's only looked at. */
  preview?: boolean;
}) {
  if (!Object.hasOwn(files, screen.id)) return <p role="alert">Missing {screen.id}.</p>;
  const frame = host?.renderFrame?.({ kind: "canvas", files, path: screen.id, title: screen.name, navigate });
  if (frame !== undefined) return <>{frame}</>;
  return <StaticHtml files={files} host={host} path={screen.id} navigate={preview ? undefined : navigate} />;
}

export function Canvas({ model, files, host, beside }: {
  model: CanvasModel;
  files: Files;
  host?: Host;
  /** Something else has the keyboard, and keeps it. */
  beside?: boolean;
}) {
  const [page, setPage] = useState(model.first);
  const [focus, setFocus] = useState(model.focus);
  const screens = model.screens.filter((b) => b.page === page);
  const notes = model.annotations.filter((n) => n.page === page);
  const at = screens.findIndex((s) => s.id === focus);
  const active = screens[at];
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!beside) stage.current?.focus({ preventScroll: true });
  }, [active?.id, beside]);
  function navigate(path: string) {
    const next = model.screens.find((s) => s.id === path);
    if (next) {
      setPage(next.page);
      setFocus(path);
    }
  }
  const display = (screen: Screen, preview?: boolean) => (
    <ScreenView screen={screen} files={files} host={host} navigate={navigate} preview={preview} />
  );
  return (
    <section
      className="or-reader or-canvas"
      aria-label={model.title}
      onKeyDown={(e) => {
        if (e.defaultPrevented || !active) return;
        if (e.key === "Escape") setFocus(undefined);
        else if (e.key === "ArrowRight" && screens[at + 1]) navigate(screens[at + 1].id);
        else if (e.key === "ArrowLeft" && screens[at - 1]) navigate(screens[at - 1].id);
        else return;
        e.preventDefault();
      }}
    >
      {active ? (
        <div key={active.id}>
          <div className="or-tools">
            <button type="button" onClick={() => setFocus(undefined)}>
              Overview
            </button>
            <button
              type="button"
              aria-label="Previous screen"
              title="Previous screen"
              disabled={!at}
              onClick={() => navigate(screens[at - 1].id)}
            >
              ←
            </button>
            <strong aria-live="polite">{active.name}</strong>
            <button
              type="button"
              aria-label="Next screen"
              title="Next screen"
              disabled={at === screens.length - 1}
              onClick={() => navigate(screens[at + 1].id)}
            >
              →
            </button>
          </div>
          <div className="or-focused" data-portrait={active.h > active.w} ref={stage} tabIndex={0}>
            {active.fill ? (
              display(active)
            ) : (
              <Fit width={active.w} height={active.h}>
                {display(active)}
              </Fit>
            )}
          </div>
        </div>
      ) : (
        <>
          <Picker items={model.pages} current={page} select={setPage} label="Canvas pages" />
          {!screens.length && !notes.length ? (
            <p>No screens.</p>
          ) : (
            <Viewport
              key={page}
              boxes={[...screens.map((b) => ({ ...b, y: b.y - 38, h: b.h + 38 })), ...notes]}
              label={model.title}
            >
              {notes.map((note) => (
                <Note key={note.id} note={note} files={files} host={host} />
              ))}
              {screens.map((screen) => (
                <div
                  key={screen.id}
                  className="or-screen"
                  style={{ ...place(screen), borderRadius: screen.radius }}
                  data-frameless={screen.frameless}
                >
                  <div inert className="or-preview">
                    {display(screen, true)}
                  </div>
                  <button
                    className="or-open-screen"
                    type="button"
                    aria-label={"Open " + screen.name}
                    onClick={() => navigate(screen.id)}
                  >
                    <span>{screen.name}</span>
                  </button>
                </div>
              ))}
            </Viewport>
          )}
        </>
      )}
    </section>
  );
}
export const canvas = defineReader({ marker: "canvas.json", read: readCanvas, View: Canvas });

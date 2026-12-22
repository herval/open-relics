import { useEffect, useRef, useState } from "react";
import { record, uniqueIds } from "./data.js";
import { asset, color, jsonObject, number, resolvePath, text } from "./files.js";
import { StaticHtml } from "./page.js";
import { defineReader, type Files, type Host } from "./registry.js";
import { Fit, Picker, Viewport, place, type Box } from "./viewport.js";

type Screen = Box & { id: string; page: string; name: string; fill: boolean; radius: number; frameless: boolean };
type Annotation = Box & { id: string; page: string; kind: string; data: Record<string, unknown>; size: number };
type CanvasModel = ReturnType<typeof readCanvas>;
const title = (path: string) =>
  path
    .split("/")
    .pop()!
    .replace(/\.html?$/i, "")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (s) => s.toUpperCase());

export function readCanvas(source: string) {
  const raw = jsonObject(source);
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
    const x = number(b.x, cursors.get(group) ?? 0),
      w = number(b.w, 1280),
      h = number(b.h, 800);
    if (w <= 0 || h <= 0) throw Error("Invalid screen dimensions.");
    screens.push({
      id,
      name: text(b.title, title(id)),
      x,
      y: number(b.y),
      w,
      h,
      page: group,
      fill: b.expand === "fill",
      radius: number(b.radius, 2),
      frameless: b.frameless === true,
    });
    cursors.set(group, x + w + 80);
  }
  const notes = record(raw.notes)
    ? Object.entries(raw.notes)
    : Array.isArray(raw.annotations)
      ? Object.entries(raw.annotations)
      : [];
  const annotations: Annotation[] = [];
  for (const [id, n] of notes) {
    if (!record(n)) continue;
    const kind = text(n.kind, "sticky");
    const sizes = new Map([
      ["s", 14],
      ["m", 18],
      ["l", 24],
      ["xl", 36],
      ["xxl", 56],
    ]);
    const size = number(n.size, sizes.get(text(n.size)) ?? (kind === "title1" ? 48 : 18));
    const naturalWidth = Math.max(1, text(n.text).length) * size * 0.61;
    const w = number(n.w, kind === "title1" ? Math.min(number(n.maxW, Infinity), naturalWidth) : 220);
    annotations.push({
      id,
      data: n,
      page: page(n.page),
      kind,
      x: number(n.x),
      y: number(n.y),
      w,
      h: number(n.h, kind === "title1" ? size * 1.35 : Math.max(120, 38 + size * 1.4 * Math.ceil(naturalWidth / w))),
      size: kind === "title1" ? Math.min(size, (size * w) / naturalWidth) : size,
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

function Note({ note, files, host }: { note: Annotation; files: Files; host?: Host }) {
  const { data, kind, size } = note;
  const src = kind === "image" ? asset(text(data.src), files, host) : undefined;
  return (
    <div
      data-note={kind}
      className="or-annotation"
      style={{
        ...place(note),
        background: color(data.fill, kind === "sticky" ? "#fff1ab" : "transparent"),
        color: color(data.color, "#233037", true),
        fontSize: size,
        fontWeight: data.bold || kind === "title1" ? 650 : 400,
        fontStyle: data.italic ? "italic" : undefined,
      }}
    >
      {src ? <img alt={text(data.alt)} src={src} /> : text(data.text)}
    </div>
  );
}

export function Canvas({ model, files, host }: { model: CanvasModel; files: Files; host?: Host }) {
  const [page, setPage] = useState(model.first);
  const [focus, setFocus] = useState(model.focus);
  const screens = model.screens.filter((b) => b.page === page);
  const notes = model.annotations.filter((n) => n.page === page);
  const at = screens.findIndex((s) => s.id === focus);
  const active = screens[at];
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    stage.current?.focus({ preventScroll: true });
  }, [active?.id]);
  function navigate(path: string) {
    const next = model.screens.find((s) => s.id === path);
    if (next) {
      setPage(next.page);
      setFocus(path);
    }
  }
  function display(screen: Screen, preview = false) {
    if (!Object.hasOwn(files, screen.id)) return <p role="alert">Missing {screen.id}.</p>;
    const frame = host?.renderFrame?.({ kind: "canvas", files, path: screen.id, title: screen.name, navigate });
    if (frame !== undefined) return frame;
    return <StaticHtml files={files} host={host} path={screen.id} navigate={preview ? undefined : navigate} />;
  }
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

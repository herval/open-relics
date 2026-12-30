import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { asset } from "../files.js";
import { officialReaders, RelicView } from "../readers.js";
import { selectMarker, type Files, type Host, type Reader, type Rows } from "../registry.js";
import { editors, type Editor, type EditorName } from "./kinds.js";
import type { Engine } from "./messages.js";
import { mergeRows as rowsWith, type RowChanges } from "./rows.js";
import { Session, type RelicChange } from "./session.js";

// How many seconds a frame that has loaded may take to say something. They're counted: a computer that sleeps for an hour in
// one of them has waited for one.
const SILENT = 8;

export type { EditorName } from "./kinds.js";
export { mergeRow } from "./rows.js";
export type { RowChange, RowChanges } from "./rows.js";
export type { RelicChange } from "./session.js";

export interface RelicEditorProps {
  files: Files;
  host?: Host;
  /**
   * Each change, as it's made. `files` is what you passed with the change in it: keep it, and pass it back as `files`. What
   * you pass that isn't what you were given is taken as somebody else's change, and shows in the editor. Another package
   * needs an editor of its own: give each a `key`.
   *
   * Return a promise when keeping it takes a while: the editor hands you the next change once that's done, with all that
   * was made since. Let it give what's saved now: the files, or `{ files, rows }` when you keep the rows yourself. When
   * somebody else was first, that's theirs, and you get both. When it fails, the editor hands you the change again later,
   * for as long as it's on the page. What was typed last may come just after it's taken off.
   */
  onChange: (files: Files, change: RelicChange) => unknown;
  /** Who is editing: the author of the sticky notes they add. */
  user?: string;
  theme?: "light" | "dark";
  /** For types that have no editor, which it only shows. */
  readers?: readonly Reader[];
  /**
   * Where an editor's page is, for an app whose content security policy doesn't let a frame have scripts of its own: serve
   * the default exports of `@open-relics/react/editor/whiteboard`, `…/slides` and `…/sheet` as HTML.
   */
  frameUrl?: (editor: EditorName) => string;
  /**
   * Where what calculates a sheet's formulas is: `engineUrl` of `@open-relics/formulas`, a package of its own. It's loaded
   * once a sheet has a formula. Without it, formulas keep the values they have, and nobody can add one.
   */
  engineUrl?: string;
  className?: string;
  style?: CSSProperties;
}

/** The rows that you keep, by path, with those of a change in them (`mergeRow`). */
export const mergeRows = (rows: Rows, changes: RowChanges): Rows =>
  Object.fromEntries(rowsWith(new Map(Object.entries(rows)), changes));

const editorFor = (files: Files, readers = officialReaders) => {
  const marker = selectMarker(files, readers);
  return editors.find((editor) => editor.marker === marker);
};
/** The editor there is for a package: undefined when it can only be read. */
export const editorOf = (files: Files, readers?: readonly Reader[]): EditorName | undefined =>
  editorFor(files, readers)?.name;

/** Edits the package of a sheet, a whiteboard or slides, and shows any other as RelicView does. */
export function RelicEditor(props: RelicEditorProps) {
  const { files, host, readers = officialReaders } = props;
  const editor = editorFor(files, readers);
  if (!editor) return <RelicView files={files} host={host} readers={readers} />;
  return <Frame key={editor.name} editor={editor} {...props} />;
}

async function engineFrom(at: string): Promise<Engine> {
  try {
    const [{ default: script, engineSize }, got] = await Promise.all([import("./calculator.js"), fetch(at)]);
    const wasm = await got.arrayBuffer();
    // Some servers have a page for what isn't there.
    if (!got.ok || new TextDecoder().decode(wasm.slice(0, 4)) !== "\0asm")
      throw new Error(`${got.status} ${got.headers.get("content-type")}`);
    if (wasm.byteLength !== engineSize)
      throw new Error("It isn't of the version that @open-relics/react has in its peerDependencies.");
    return { script, wasm };
  } catch (e) {
    // The editor says so to whoever is editing; this is for whoever can do something about it.
    console.error(
      `RelicEditor can't calculate formulas: its engineUrl, ${at}, isn't that of @open-relics/formulas.`,
      e,
    );
    throw e;
  }
}
function keepFile(name: string, text: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
function Frame({
  editor,
  files,
  host,
  onChange,
  user = "",
  theme = "light",
  frameUrl,
  engineUrl,
  className,
  style,
}: RelicEditorProps & { editor: Editor }) {
  const [page, setPage] = useState<{ srcDoc: string } | { src: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [full, setFull] = useState(false);
  const [nth, again] = useState(0);
  const silent = useRef<ReturnType<typeof setInterval>>(undefined);
  const now = useRef({ host, onChange, engineUrl });
  const frame = useRef<HTMLIFrameElement>(null);
  const opened = useRef<HTMLIFrameElement>(null);
  const [session] = useState(
    () =>
      new Session(editor, files, host?.rows, {
        change: (next, change) => now.current.onChange(next, change),
        open: (url) => now.current.host?.openLink?.(url),
        url: (ref, all) => asset(ref, all, now.current.host),
        full: setFull,
        save: keepFile,
        engine: () => engineFrom(now.current.engineUrl ?? ""),
        there: () => !!opened.current?.isConnected,
        ready: () => clearInterval(silent.current),
      }),
  );
  const [broken, setBroken] = useState(session.broken);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const url = frameUrl?.(editor.name);

  // With what's shown, and not a while after: a save may be done in between, and say what came later.
  useLayoutEffect(() => {
    now.current = { host, onChange, engineUrl };
  });
  useLayoutEffect(() => {
    session.given(files, host?.rows);
    setBroken(session.broken);
  }, [session, files, host?.rows]);
  const formulas = !!engineUrl;
  useEffect(() => session.look({ theme, user, formulas }), [session, theme, user, formulas]);
  // Not before it's on a page: a frame that a server wrote may have loaded by the time somebody listens for that.
  useEffect(() => {
    if (url !== undefined) return setPage({ src: url });
    let on = true;
    editor.page().then(
      (m) => on && setPage({ srcDoc: m.default }),
      () => on && setFailed(true),
    );
    return () => {
      on = false;
    };
  }, [editor, url]);
  // What was typed last may still be on its way when it's taken off the page. One that's only hidden, by React's Activity,
  // goes on.
  useEffect(() => {
    clearTimeout(closing.current);
    return () => {
      clearInterval(silent.current);
      closing.current = setTimeout(() => opened.current?.isConnected || session.close(), 1000);
    };
  }, [session]);

  function loaded() {
    const to = frame.current?.contentWindow;
    if (!to) return;
    // Another page in the same frame isn't the editor.
    if (opened.current === frame.current) return again(nth + 1);
    opened.current = frame.current;
    const { port1, port2 } = new MessageChannel();
    to.postMessage(session.open(port1, { theme, user, formulas }), "*", [port2]);
    let left = SILENT;
    clearInterval(silent.current);
    silent.current = setInterval(() => {
      if (--left) return;
      clearInterval(silent.current);
      console.error(
        "RelicEditor's page doesn't answer. Where a content security policy lets it have no script, serve it yourself, " +
          "and say where it is in frameUrl.",
      );
      setFailed(true);
    }, 1000);
  }
  const alert = broken ? "Cannot open " + broken + "." : failed ? "Cannot load the editor." : "";
  return (
    <div
      className={"or-reader or-editor" + (className ? " " + className : "")}
      data-theme={theme}
      data-full={full || undefined}
      style={full ? undefined : style}
    >
      {alert ? (
        <p role="alert">{alert}</p>
      ) : (
        page && (
          <iframe
            key={nth}
            ref={frame}
            title={editor.title}
            // No origin of its own to share: what's in a package has no way to the app's page, whatever it says.
            sandbox="allow-scripts allow-modals"
            allow="fullscreen *"
            referrerPolicy="no-referrer"
            {...page}
            onLoad={loaded}
          />
        )
      )}
    </div>
  );
}

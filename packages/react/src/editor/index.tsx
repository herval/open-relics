import {
  Component,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ComponentType,
  type ReactNode,
} from "react";
import { officialReaders, RelicView } from "../readers.js";
import { selectMarker, type Files, type Reader, type Rows } from "../registry.js";
import { around, lookFrom, type EditorProps } from "./around.js";
import type { PanelWays } from "./dashboard/ways.js";
import type { DocWays } from "./doc/ways.js";
import { engineFrom } from "./engine.js";
import { Unreadable } from "./form.js";
import { editors, filesBy, reading, type Editor, type EditorName, type Framed, type FramedName, type Shown } from "./kinds.js";
import { mergedAs } from "./merge.js";
import { mergeRows as rowsWith, type RowChanges } from "./rows.js";
import { Session } from "./session.js";
import type { ViewProps } from "./view/link.js";

// How many seconds a frame that has loaded may take to say something. They're counted: a computer that sleeps for an hour in
// one of them has waited for one.
const SILENT = 8;

export type { EditorName, FramedName } from "./kinds.js";
export type { PanelWays } from "./dashboard/ways.js";
export type {
  DocAdd,
  DocBlock,
  DocLine,
  DocMark,
  DocName,
  DocNames,
  DocPart,
  DocSelection,
  DocSource,
  DocThing,
  DocTool,
  DocWays,
} from "./doc/ways.js";
export { Refused } from "./live.js";
export { mergeRow } from "./rows.js";
export type { RowChange, RowChanges } from "./rows.js";
export type { RelicChange } from "./session.js";

export interface RelicEditorProps extends EditorProps {
  /** For types that have no editor, which it only shows. */
  readers?: readonly Reader[];
  /**
   * Which editor, for an app that knows by itself what a package is. `files`: its files, as text, whatever its type. Without
   * it, the one that its type has (`editorOf`).
   */
  as?: EditorName;
  /**
   * For a page, a canvas and files: how your app shows the package as its readers have it, beside its files and by itself.
   * `at`: the file that they're at, or "". Without it that's `RelicView`, and with null nothing is.
   */
  preview?: ((files: Files, at: string) => ReactNode) | null;
  /**
   * Where an editor's page is, for an app whose content security policy doesn't let a frame have scripts of its own: serve
   * the default exports of `@open-relics/react/editor/whiteboard`, `…/slides` and `…/sheet` as HTML.
   */
  frameUrl?: (editor: FramedName) => string;
  /** For a dashboard, what your app draws or keeps of its panels in its own way. */
  panels?: PanelWays;
  /**
   * For a doc, what your app adds to its words: comments and suggestions on them, for one. With it, a doc that's only looked
   * at is still the editor's page too, for what somebody can do there without changing it.
   */
  doc?: DocWays;
  className?: string;
  style?: CSSProperties;
}

/** The rows that you keep, by path, with those of a change in them (`mergeRow`). */
export const mergeRows = (rows: Rows, changes: RowChanges): Rows =>
  Object.fromEntries(rowsWith(new Map(Object.entries(rows)), changes));

const editorFor = (files: Files, readers = officialReaders, as?: EditorName) => {
  if (as && as !== "files") return editors.find((editor) => editor.name === as);
  const marker = selectMarker(files, readers);
  return as ? filesBy(marker ?? "index.html") : editors.find((editor) => editor.marker === marker);
};
/** The editor there is for a package: undefined when it can only be read. */
export const editorOf = (files: Files, readers?: readonly Reader[]): EditorName | undefined =>
  editorFor(files, readers)?.name;

/**
 * For an app that saves a package as a whole, a while after somebody opened it. It was `was` then, and is `mine` with what
 * they changed. Others saved something in between: `now`. -> what they saved, with those changes in it. Pass that back as
 * `files`, and somebody goes on from there.
 *
 * What's gone in one is gone. Where both changed the same thing, one's is there: the words of a text are as in `now`, and
 * `lost` is called.
 */
export function mergeFiles(
  now: Files,
  was: Files,
  mine: Files,
  { as, isText, lost }: Pick<RelicEditorProps, "as" | "isText"> & { lost?: () => void } = {},
): Files {
  const merged = (editor: Editor) => mergedAs(isText ? reading(editor, isText) : editor, now, was, mine, lost);
  const editor = editorFor(now, undefined, as);
  try {
    if (editor) return merged(editor);
  } catch (e) {
    if (!(e instanceof Unreadable)) throw e;
  }
  // One of the three is broken, or of no type there is: as text, then.
  return merged(filesBy("index.html"));
}

// Those that are drawn here and have been loaded.
const loaded = new Map<EditorName, ComponentType<ViewProps>>();
/** Loads an editor, for an app that wants it there by the time that somebody edits. Without this it's loaded as it's shown. */
export async function loadEditor(name: EditorName): Promise<void> {
  const editor = name === "files" ? filesBy("") : editors.find((one) => one.name === name);
  if (editor && "view" in editor) loaded.set(name, (await editor.view()).default);
  else await editor?.page();
}

/**
 * Edits the package of any type that has an editor (`editorOf`), and shows any other as RelicView does. One that's only looked
 * at (`readOnly`) shows as its readers have it, but for a sheet, a whiteboard and slides: those are their editor's page still,
 * with nothing to change them by.
 */
export function RelicEditor(props: RelicEditorProps) {
  const { files, host, readers = officialReaders, as } = props;
  const editor = editorFor(files, readers, as);
  if (!editor) return <RelicView files={files} host={host} readers={readers} />;
  // What it is by the app's word, it is for its readers too.
  const own = as && as !== "files" ? readers.filter(({ marker }) => marker === editor.marker) : readers;
  if ("view" in editor) return <View key={editor.name} editor={editor} {...props} readers={own} />;
  return <Frame key={editor.name} editor={editor} {...props} />;
}

type Props<E extends Editor> = RelicEditorProps & { editor: E };
const nothing = () => {};
// The package while it's edited. `there`: whether its editor is on the page still. `ready`: that one's frame answers.
function useSession(
  props: Props<Editor>,
  there: () => boolean,
  full: (on: boolean) => void = nothing,
  ready = nothing,
) {
  const { editor, files, host, at } = props;
  const now = useRef<EditorProps>(props);
  const [session] = useState(() => {
    const engine = () => engineFrom(now.current.engineUrl ?? "", () => import("./calculator.js"));
    const kind = props.isText ? reading(editor, (path) => !!now.current.isText?.(path)) : editor;
    return new Session(kind, files, host?.rows, around(() => now.current, { engine, full, there, ready }));
  });
  const [broken, setBroken] = useState(session.broken);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);

  // With what's shown, and not a while after: a save may be done in between, and say what came later.
  useLayoutEffect(() => {
    // One that nobody may change any more has what was typed last on its way still.
    now.current = { ...props, onChange: props.onChange ?? now.current.onChange };
  });
  useLayoutEffect(() => {
    session.given(files, host?.rows);
    setBroken(session.broken);
  }, [session, files, host?.rows]);
  const { theme, user, edit, formulas } = lookFrom(props);
  useEffect(() => session.look({ theme, user, edit, formulas }), [session, theme, user, edit, formulas]);
  // Before its frame has loaded, so that it opens there.
  useLayoutEffect(() => session.go(at ?? ""), [session, at]);
  // What was typed last may still be on its way when it's taken off the page. One that's only hidden, by React's Activity,
  // goes on.
  const on = useRef(there);
  useEffect(() => {
    clearTimeout(closing.current);
    return () => {
      closing.current = setTimeout(() => on.current() || session.close(), 1000);
    };
  }, [session]);
  return { session, broken, look: { theme, user, edit, formulas } };
}
const classes = (more?: string) => "or-reader or-editor" + (more ? " " + more : "");

// What goes wrong in an editor that's drawn here is no reason for the app's own page to go. What was changed is with the app
// by then: it gets each change as it's made.
class Guard extends Component<{ instead: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <>
        <p role="alert">
          The editor had to stop. Your changes are kept.{" "}
          <button type="button" className="or-text-link" onClick={() => this.setState({ failed: false })}>
            Open again
          </button>
        </p>
        {this.props.instead}
      </>
    );
  }
}

// One that's drawn here. Until that's loaded, and where it's only looked at, it's as its reader has it.
function View(props: Props<Shown>) {
  const { editor, files, readers = officialReaders, at, preview, panels, doc, theme, className, style } = props;
  // What follows a design system is in the editor's theme.
  const host = useMemo(() => (theme ? { ...props.host, theme } : props.host), [props.host, theme]);
  // React takes a ref back from what it hides, and that's on the page still.
  const box = useRef<HTMLDivElement>(null);
  const here = useCallback((el: HTMLDivElement | null) => void (el && (box.current = el)), []);
  const { session, broken, look } = useSession(props, () => !!box.current?.isConnected);
  const [Edits, setEdits] = useState<ComponentType<ViewProps> | null>(() => loaded.get(editor.name) ?? null);
  const [failed, setFailed] = useState(false);
  const used = look.edit || (!!doc && editor.name === "doc");
  useEffect(() => {
    if (!used || Edits) return;
    let on = true;
    loadEditor(editor.name).then(
      () => on && setEdits(() => loaded.get(editor.name)!),
      () => on && setFailed(true),
    );
    return () => {
      on = false;
    };
  }, [editor, used, Edits]);
  const shown = (files: Files) => <RelicView files={files} host={host} readers={readers} />;
  const read = shown(files);
  if (!used) return <div className={className} data-theme={look.theme} style={style} children={read} />;
  return (
    <div ref={here} className={classes(className)} data-view={editor.name} data-theme={look.theme} style={style}>
      {broken || failed ? (
        <p role="alert">{broken ? "Cannot open " + broken + "." : "Cannot load the editor."}</p>
      ) : Edits ? (
        <Guard instead={read}>
          <Edits session={session} host={host} look={look} at={at} read={shown} preview={preview} panels={panels} doc={doc} />
        </Guard>
      ) : (
        read
      )}
    </div>
  );
}

function Frame(props: Props<Framed>) {
  const { editor, frameUrl, className, style } = props;
  const [page, setPage] = useState<{ srcDoc: string } | { src: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [full, setFull] = useState(false);
  const [nth, again] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const opened = useRef<HTMLIFrameElement>(null);
  const silent = useRef<ReturnType<typeof setInterval>>(undefined);
  const { session, broken, look } = useSession(
    props,
    () => !!opened.current?.isConnected,
    setFull,
    () => clearInterval(silent.current),
  );
  const url = frameUrl?.(editor.name);
  useEffect(() => () => clearInterval(silent.current), []);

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

  function loaded() {
    const to = frame.current?.contentWindow;
    if (!to) return;
    // Another page in the same frame isn't the editor.
    if (opened.current === frame.current) return again(nth + 1);
    opened.current = frame.current;
    const { port1, port2 } = new MessageChannel();
    to.postMessage(session.open(port1, look), "*", [port2]);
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
      className={classes(className)}
      data-theme={look.theme}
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

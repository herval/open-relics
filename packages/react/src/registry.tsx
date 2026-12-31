import { Fragment, useState, type ComponentType, type ReactNode } from "react";
import { Guard } from "./guard.js";

// A host supplies validated text files. Byte limits, archive handling, access and
// any executable page belong to the host, outside the React tree.
export type Files = Readonly<Record<string, string>>;
export type Param = string | number | boolean | null | readonly (string | number | boolean)[];
export type Params = Readonly<Record<string, Param>>;
export type PanelData = Readonly<Record<string, unknown>>;
export type Rows = Readonly<Record<string, unknown>>;
export type Frame = { files: Files; title: string } & (
  | { kind: "page" | "dashboard"; path: "index.html" }
  | { kind: "canvas"; path: string; navigate: (path: string) => void }
  | { kind: "embed"; html: string; path: string }
  | { kind: "live"; path: string; html: string; css?: string; js?: string; data?: unknown; height?: number }
  /** A design system's component. `html` is a whole page, for a sandboxed frame. The reader gives the frame its size. */
  | { kind: "component"; path: string; html: string; theme: string; width?: number; height?: number }
);

export interface QueryRequest {
  datasetIds: readonly string[];
  /** Inline and marker queries are resolved by panel ID by the host. */
  panelIds?: readonly string[];
  params: Params;
  signal: AbortSignal;
}

/** What somebody asks with a click on a panel. */
export interface PanelQuestion {
  /** The question, as a person would type it. Its words are the file's and its data's: treat them as such. */
  text: string;
  panelId: string;
  params: Params;
  /** What was clicked: a mark's label, name and value, or a row's cells by their columns' names. Empty for a button. */
  about: Readonly<Record<string, string | number>>;
}
export interface RowsRequest {
  panelId: string;
  params: Params;
  /** How many rows it has: the first one to load is after those. */
  from: number;
  signal: AbortSignal;
}
export interface LoadedRows {
  rows: readonly unknown[];
  /** There are more after these. */
  more?: boolean;
  /** How many there are in all. */
  total?: number;
}
export interface ExportRequest {
  panelId: string;
  title?: string;
  params: Params;
  /** The table as it's shown now, with the rows that are loaded. There may be more of them. */
  data: PanelData;
}

export interface Host {
  /** Change when switching viewer, artifact or version to discard local state. */
  scope?: string;
  /** The host authorizes requested IDs and filters. Return display data by panel ID. */
  query?: (request: QueryRequest) => Promise<Readonly<Record<string, PanelData>>>;
  /** A synchronous local store, scoped to the current viewer and artifact. */
  readRow?: (path: string) => unknown;
  writeRow?: (path: string, row: unknown) => void;
  /** Only the host can opt in to rendering HTML, in its own sandbox. */
  renderPage?: (files: Files) => ReactNode;
  /** Authoritative, viewer-filtered snapshot. An empty object means no rows. */
  rows?: Rows;
  /** A URL for one authorized package asset, typically a blob URL. */
  assetUrl?: (path: string) => string | undefined;
  /**
   * Every file of the package by its path, with those that aren't text. A design system's pictures are found by it, and an
   * editor lists those that `assetUrl` knows.
   */
  paths?: readonly string[];
  /** Whether the app is in "light" or "dark". Without it, a reader goes by --or-text, which is light in a dark app. */
  theme?: "light" | "dark";
  /** Where your page may have a picture from that's at an address on the web. Without this, its description is shown. */
  pictureUrl?: (address: string) => string | undefined;
  /** Your app has a line break where a line of Markdown ends, as in a chat. Otherwise a paragraph's lines are one. */
  breaks?: boolean;
  /** Return undefined for the static fallback, or null to suppress a frame. */
  renderFrame?: (frame: Frame) => ReactNode;
  /** Opening a link or drafting a question always requires a user gesture. */
  openLink?: (url: string) => void;
  draftMessage?: (text: string) => void;
  /**
   * A question from a panel: from a click on a row, on a mark of a chart, or on a button. The host sends it, or shows it
   * first. Without this, draftMessage gets its text.
   */
  ask?: (question: PanelQuestion) => void;
  /** More rows of a table whose data says that there are more. The host authorizes the panel and its filters again. */
  loadRows?: (request: RowsRequest) => Promise<LoadedRows>;
  /** Makes a file of a table's rows, all that its filters leave, and hands it over. */
  exportRows?: (request: ExportRequest) => void | Promise<void>;
  /** The language of the days, times and amounts in a file, as in "pt-BR". Default: the browser's. */
  locale?: string;
  renderBlock?: (kind: "math" | "mermaid" | "inlineMath", source: string) => ReactNode;
  /** Optional address-bar integration for a grid's current filters. */
  params?: Params;
  onParamsChange?: (params: Params) => void;
}

export interface Reader {
  marker: string;
  Component: ComponentType<{ files: Files; host?: Host }>;
}

export function defineReader<T>({
  marker,
  read,
  View,
}: {
  marker: string;
  read: (text: string) => T;
  View: ComponentType<{ model: T; files: Files; host?: Host }>;
}): Reader {
  function parse(text: string, revision: number) {
    try {
      return { text, revision, valid: true as const, model: read(text) };
    } catch {
      return { text, revision, valid: false as const };
    }
  }
  function Component({ files, host }: { files: Files; host?: Host }) {
    const text = files[marker];
    const [parsed, setParsed] = useState(() => parse(text, 0));
    // A replacement file starts a fresh view before any stale state can be displayed.
    if (parsed.text !== text) {
      setParsed(parse(text, parsed.revision + 1));
      return null;
    }
    const closed = <p role="alert">Cannot open {marker}.</p>;
    if (!parsed.valid) return closed;
    return (
      <Guard of={files} instead={closed}>
        <View key={parsed.revision} model={parsed.model} files={files} host={host} />
      </Guard>
    );
  }
  return { marker, Component };
}

// A missing renderer must never silently change a stable artifact's type.
// Registered drafts come after stable markers, before the page fallback.
const stable = ["canvas.json", "deck.json", "sheet.json", "board.json", "dashboard.json", "doc.md"];
export function selectMarker(files: Files, readers: readonly Reader[]) {
  const has = (name: string) => Object.hasOwn(files, name);
  return (
    stable.find(has) ??
    readers.find((r) => r.marker !== "index.html" && has(r.marker))?.marker ??
    (has("index.html") ? "index.html" : undefined)
  );
}

export function RegisteredView({ files, readers, host }: { files: Files; readers: readonly Reader[]; host?: Host }) {
  const marker = selectMarker(files, readers);
  const reader = readers.find((r) => r.marker === marker);
  if (!reader && marker === "index.html" && host?.renderPage)
    return <Fragment key={host.scope}>{host.renderPage(files)}</Fragment>;
  if (!reader) return <p role="status">{marker ? "No reader for " + marker + "." : "No supported marker file."}</p>;
  const View = reader.Component;
  return <View key={host?.scope} files={files} host={host} />;
}

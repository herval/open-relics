import { Fragment, useState, type ComponentType, type ReactNode } from "react";

// A host supplies validated text files. Byte limits, archive handling, access and
// any executable page belong to the host, outside the React tree.
export type Files = Readonly<Record<string, string>>;
export type Param = string | number | boolean | null | readonly (string | number | boolean)[];
export type Params = Readonly<Record<string, Param>>;
export type PanelData = Readonly<Record<string, unknown>>;

export interface QueryRequest {
  datasetIds: readonly string[];
  params: Params;
  signal: AbortSignal;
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
    if (!parsed.valid) return <p role="alert">Cannot open {marker}.</p>;
    return <View key={parsed.revision} model={parsed.model} files={files} host={host} />;
  }
  return { marker, Component };
}

// A missing renderer must never silently change a stable artifact's type.
// Registered drafts come after stable markers, before the page fallback.
const stable = ["canvas.json", "deck.json", "sheet.json", "board.json", "dashboard.json", "doc.md"];
export function selectMarker(files: Files, readers: readonly Reader[]) {
  const has = (name: string) => Object.hasOwn(files, name);
  return (
    stable.find(has) ?? readers.find((r) => has(r.marker))?.marker ?? (has("index.html") ? "index.html" : undefined)
  );
}

export function RelicView({ files, readers, host }: { files: Files; readers: readonly Reader[]; host?: Host }) {
  const marker = selectMarker(files, readers);
  if (marker === "index.html" && host?.renderPage)
    return <Fragment key={host.scope}>{host.renderPage(files)}</Fragment>;
  const reader = readers.find((r) => r.marker === marker);
  if (!reader) return <p role="status">{marker ? "No reader for " + marker + "." : "No supported marker file."}</p>;
  const View = reader.Component;
  return <View key={host?.scope} files={files} host={host} />;
}

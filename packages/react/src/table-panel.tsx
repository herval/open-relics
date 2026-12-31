// A table as a panel: its rows, more of them when there are, and a file of all of them. The host does the last two.
import { useEffect, useRef, useState } from "react";
import type { Ask } from "./asks.js";
import type { Panel } from "./data.js";
import type { Host, LoadedRows, PanelData, Params } from "./registry.js";
import { Table } from "./table.js";

type Busy = "" | "busy" | "failed";
export function TablePanel({ panel, data, host, params, ask }: { panel: Panel; data: PanelData; host?: Host; params: Params; ask?: Ask }) {
  // What was loaded is of the rows that it was loaded after: with others in their place it's gone.
  const [loaded, setLoaded] = useState<LoadedRows & { after: unknown }>();
  const [loading, setLoading] = useState<Busy>("");
  const [making, setMaking] = useState<Busy>("");
  const running = useRef<AbortController>(undefined);
  useEffect(() => {
    setLoading("");
    return () => running.current?.abort();
  }, [data.rows]);
  const more = loaded?.after === data.rows ? loaded : undefined;
  const first = Array.isArray(data.rows) ? data.rows : [];
  const rows = more ? more.rows : first;
  const others = (more ?? data).more === true;
  const said = more?.total ?? data.total;
  const total = typeof said === "number" && said > rows.length ? said : undefined;
  const { loadRows, exportRows } = host ?? {};

  async function load() {
    if (!loadRows) return;
    running.current?.abort();
    const { signal } = (running.current = new AbortController());
    setLoading("busy");
    try {
      const next = await loadRows({ panelId: panel.id, params, from: rows.length, signal });
      if (signal.aborted) return;
      setLoaded({ ...next, rows: [...rows, ...next.rows], after: data.rows });
      setLoading("");
    } catch {
      if (!signal.aborted) setLoading("failed");
    }
  }
  async function make() {
    setMaking("busy");
    try {
      await exportRows!({ panelId: panel.id, title: panel.title, params, data: shown });
      setMaking("");
    } catch {
      setMaking("failed");
    }
  }
  const shown = more ? { ...data, rows } : data;
  const exports = panel.export === true && exportRows && rows.length > 0;
  return (
    <Table
      data={shown}
      of={data.rows}
      pageSize={Number(data.pageSize ?? panel.shape?.pageSize)}
      formats={data.formats ?? panel.shape?.formats}
      locale={host?.locale}
      ask={ask}
    >
      {(others || exports) && (
        <span className="or-more">
          {others && (
            <span role="status">
              {loading === "failed" ? "More rows couldn’t be loaded." : total ? `The first ${rows.length} of ${total} rows.` : `The first ${rows.length} rows. There are more.`}
            </span>
          )}
          {others && loadRows && (
            <button type="button" disabled={loading === "busy"} onClick={() => void load()}>
              {loading === "busy" ? "Loading…" : loading === "failed" ? "Try again" : "Load more"}
            </button>
          )}
          {exports && (
            <button type="button" disabled={making === "busy"} onClick={() => void make()}>
              {making === "busy" ? "Preparing the file…" : "Export"}
            </button>
          )}
          {making === "failed" && <span role="alert">The file couldn’t be made.</span>}
        </span>
      )}
    </Table>
  );
}

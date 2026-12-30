import { useState, type ReactNode } from "react";
import { record, scalar } from "./data.js";
import { asset, Link, text } from "./files.js";
import type { Files, Host, PanelData } from "./registry.js";
import { StatusBadge } from "./status.js";

type Item = Record<string, unknown>;
type ItemProps = { data: PanelData; files?: Files; host?: Host };
type Links = { linkHref?: (url: string) => string | null | undefined };
export type WidgetAction = (
  action: "ok" | "no" | "pick" | "unpick",
  index: number,
  label: string | number,
) => boolean | void | Promise<boolean | void>;

const display = (value: unknown) => (scalar(value) ? value : "");
const entries = (data: PanelData): readonly unknown[] => Array.isArray(data.items) ? data.items : [];
// A line of a list, or of what's to do, may be no more than its words.
const lines = (data: PanelData) => entries(data).map((item) => (typeof item === "string" ? { text: item } : item));

function ItemLink({ url, children, linkHref, files, host }: Links & {
  url: string; children: ReactNode; files: Files; host?: Host;
}) {
  if (linkHref) {
    const href = linkHref(url);
    return href && /^https?:\/\//i.test(href)
      ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
      : <>{children}</>;
  }
  return <Link files={files} host={host} href={url}>{children}</Link>;
}

export function LinkCard({ data, files = {}, host, linkHref }: ItemProps & Links) {
  const url = text(data.url);
  const title = scalar(data.title) && data.title !== "" ? data.title : undefined;
  const description = scalar(data.text) && data.text !== "" ? data.text : undefined;
  const domain = /^https?:\/\/([^/?#]+)/i.exec(url)?.[1];
  return (
    <div className="or-link-card">
      <ItemLink url={url} files={files} host={host} linkHref={linkHref}>
        {domain && <small>{domain}</small>}
        <strong>{title ?? description ?? url}</strong>
        {title != null && description != null && <span>{description}</span>}
      </ItemLink>
    </div>
  );
}

// Intents are emitted only after a user gesture. The host supplies persistence and authorization.
function Actions({ act, item, index, option }: { act: WidgetAction; item: Item; index: number; option?: boolean }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = item.chosen === true;
  const perform = async (action: Parameters<WidgetAction>[0]) => {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      await act(action, index, display(option ? item.name : item.text));
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="or-item-actions">
      {option ? (
        <button type="button" disabled={pending} aria-pressed={chosen} onClick={() => void perform(chosen ? "unpick" : "pick")}>
          {chosen ? "Your pick" : "Pick"}
        </button>
      ) : (
        <>
          <button type="button" disabled={pending} onClick={() => void perform("ok")}>Approve</button>
          <button type="button" disabled={pending} onClick={() => void perform("no")}>Not now</button>
        </>
      )}
      {failed && <span role="alert">Couldn’t save selection.</span>}
    </div>
  );
}

export type ListProps = ItemProps & Links & { onAction?: WidgetAction; viewer?: string };

function ListRow({ item, index, check, host, files = {}, linkHref, viewer, onAction }: Omit<ListProps, "data"> & {
  item: Item; index: number; check?: boolean;
}) {
  const label = display(item.text);
  const by = text(item.ok_by);
  const link = text(item.link);
  return (
    <li data-status={text(item.status)} data-done={item.done === true || undefined}>
      {check ? <input disabled type="checkbox" checked={item.done === true} aria-label={String(label)} />
        : item.status ? <StatusBadge value={{ status: item.status, text: item.label }} /> : null}
      <div>
        {link ? <ItemLink url={link} files={files} host={host} linkHref={linkHref}>{label}</ItemLink> : label}
        {scalar(item.sub) && <small>{item.sub}</small>}
        {item.ask === "ok" && (
          typeof item.ok === "boolean" ?
            <span className="or-decision">
              {item.ok ? "Approved" : "Declined"}{by && (" by " + (viewer === by ? "you" : "@" + by))}
            </span>
          : onAction ? <Actions act={onAction} item={item} index={index} /> : <span className="or-decision">Pending</span>
        )}
      </div>
      {!item.status && scalar(item.label) ? <span>{item.label}</span> : null}
    </li>
  );
}

export function List({ data, ...props }: ListProps) {
  const items = lines(data);
  if (!items.some(record)) return <p>No items.</p>;
  return (
    <ul className="or-list">
      {items.map((item, index) => record(item) ?
        <ListRow key={index} item={item} index={index} check={data.check === true} {...props} /> : null)}
    </ul>
  );
}

export type TaskListProps<T> = {
  items: readonly T[];
  renderItem: (item: T, index: number) => ReactNode;
  className?: string;
  empty?: ReactNode;
};

/** Supply native task rows for an editable list. Imported task snapshots stay read-only. */
export function TaskList<T>({ items, renderItem, className, empty }: TaskListProps<T>) {
  if (!items.length) return <>{empty ?? <p>No tasks.</p>}</>;
  return <ul className={className ?? "or-list or-tasks"}>{items.map(renderItem)}</ul>;
}

export function Tasks({ data, ...props }: ItemProps & Links) {
  return <TaskList items={lines(data)} renderItem={(item, index) =>
    record(item) ? (
      <ListRow key={index} item={{ sub: item.note, label: item.for, ...item }} index={index} check {...props} />
    ) : null
  } />;
}

export type OptionsProps = ItemProps & {
  onAction?: WidgetAction;
  imageUrl?: (source: string) => string | null | undefined;
  numbered?: boolean;
};

export function Options({ data, files = {}, host, onAction, imageUrl, numbered }: OptionsProps) {
  const items = entries(data);
  if (!items.some(record)) return <p>No options.</p>;
  return (
    <div className="or-options-grid">
      {items.map((item, index) => {
        if (!record(item)) return null;
        const ref = text(item.image);
        const src = ref ? (imageUrl ? imageUrl(ref) : asset(ref, files, host)) : undefined;
        return (
          <div key={index} data-picked={item.pick === true || item.chosen === true} data-chosen={item.chosen === true}>
            {src && <img src={src} alt="" />}
            {item.pick === true && <span>Recommended</span>}
            <strong>{numbered && String.fromCharCode(65 + index % 26) + ". "}{display(item.name)}</strong>
            {item.chosen === true && !onAction && <span>Chosen</span>}
            {scalar(item.text) && <p>{item.text}</p>}
            {["pros", "cons"].map((k) => {
              const list = item[k];
              return Array.isArray(list) ? list.filter(scalar).map((value, j) => (
                <div key={k + j} data-side={k}>
                  <b>{k === "pros" ? "+" : "−"}</b> {value}
                </div>
              )) : null;
            })}
            {onAction && <Actions act={onAction} item={item} index={index} option />}
          </div>
        );
      })}
    </div>
  );
}

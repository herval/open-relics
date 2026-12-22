import { field, record, scalar } from "./data.js";

const symbols = new Map([
  ["ok", "✓"],
  ["warn", "!"],
  ["bad", "×"],
  ["idle", "–"],
]);

export function StatusBadge({ value }: { value: unknown }) {
  const status = record(value) ? value.status : value;
  const text = field(value, "text");
  if (typeof status !== "string" || !symbols.has(status)) return null;
  return (
    <span className="or-status" data-status={status}>
      <span aria-hidden="true">{symbols.get(status)}</span> {scalar(text) && text !== "" ? text : status}
    </span>
  );
}

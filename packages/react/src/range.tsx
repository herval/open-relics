import { useState, type FormEvent } from "react";

const day = (text: string) => {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(text + "T00:00:00Z") : undefined;
  return at && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(text) ? at : undefined;
};

/** The two days of a custom period, "2026-12-01/2026-12-15". Undefined for a named period or a wrong one. */
export function readRange(value: string | null | undefined): [from: string, to: string] | undefined {
  const parts = (value ?? "").split("/").map((part) => part.slice(0, 10));
  return parts.length === 2 && day(parts[0]) && day(parts[1]) && parts[0] <= parts[1]
    ? [parts[0], parts[1]]
    : undefined;
}

export type DateRangeProps = {
  /** The filter's value. A named period such as "7d" leaves the button unpressed. */
  value?: string | null;
  /** Called with "from/to", both days included, when the viewer applies a valid period. */
  onChange: (value: string) => void;
  locale?: string;
  labels?: { custom?: string; from?: string; to?: string; apply?: string };
};

export function DateRange({ value, onChange, locale, labels = {} }: DateRangeProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<[string, string]>(["", ""]);
  const range = readRange(value);
  const [from, to] = draft;
  const next = readRange(from + "/" + to);
  // Days have no time zone: UTC on both sides keeps the day that was picked.
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  function toggle() {
    setDraft(range ?? ["", ""]);
    setOpen(!open);
  }
  function apply(event: FormEvent) {
    event.preventDefault();
    if (!next) return;
    setOpen(false);
    onChange(next.join("/"));
  }
  return (
    <>
      <button type="button" aria-pressed={!!range} aria-expanded={open} onClick={toggle}>
        {range ? range.map((d) => format.format(day(d))).join(" – ") : labels.custom ?? "Custom"}
      </button>
      {open && (
        <form className="or-range" onSubmit={apply}>
          <label>
            {labels.from ?? "From"}{" "}
            <input type="date" required value={from} max={to || undefined}
              onChange={(e) => setDraft([e.target.value, to])} />
          </label>
          <label>
            {labels.to ?? "To"}{" "}
            <input type="date" required value={to} min={from || undefined}
              onChange={(e) => setDraft([from, e.target.value])} />
          </label>
          <button type="submit" disabled={!next}>{labels.apply ?? "Apply"}</button>
        </form>
      )}
    </>
  );
}

// What a filter is set with: one choice of several, some of them, words to look for, or days.
import { useEffect, useRef, useState } from "react";
import { field, record, text, type Grid, type Panel } from "./data.js";
import { Filter } from "./layout.js";
import { DateRange } from "./range.js";
import type { Param } from "./registry.js";

/**
 * What there is to pick from in a filter: what every query that has a rule for it takes. `all`: all of them at once.
 * `custom`: any two days, too. `multiple`: several of them. `none`: what it's set to with none of them picked.
 */
export function choicesOf({ id, data }: Panel, { datasets, panels }: Pick<Grid, "datasets" | "panels">) {
  const values = Array.isArray(data?.values) ? data.values.filter((v): v is string => typeof v === "string") : [];
  const rules = Object.values(datasets)
    .map((ds) => field(field(field(ds, "source"), "rules"), id))
    .concat(panels.map((p) => field(p.query?.rules, id)))
    .filter(record);
  const time = data?.kind === "time";
  // A query that takes one value can't be asked for several.
  const lists = rules.some((r) => record(r.items));
  const multiple = !time && data?.multiple === true && rules.every((r) => record(r.items));
  const enumOf = (r: Record<string, unknown>) => (record(r.items) ? r.items.enum : r.enum);
  const all = !time && rules.every((r) => (record(r.items) ? !(Number(r.minItems) > 0) : Array.isArray(r.enum) && r.enum.includes(null)));
  return {
    values: values.filter((v) => rules.every((r) => { const some = enumOf(r); return !Array.isArray(some) || some.includes(v); })),
    all: all ? (typeof data?.all === "string" ? data.all : "All") : undefined,
    // A rule that lists its values allows no other period.
    custom: time && data.custom === true && rules.every((r) => !Array.isArray(r.enum)),
    multiple,
    // A query that's asked for words takes none of them as "", as its rule is for text.
    none: lists ? ([] as readonly string[]) : data?.kind === "search" && rules.length ? "" : null,
    search: data?.kind === "search",
  };
}

export type SearchFilterProps = { label: string; value?: string | null; hint?: string; onChange: (value: string | null) => void };
const PAUSE = 350;
/** Words to look for. They're set once nothing's been typed for a moment, or with Enter. */
export function SearchFilter({ label, value, hint, onChange }: SearchFilterProps) {
  const now = value ?? "";
  const [typed, type] = useState<{ words: string; of: string }>();
  // The space after a word that's set already is the start of the next one.
  const words = typed && (typed.of === now || typed.words.trim() === now) ? typed.words : now;
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => () => clearTimeout(wait.current), []);
  const set = (words: string) => {
    clearTimeout(wait.current);
    if (words.trim() !== now) change.current(words.trim() || null);
  };
  return (
    <form
      className="or-filter or-search"
      role="search"
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        set(words);
      }}
    >
      <input
        type="search"
        aria-label={label}
        placeholder={hint ?? label}
        maxLength={200}
        autoComplete="off"
        value={words}
        onChange={(event) => {
          const next = event.target.value;
          type({ words: next, of: now });
          clearTimeout(wait.current);
          wait.current = setTimeout(() => set(next), PAUSE);
        }}
        onBlur={() => set(words)}
      />
    </form>
  );
}

export type MultiFilterProps = {
  label: string;
  values: readonly string[];
  picked: readonly string[];
  /** Omit or pass null where at least one has to be picked. */
  all?: string | number | null;
  onChange: (picked: readonly string[]) => void;
};
/** Several of its values at once, each on or off. None of them is all of them. */
export function MultiFilter({ label, values, picked, all, onChange }: MultiFilterProps) {
  const on = values.filter((v) => picked.includes(v));
  return (
    <div className="or-filter" role="group" aria-label={label} data-multiple="">
      {all != null && (
        <button type="button" data-all="" aria-pressed={!on.length} onClick={() => onChange([])}>
          {all}
        </button>
      )}
      {values.map((v, i) => {
        const has = on.includes(v);
        const last = has && on.length === 1 && all == null;
        return (
          <button type="button" key={i} aria-pressed={has} disabled={last} onClick={() => onChange(has ? on.filter((one) => one !== v) : values.filter((one) => one === v || on.includes(one)))}>
            {v}
          </button>
        );
      })}
    </div>
  );
}

export type Choices = Omit<ReturnType<typeof choicesOf>, "all"> & { all?: string | number };
export function PanelFilter({ panel, choices, value, onChange }: { panel: Panel; choices: Choices; value: unknown; onChange: (value: Param) => void }) {
  const label = panel.title || panel.id;
  const { values, all, custom, multiple, none, search } = choices;
  const one = typeof value === "string" ? value : Array.isArray(value) && value.length === 1 ? String(value[0]) : null;
  if (search) return <SearchFilter label={label} value={one} hint={text(panel.data?.hint) || undefined} onChange={(words) => onChange(words ?? none)} />;
  if (multiple) {
    const picked = Array.isArray(value) ? value.map(String) : one === null ? [] : [one];
    return <MultiFilter label={label} values={values} picked={picked} all={all} onChange={(some) => onChange(some.length ? some : none)} />;
  }
  return (
    <Filter label={label} values={values} value={one} all={all} onChange={(value) => onChange(typeof none !== "object" || !none ? value : value === null ? none : [value])}>
      {custom && <DateRange value={one} onChange={onChange} />}
    </Filter>
  );
}

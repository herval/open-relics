import { Fragment, type CSSProperties, type ReactNode } from "react";

type Placement = { id: string; stack?: string | null; width?: string | null; type?: string };
const spans = new Map([["quarter", 3], ["third", 4], ["half", 6], ["two-thirds", 8], ["full", 12]]);
/** How many of the grid's 12 columns a panel takes. In a stack, the first one's say so for all. */
export const spanOf = ({ width, type }: Omit<Placement, "id">): number =>
  spans.get(width ?? "") ?? (type === "metric" ? 3 : 6);

/** Stack order follows the first occurrence of each group, including non-adjacent members. */
export function groupPanels<T extends Placement>(panels: readonly T[]): T[][] {
  const stacks = new Map<string, T[]>();
  const groups: T[][] = [];
  for (const panel of panels) {
    const group = panel.stack && stacks.get(panel.stack);
    if (group) group.push(panel);
    else {
      const list = [panel];
      groups.push(list);
      if (panel.stack) stacks.set(panel.stack, list);
    }
  }
  return groups;
}

export type DashboardGridProps<T extends Placement> = {
  panels: readonly T[];
  renderPanel: (panel: T, stacked: boolean, span: number) => ReactNode;
  className?: string;
  stackClassName?: string;
  children?: ReactNode;
};

export function DashboardGrid<T extends Placement>({
  panels, renderPanel, className = "or-grid", stackClassName = "or-stack", children,
}: DashboardGridProps<T>) {
  return (
    <div className={className}>
      {groupPanels(panels).map((group) => {
        const first = group[0];
        const span = spanOf(first);
        const cards = group.map((p) =>
          <Fragment key={p.id}>{renderPanel(p, !!first.stack, span)}</Fragment>
        );
        return first.stack ? (
          <div key={"stack:" + first.stack} className={stackClassName} data-span={span}
            style={{ "--span": span } as CSSProperties}>{cards}</div>
        ) : <Fragment key={"panel:" + first.id}>{cards}</Fragment>;
      })}
      {children}
    </div>
  );
}

export type FilterProps = {
  label: string;
  values: readonly string[];
  value?: string | null;
  /** Omit or pass null for filters where selection is required. */
  all?: ReactNode;
  onChange: (value: string | null) => void;
  format?: (value: string) => ReactNode;
  /** More controls in the same group, such as a DateRange. */
  children?: ReactNode;
};

export function Filter({ label, values, value, all, onChange, format, children }: FilterProps) {
  const choices = all == null ? values : [null, ...values];
  return (
    <div className="or-filter" role="group" aria-label={label}>
      {choices.map((v, i) => (
        <button type="button" key={i} aria-pressed={(value ?? null) === v} onClick={() => onChange(v)}>
          {v === null ? all : format?.(v) ?? v}
        </button>
      ))}
      {children}
    </div>
  );
}

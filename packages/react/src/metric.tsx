import type { ReactNode } from "react";

export type MetricProps = {
  label?: ReactNode;
  value?: string | number | null;
  unit?: string | number;
  change?: string | number;
  tone?: "positive" | "negative" | "neutral";
  comparison?: ReactNode;
  extra?: ReactNode;
  series?: readonly (number | null)[];
};

export function Metric({ label, value, unit, change, tone = "neutral", comparison, extra, series }: MetricProps) {
  const missing = value == null || value === "";
  return (
    <div className="or-metric">
      {label != null && <div className="or-label">{label}</div>}
      <div className="or-figure">
        {missing ? "—" : value}
        {!missing && unit != null && <span className="or-unit">{unit}</span>}
      </div>
      {(change != null || comparison != null) && (
        <div className="or-detail">
          {change != null && <span data-tone={tone}>{change}</span>}
          {comparison != null && <span>{comparison}</span>}
        </div>
      )}
      {extra != null && <div className="or-extra">{extra}</div>}
      {series && <Sparkline values={series} />}
    </div>
  );
}

// Keep the horizontal spacing of missing observations. Restart the line after a gap.
export function Sparkline({ values }: { values: readonly (number | null)[] }) {
  const finite = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (finite.length < 2) return null;
  const max = finite.reduce((a, b) => Math.max(a, b));
  const min = finite.reduce((a, b) => Math.min(a, b));
  let start = true;
  let path = "";
  for (const [i, value] of values.entries()) {
    if (value === null || !Number.isFinite(value)) {
      start = true;
      continue;
    }
    const x = (i / (values.length - 1)) * 240;
    const y = max === min ? 18 : 33 - 30 * ((value - min) / (max - min));
    path += (start ? "M" : "L") + x.toFixed(2) + " " + y.toFixed(2);
    start = false;
  }
  if (!path.includes("L")) return null;
  return (
    <svg className="or-spark" viewBox="0 0 240 36" preserveAspectRatio="none" aria-hidden="true">
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

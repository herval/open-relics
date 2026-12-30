import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Panel } from "./data.js";
import { number, text } from "./files.js";
import { asApp } from "./own.js";
import type { Files, Frame, Host, PanelData } from "./registry.js";

export type TextBlockProps = { children: ReactNode; collapseAfterRem?: number; className?: string };

/** Measure the rendered content so images, rich text and the reader's text size count. */
export function TextBlock({ children, collapseAfterRem, className = "or-prose" }: TextBlockProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !collapseAfterRem || typeof ResizeObserver === "undefined") return;
    const measure = () => setOver(el.offsetHeight > collapseAfterRem * parseFloat(getComputedStyle(el.ownerDocument.documentElement).fontSize));
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [collapseAfterRem]);
  const content = <div className={className} ref={ref}>{children}</div>;
  if (!collapseAfterRem) return content;
  return (
    <>
      <div className={over && !open ? "or-folded" : undefined}
        style={over && !open ? { maxHeight: collapseAfterRem + "rem" } : undefined}
        onFocus={() => setOpen(true)}>
        {content}
      </div>
      {over && <button type="button" className="or-expand" aria-expanded={open}
        onClick={() => setOpen(!open)}>{open ? "Show less" : "Read more"}</button>}
    </>
  );
}

export function Live({ frame, host }: { frame: Extract<Frame, { kind: "live" | "embed" }>; host?: Host }) {
  const output = host?.renderFrame?.(frame);
  if (output === undefined) return <span role="status">Live block unavailable.</span>;
  return <>{asApp(output, "span")}</>;
}

export type HtmlPanelProps = {
  panel: Pick<Panel, "id" | "title">;
  data: PanelData;
  files?: Files;
  host?: Host;
};

export function HtmlPanel({ panel, data, files = {}, host }: HtmlPanelProps) {
  return (
    <Live host={host} frame={{
      kind: "live", files, title: panel.title ?? panel.id, path: panel.id,
      html: text(data.html), css: text(data.css), js: text(data.js),
      data: data.data, height: number(data.height, 300),
    }} />
  );
}

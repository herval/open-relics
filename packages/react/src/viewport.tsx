import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from "react";

export type Box = { x: number; y: number; w: number; h: number };
export function bounds(boxes: Box[]): Box {
  if (!boxes.length) return { x: 0, y: 0, w: 1, h: 1 };
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y));
  const w = Math.max(...boxes.map((b) => b.x + b.w)) - x;
  const h = Math.max(...boxes.map((b) => b.y + b.h)) - y;
  return { x, y, w: Math.max(1, w), h: Math.max(1, h) };
}
export const place = ({ x, y, w, h }: Box): CSSProperties => ({
  position: "absolute",
  left: x,
  top: y,
  width: w,
  height: h,
});

export function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, set] = useState({ w: 900, h: 520 });
  useEffect(() => {
    const el = ref.current!;
    function measure() {
      set({ w: el.clientWidth, h: el.clientHeight });
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

export function Fit({ width, height, children }: { width: number; height: number; children: ReactNode }) {
  const { ref, w, h } = useSize();
  const scale = Math.min(w / width, h / height);
  return (
    <div className="or-fit" ref={ref}>
      <div style={{ width, height, transform: "translate(-50%, -50%) scale(" + scale + ")" }}>{children}</div>
    </div>
  );
}

export function Viewport({ children, boxes, label }: { children: ReactNode; boxes: Box[]; label: string }) {
  const { ref, w, h } = useSize();
  const box = bounds(boxes);
  const start = { x: 0, y: 0, zoom: 1 };
  const [view, move] = useState(start);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const fit = Math.max(0.00001, Math.min(1, (w - 42) / box.w, (h - 52) / box.h));
  const scale = fit * view.zoom;
  function zoom(by: number) {
    move((v) => {
      const z = Math.min(Math.max(8, 2 / fit), Math.max(0.3, v.zoom * by));
      return { zoom: z, x: (v.x * z) / v.zoom, y: (v.y * z) / v.zoom };
    });
  }
  const left = w / 2 + view.x - (box.x + box.w / 2) * scale;
  const top = h / 2 + view.y - (box.y + box.h / 2) * scale;
  return (
    <div
      className="or-viewport"
      ref={ref}
      role="region"
      tabIndex={0}
      aria-label={label}
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as Element).closest("button,a,select,input,summary,iframe")) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, x: e.clientX - view.x, y: e.clientY - view.y };
      }}
      onPointerMove={(e) => {
        if (drag.current?.id !== e.pointerId) return;
        move({ ...view, x: e.clientX - drag.current.x, y: e.clientY - drag.current.y });
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        const offsets: Record<string, number[]> = {
          ArrowLeft: [48, 0],
          ArrowRight: [-48, 0],
          ArrowUp: [0, 48],
          ArrowDown: [0, -48],
        };
        if (e.key === "+" || e.key === "=") zoom(1.3);
        else if (e.key === "-") zoom(1 / 1.3);
        else if (e.key === "0") move(start);
        else if (Object.hasOwn(offsets, e.key)) {
          const [x, y] = offsets[e.key];
          move({ ...view, x: view.x + x, y: view.y + y });
        } else return;
        e.preventDefault();
      }}
    >
      <div className="or-plane" style={{ left, top, transform: "scale(" + scale + ")" }}>
        {children}
      </div>
      <div className="or-tools or-zoom">
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoom(1 / 1.3)}>
          −
        </button>
        <button type="button" aria-label="Fit" title="Fit" onClick={() => move(start)}>
          {Math.round(scale * 100)}%
        </button>
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoom(1.3)}>
          +
        </button>
      </div>
    </div>
  );
}

export function Picker({
  items,
  current,
  select,
  label,
}: {
  items: { id: string; name: string }[];
  current: string;
  select: (id: string) => void;
  label: string;
}) {
  if (items.length < 2) return null;
  if (items.length > 5)
    return (
      <select className="or-picker" aria-label={label} value={current} onChange={(e) => select(e.target.value)}>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
    );
  return (
    <div role="group" aria-label={label} className="or-tools or-picker">
      {items.map((item) => (
        <button key={item.id} type="button" aria-pressed={current === item.id} onClick={() => select(item.id)}>
          {item.name}
        </button>
      ))}
    </div>
  );
}

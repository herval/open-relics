import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { componentPage } from "./component-page.js";
import { inWords, type DesignPart } from "./design-data.js";
import type { Files, Host } from "./registry.js";
import { Still, type Look, type Said } from "./still.js";

/** What every component of a system is drawn with. */
export type Kit = {
  files: Files;
  /** The same, with the styles as a still has them. */
  stills: Files;
  host?: Host;
  tokens: Look;
  bundle: Look;
  libraries: readonly string[];
  kept: Map<string, Promise<string>>;
};

const widest = 1200; // One that says no width has the room there is, up to this.
// One with a size of its own, such as a poster, keeps it. Any other gets the height it needs, where its words wrap too.
const heightOf = (part: DesignPart, said: number) => (part.width && part.height) || Math.max(part.height, said) || 160;

/**
 * A component's preview, at the size it says and made smaller where there's less room. It's a still, unless the host opens
 * a frame for it. It's drawn once it's near.
 */
export function Preview({ part, theme, ground, kit }: { part: DesignPart; theme: string; ground: string; kit: Kit }) {
  const { files, host, libraries, kept } = kit;
  const path = `components/${part.name}/preview.html`;
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [near, setNear] = useState(false);
  useLayoutEffect(() => {
    const el = box.current!;
    const size = new ResizeObserver(() => setRoom(el.clientWidth));
    const sight = new IntersectionObserver((seen) => seen.some((one) => one.isIntersecting) && setNear(true), {
      rootMargin: "600px",
    });
    size.observe(el);
    sight.observe(el);
    return () => {
      size.disconnect();
      sight.disconnect();
    };
  }, []);

  const last = useRef<Said>({ height: 0, wide: 0 });
  const [said, setSaid] = useState(last.current);
  const grown = useRef<number[]>([]);
  const fixed = useRef(false);
  const tell = useCallback(
    ({ height, wide, ground }: Said) => {
      const was = last.current;
      const next = { ...was, ground };
      if (wide > 0) next.wide = Math.min(2400, Math.round(wide));
      if (height > 0 && Math.abs(was.height - height) > 1 && !fixed.current) {
        next.height = Math.min(6000, Math.round(height));
        if (next.height > heightOf(part, was.height)) grown.current.push(next.height);
        // One that's always a little taller than the box it's in would grow with it for ever. It stays as it first was.
        fixed.current = grown.current.length > 6;
        if (fixed.current) next.height = grown.current[0];
      }
      if (next.height === was.height && next.wide === was.wide && next.ground === was.ground) return;
      last.current = next;
      setSaid(next);
    },
    [part],
  );
  useEffect(() => {
    grown.current = [];
  }, [theme, room]);

  const renderFrame = host?.renderFrame;
  const [page, setPage] = useState<{ html: string; theme: string }>();
  useEffect(() => {
    if (!near || !renderFrame) return;
    let wanted = true;
    componentPage(path, { files, host, libraries, theme, kept })
      .catch(() => "")
      .then((html) => wanted && setPage({ html, theme }));
    return () => {
      wanted = false;
    };
    // The frame is told of another theme, so it isn't opened again for one.
  }, [near, path, files, renderFrame, host?.assetUrl, libraries, kept]);
  const opened = useCallback(() => box.current?.querySelector("iframe")?.contentWindow, []);
  const now = useRef(theme);
  useEffect(() => {
    now.current = theme;
    opened()?.postMessage({ relic: 1, type: "theme", theme }, "*");
  }, [theme, opened]);
  useEffect(() => {
    const view = page?.html && box.current!.ownerDocument.defaultView;
    if (!view) return;
    function hear({ source, data }: MessageEvent) {
      const frame = source && opened();
      if (!frame || source !== frame || data?.relic !== 1 || data.type !== "size") return;
      tell({ height: Number(data.height) || 0, wide: Number(data.wide) || 0 });
      // It may have been picked while the frame was opening.
      if (now.current !== page!.theme) frame.postMessage({ relic: 1, type: "theme", theme: now.current }, "*");
    }
    view.addEventListener("message", hear);
    return () => view.removeEventListener("message", hear);
  }, [page, tell, opened]);

  const width = part.width || Math.max(said.wide, Math.min(room, widest));
  const height = heightOf(part, said.height);
  const scale = room > 0 && width > room ? room / width : 1;
  const frame =
    page?.html &&
    renderFrame?.({
      kind: "component",
      path,
      files,
      title: inWords(part.name),
      ...page,
      width: part.width || undefined,
      height: part.height || undefined,
    });
  // A frame that's on its way has nothing in its place.
  const still = near && room > 0 && (!renderFrame || (page && (!page.html || frame === undefined)));
  return (
    <div
      className="or-ds-stage"
      ref={box}
      style={{ height: Math.ceil(height * scale), background: (still && said.ground) || ground }}
    >
      <div className="or-ds-fit" style={{ width, height, transform: scale < 1 ? `scale(${scale})` : undefined }}>
        {frame}
        {still && (
          <Still
            path={path}
            theme={theme}
            sized={!!part.height}
            tell={tell}
            files={kit.stills}
            host={host}
            tokens={kit.tokens}
            bundle={kit.bundle}
          />
        )}
      </div>
    </div>
  );
}

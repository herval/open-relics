import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { componentPage } from "./component-page.js";
import { inWords, type DesignPart } from "./design-data.js";
import { sizer, type Asked, type Size } from "./preview-size.js";
import type { Files, Host } from "./registry.js";
import { Still, type Look, type Said } from "./still.js";

/** What every component of a system is drawn with. */
export type Kit = {
  files: Files;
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

  const renderFrame = host?.renderFrame;
  // `id` tells one page from the next: another gets a frame of its own, or the app's Back button would go to the last one.
  const [page, setPage] = useState<{ html: string; theme: string; id: number }>();
  useEffect(() => {
    if (!near || !renderFrame) return;
    let wanted = true;
    componentPage(path, { files, host, libraries, theme, kept })
      .catch(() => "")
      .then((html) => wanted && setPage((was) => (was?.html === html ? was : { html, theme, id: (was?.id ?? 0) + 1 })));
    return () => {
      wanted = false;
    };
    // The frame is told of another theme, so it isn't opened again for one.
  }, [near, path, files, renderFrame, host?.assetUrl, libraries, kept]);

  const [size, setSize] = useState<Size>({ height: 0, wide: 0 });
  const [{ ground: own, partly }, setLook] = useState<Partial<Said>>({});
  const [sizes] = useState(() => sizer(setSize));
  const drawn = renderFrame ? page : files;
  useLayoutEffect(() => {
    sizes.again();
    return sizes.stop;
  }, [sizes, room, drawn]);
  const hears = useCallback((said: Asked) => sizes.hear(said, (height) => heightOf(part, height)), [sizes, part]);
  const tell = useCallback(
    (said: Said) => {
      hears(said);
      setLook((was) => (was.ground === said.ground && was.partly === said.partly ? was : said));
    },
    [hears],
  );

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
      const [height, wide, tall] = [data.height, data.wide, data.window].map((value) => Number(value) || 0);
      hears({ height, wide, window: tall || undefined });
      // It may have been picked while the frame was opening.
      if (now.current !== page!.theme) frame.postMessage({ relic: 1, type: "theme", theme: now.current }, "*");
    }
    view.addEventListener("message", hear);
    return () => view.removeEventListener("message", hear);
  }, [page, hears, opened]);

  const width = part.width || Math.max(size.wide, Math.min(room, widest));
  const height = heightOf(part, size.height);
  const scale = room > 0 && width > room ? room / width : 1;
  const frame =
    page?.html &&
    renderFrame?.({
      kind: "component",
      path,
      files,
      title: inWords(part.name),
      html: page.html,
      theme: page.theme,
      width: part.width || undefined,
      height: part.height || undefined,
    });
  // A frame that's on its way has nothing in its place.
  const still = near && room > 0 && (!renderFrame || (page && (!page.html || frame === undefined)));
  return (
    <>
      <div className="or-ds-stage" ref={box} style={{ height: Math.ceil(height * scale), background: (still && own) || ground }}>
        <div className="or-ds-fit" style={{ width, height, transform: scale < 1 ? `scale(${scale})` : undefined }}>
          {frame && <Fragment key={page.id}>{frame}</Fragment>}
          {still && (
            <Still
              path={path}
              theme={theme}
              sized={!!part.height}
              tell={tell}
              files={files}
              host={host}
              tokens={kit.tokens}
              bundle={kit.bundle}
            />
          )}
        </div>
      </div>
      {still && partly && <p className="or-ds-note">Part of this is drawn by a script, which doesn’t run here.</p>}
    </>
  );
}

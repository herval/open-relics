import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { useAppTheme } from "./app-theme.js";
import { designLook, mixed, themesOf, type DesignLook, type TypeStyle } from "./design-look.js";
import { designStyles } from "./design.js";
import { faceNames, loadFaces, withFaces } from "./faces.js";
import { followed, themeSaid } from "./followed.js";
import type { Files, Host } from "./registry.js";

// What the readers' styles go by: readers.css and those beside it take the app's own the same way.
function variables(look: DesignLook, named: (family: string) => string) {
  const vars: Record<string, string> = {};
  const { paint, type } = look;
  if (paint) {
    const { ground, text, card, muted, line, accent, action, positive, negative, warning, series } = paint;
    Object.assign(vars, {
      "--or-workspace": ground,
      "--or-text": text,
      "--or-card": card,
      "--or-muted": muted,
      "--or-border": line,
      "--or-accent": accent,
      "--or-action": action,
      "--or-on-action": paint["on-action"],
      "--or-positive": positive,
      "--or-negative": negative,
      "--or-warning": warning,
      // For what says no color of its own. In an app that gives colors, and no system, these stay the reader's.
      "--or-own-fill": card,
      "--or-own-ink": text,
      "--or-own-edge": muted,
      "--or-own-head": mixed(text, 8, card),
      "--or-own-chip": mixed(text, 12, "transparent"),
    });
    series.forEach((one, i) => (vars["--or-series-" + (i + 1)] = one));
  }
  for (const [part, style] of Object.entries(type) as [string, TypeStyle][])
    for (const [key, value] of Object.entries(style)) vars[`--or-${part}-${key}`] = key === "font-family" ? named(value) : value;
  if (look.code) vars["--or-code"] = named(look.code);
  if (look.radius) vars["--or-radius"] = look.radius;
  return vars;
}

type Props = { files: Files; host?: Host; still?: boolean; children: ReactNode };
function InDesign({ at, files, host, still, children }: Props & { at: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const app = useAppTheme(ref, host);
  const css = files[at + "/tokens.css"];
  const said = themeSaid(files);
  const look = useMemo(() => {
    const themes = themesOf(css);
    const theme = themes.find((name) => name === said) ?? (still ? undefined : themes.find((name) => name.toLowerCase() === app));
    return designLook(css, theme);
  }, [css, said, app, still]);
  const { faces } = useMemo(() => designStyles(files, host), [files, host]);
  const names = faceNames(faces);
  const fonts = [...names.values()].join();
  useEffect(() => (look ? loadFaces(ref.current!.ownerDocument, faces) : undefined), [fonts, !look]);
  // The document has each under a name of its own.
  const named = (family: string) => withFaces(`{font-family:${family}`, names).slice("{font-family:".length);
  const { paint, type, code, radius } = look ?? { type: {} };
  return (
    <div className="or-in-app" ref={ref}>
      <div
        className="or-designed"
        data-paint={paint && (paint.dark ? "dark" : "light")}
        data-has={[...Object.keys(type), code && "code", radius && "radius"].filter(Boolean).join(" ") || undefined}
        style={look && (variables(look, named) as CSSProperties)}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * A doc, a sheet, a whiteboard or a dashboard in the look of the design system that it follows, or as it is where it
 * follows none. It's in the app's light or dark, or, `still`, in the system's first theme, unless it names one itself.
 */
export function Designed({ files, children, ...rest }: Props) {
  const at = useMemo(() => followed(files), [files]);
  return at ? (
    <InDesign at={at} files={files} {...rest}>
      {children}
    </InDesign>
  ) : (
    children
  );
}

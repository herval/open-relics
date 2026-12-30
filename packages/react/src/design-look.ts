// What a doc, a sheet, a whiteboard and a dashboard take from the design system that they follow. They have no CSS of
// their own: a reader draws them, in the app's own page. So the system's tokens.css never goes there. Its group of tokens
// called `relic` says which value is for what, and each is taken only where it is what it should be.

import type { CssNode } from "css-tree";
import generate from "css-tree/generator";
import { contrast, isLight } from "./colors.js";
import { parsed } from "./style.js";

export type TypeStyle = Partial<Record<"font-family" | "font-size" | "font-weight" | "letter-spacing" | "line-height", string>>;
export type Paint = Record<
  "ground" | "text" | "card" | "muted" | "line" | "accent" | "action" | "on-action" | "positive" | "negative" | "warning",
  string
>;
/** Colors come all together: words of one system on another's ground may not be readable. */
export type DesignLook = {
  paint?: Paint & { dark: boolean; series: string[] };
  type: { title?: TypeStyle; heading?: TypeStyle; body?: TypeStyle };
  code?: string;
  radius?: string;
};

/* ---------- what each value has to be ---------- */

// Each gives the value as it's drawn with, or nothing.
type Take = (value: string) => string | undefined;
const like =
  (pattern: RegExp): Take =>
  (value) =>
    pattern.test(value) ? value : undefined;
const color = like(
  /^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([\w\s.,%/+-]{1,100}\)|white|black)$/i,
);
const family = `(?:"[^"\\\\;{}<>()]{1,100}"|[a-z_-][\\w-]*(?: [a-z_-][\\w-]*)*)`;
const families = like(new RegExp(`^${family}(?:, ?${family})*$`, "i"));
// A rem is 16px, whatever the app has it be in its own page.
const sized =
  (least: number, most: number): Take =>
  (value) => {
    const [, n, unit] = /^(-?\d*\.?\d+)(px|rem)?$/.exec(value) ?? [];
    const px = Number(n) * (unit === "rem" ? 16 : 1);
    return (unit || px === 0) && px >= least && px <= most ? Number(px.toFixed(3)) + "px" : undefined;
  };
const between =
  (least: number, most: number): Take =>
  (value) =>
    /^\d*\.?\d+$/.test(value) && Number(value) >= least && Number(value) <= most ? value : undefined;
const styled: Record<keyof TypeStyle, Take> = {
  "font-family": families,
  "font-size": sized(6, 200),
  "font-weight": between(1, 1000),
  "letter-spacing": sized(-20, 20),
  "line-height": between(0.7, 4),
};

/* ---------- what tokens.css says ---------- */

const parts = ["title", "heading", "body"] as const;
const place = /^(?::root|html)?(?:\[data-theme=(?:"([\w-]+)"|([\w-]+))\])?(?: ?\.relic-(title|heading|body))?$/;
type Said = Map<string, string>;

// What it says in a theme, by name: its variables, and those type styles. Whatever it says later goes over what it said.
function saidIn(css: string, theme: string | undefined) {
  const vars: Said = new Map();
  const styles = { title: new Map() as Said, heading: new Map() as Said, body: new Map() as Said };
  function take(rules: Iterable<CssNode>) {
    for (const rule of rules) {
      if (rule.type === "Atrule" && rule.name.toLowerCase() === "layer" && rule.block) take(rule.block.children);
      if (rule.type !== "Rule" || rule.prelude.type !== "SelectorList") continue;
      for (const selector of rule.prelude.children) {
        const [all, quoted, bare, part] = place.exec(generate(selector)) ?? [];
        if (!all || (quoted ?? bare ?? theme) !== theme) continue;
        const to = part ? styles[part as "title"] : vars;
        for (const node of rule.block.children)
          if (node.type === "Declaration") to.set(node.property, generate(node.value).trim());
      }
    }
  }
  try {
    const ast = parsed(css, "stylesheet");
    if (ast.type === "StyleSheet") take(ast.children);
  } catch {
    /* One that can't be read says nothing. */
  }
  return { vars, styles };
}

// Values with each var() in them followed. One that isn't there, or goes round to itself, is none.
function follow(vars: Said) {
  const known = new Map<string, string | undefined>();
  let deep = 0;
  function plain(value = ""): string | undefined {
    let whole = value !== "" && value.length < 2000 && deep < 200;
    const out = !whole
      ? ""
      : value.replace(/var\((--(?:[\w-]|\\.)+)(?:,([^()]*))?\)/g, (_, name: string, or?: string) => {
          if (!known.has(name)) {
            known.set(name, undefined);
            deep++;
            known.set(name, plain(vars.get(name)));
            deep--;
          }
          const is = known.get(name) ?? plain(or?.trim());
          whole &&= is !== undefined;
          return is ?? "";
        });
    return whole && out.length < 2000 ? out : undefined;
  }
  return plain;
}

/** The themes it has, by name. The one it's in with no name is the first of the system's. */
export const themesOf = (css: string) => [
  ...new Set([...css.matchAll(/\[data-theme=["']?([A-Za-z0-9_-]{1,64})/g)].map(([, name]) => name)),
];

/** Between two colors, for what a system doesn't say. */
export const mixed = (one: string, share: number, other: string) => `color-mix(in srgb, ${one} ${share}%, ${other})`;
// What a see-through color comes to on the ground. A chart would show through the note that lies over it, and words on a
// button are told by what's seen.
function solid(color: string, ground: string) {
  const [, hex, end] = /^(#[\da-f]{3}(?:[\da-f]{3})?)([\da-f]{1,2})$/i.exec(color) ?? [];
  if (hex) return mixed(hex, Math.round(parseInt(end.padEnd(2, end), 16) / 0.255) / 10, ground);
  const [, full, share, unit] = /^(\w+\((?:[^,/]+|(?:[^,/]+,){2}[^,/]+))[,/] ?([\d.]+)(%?)\)$/.exec(color) ?? [];
  return full ? mixed(full.trim() + ")", Number(share) * (unit ? 1 : 100), ground) : color;
}
// A reader's own, that read on a light ground and on a dark one.
const own = {
  light: { positive: "#147454", negative: "#b32928", warning: "#805600" },
  dark: { positive: "#5fd09a", negative: "#ff8b78", warning: "#f0bb58" },
};

/** What the system gives in a theme, the first with none. Nothing where it gives none of this. */
export function designLook(css: string, theme?: string): DesignLook | undefined {
  const { vars, styles } = saidIn(css, theme);
  const plain = follow(vars);
  const take = (name: string, as: Take) => as(plain(vars.get("--relic-" + name)) ?? "");
  const paint = (name: string) => take(name, color);

  const look: DesignLook = { type: {} };
  const [ground, text] = [paint("ground"), paint("text")];
  if (ground && text) {
    const dark = !isLight(ground);
    const accent = paint("accent") ?? text;
    const action = solid(paint("action") ?? accent, ground);
    const series: string[] = [];
    for (let one = paint("series-1"); one && series.length < 8; one = paint("series-" + (series.length + 1))) series.push(one);
    look.paint = {
      dark,
      ground,
      text,
      card: solid(paint("card") ?? ground, ground),
      muted: paint("muted") ?? mixed(text, 72, ground),
      line: paint("line") ?? mixed(text, 18, ground),
      accent,
      action,
      "on-action": paint("on-action") ?? (contrast(text, action) > contrast(ground, action) ? text : ground),
      positive: paint("positive") ?? own[dark ? "dark" : "light"].positive,
      negative: paint("negative") ?? own[dark ? "dark" : "light"].negative,
      warning: paint("warning") ?? own[dark ? "dark" : "light"].warning,
      series,
    };
  }
  for (const part of parts) {
    const style: TypeStyle = {};
    for (const key of Object.keys(styled) as (keyof TypeStyle)[]) {
      const value = styled[key](plain(styles[part].get(key)) ?? "");
      if (value) style[key] = value;
    }
    if (Object.keys(style).length) look.type[part] = style;
  }
  look.code = take("code", families);
  look.radius = take("radius", sized(0, 80));
  return look.paint || Object.keys(look.type).length || look.code || look.radius ? look : undefined;
}

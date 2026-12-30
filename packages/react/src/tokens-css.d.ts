// scripts/tokens-css.mjs has the code. build-tokens.mjs puts it beside the rest of the package.

export interface Token {
  /** Its path, joined by dots. */
  id: string;
  path: string[];
  /** Its name in CSS, without the dashes or the dot in front. */
  name: string;
  type?: string;
  about: string;
  /** What it says in CSS. Nothing where it can't be used. */
  says?: string;
  /** What it comes to, with every alias followed. */
  comes?: string;
  deprecated?: unknown;
  /** What it has under "open-relics" in $extensions. */
  more?: { css?: unknown; sample?: unknown; fontStyle?: unknown };
}
export interface TokensCss {
  css: string;
  /** What can't be used, each in a sentence without its full stop. */
  problems: string[];
  /** The first is the default. */
  themes: string[];
  /** As they are in the first theme. */
  tokens: Token[];
  /** Each theme's, by id. */
  by?: Record<string, Map<string, Token>>;
}
/** A design system's tokens as CSS. Each value is checked by its type, so none can say more than its own declaration. */
export function tokensCss(system: {
  tokens: unknown;
  resolver?: unknown;
  /** Another JSON file of the package that the resolver names. */
  read?: (path: string) => unknown;
  fonts?: unknown;
  title?: string;
}): TokensCss;
/** What a tokens.css says, by selector and name, to compare two. */
export function cssSays(css: string): Record<string, string | true>;

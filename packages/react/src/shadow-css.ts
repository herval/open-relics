// What HTML is drawn with in a shadow tree before its own rules. The same where a package is read, exported and edited.

// A shadow tree has no <html> or <body>: there's an element for each. A rule finds those by their class, and weighs as much
// as with the names (`:not(i)`), so that `body h2` gives way to `.title` as in any page.
export const inShadow = (selector: string) =>
  selector
    .replace(/:root\b/gi, ".or-root")
    .replace(/(^|[\s,>+~(])html(?![\w-])/gi, "$1:where(.or-root):not(i)")
    .replace(/(^|[\s,>+~(])body(?![\w-])/gi, "$1:where(.or-body):not(i)");
export const rootCss = ":where(.or-root){display:contents} img,video{max-width:100%} *{box-sizing:border-box}";

// A slide's <x-shape>, by the element it's drawn as and what says its kind.
export const shapeCss = (shape: string, kind: string) => {
  const cut = (name: string, points: string) => `${shape}[${kind}=${name}]{clip-path:polygon(${points})}`;
  return (
    `${shape}{display:block;width:64px;height:32px;background:currentColor}` +
    `${shape}[${kind}=rounded]{border-radius:12px}${shape}[${kind}=ellipse]{border-radius:50%}${shape}[${kind}=line]{height:4px}` +
    cut("diamond", "50% 0,100% 50%,50% 100%,0 50%") +
    cut("arrow-right", "0 25%,60% 25%,60% 0,100% 50%,60% 100%,60% 75%,0 75%") +
    cut("arrow-left", "100% 25%,40% 25%,40% 0,0 50%,40% 100%,40% 75%,100% 75%") +
    cut("arrow-down", "25% 0,25% 60%,0 60%,50% 100%,100% 60%,75% 60%,75% 0") +
    cut("arrow-up", "25% 100%,25% 40%,0 40%,50% 0,100% 40%,75% 40%,75% 100%")
  );
};
export const slideCss =
  ":where(.or-body){display:contents}section{position:relative;overflow:hidden;width:100%;height:100%;background:white}";

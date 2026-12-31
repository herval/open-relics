// What a click on a panel asks the app that it's in. The words are the file's, with what was clicked put in them.
import { field, scalar, type Panel } from "./data.js";
import type { Host, Params } from "./registry.js";

/** What was clicked: a mark's label, name and value, or a row's cells by their columns' names. */
export type About = Readonly<Record<string, string | number>>;
/** `says`: the question about one of them, before anybody asks it. `shown`: its values as they're shown, where that's not as they are. */
export type Ask = { says: (shown: About) => string; send: (about: About, shown?: About) => void };

const LONGEST = 1000;
/** {Name} is what was clicked says for it, or else what the filter of that name is on. */
export function fillQuestion(template: string, about: About, params: Params): string {
  const said = template.replace(/\{([^{}]{1,120})\}/g, (_, name: string) => {
    const own = field(about, name);
    if (own !== undefined) return scalar(own) ? String(own) : "";
    const picked = field(params, name);
    if (Array.isArray(picked)) return picked.length ? picked.join(", ") : "all";
    return picked === null ? "all" : picked === undefined ? name : String(picked);
  });
  return said.replace(/\s+/g, " ").trim().slice(0, LONGEST);
}
/** undefined: the app takes no questions, or the panel asks none. */
export function askOf(template: unknown, panel: Panel, params: Params, host?: Host): Ask | undefined {
  if (typeof template !== "string" || !template.trim() || !(host?.ask || host?.draftMessage)) return undefined;
  const says = (about: About) => fillQuestion(template, about, params);
  return {
    says,
    send(about, shown = about) {
      const text = says(shown);
      if (host.ask) host.ask({ text, panelId: panel.id, params, about });
      else host.draftMessage?.(text);
    },
  };
}

// A canvas's screens and notes while they're edited, and what a change to them can't make of it.

import { Refused } from "../live.js";
import { applied, orderBack, orderIn, type Row, type RowChanges, type Rows } from "../rows.js";
import { Together } from "../together.js";
import { both, idsIn, isShared, ORDERS, pathOf } from "./codec.js";

const MOST = { notes: 1000, pages: 100 };

export class Store extends Together {
  protected override fit(rows: Rows, patch: RowChanges, back: boolean): RowChanges {
    const now = applied(rows, patch);
    for (const part of ["notes", "pages"] as const) {
      const count = idsIn(now, part).length;
      if (count > MOST[part] && count > idsIn(rows, part).length) throw new Refused(`A canvas holds up to ${MOST[part].toLocaleString("en")} ${part}.`);
    }
    if (!back) return patch;
    const out = { ...patch };
    for (const [at, part] of ORDERS) if (patch[at]) out[at] = orderBack(patch[at], orderIn(rows, at), (id) => now.has(pathOf(part, id)));
    return out;
  }
  protected override shares(path: string): boolean {
    return isShared(path);
  }
  protected override both(was: Row, one: Row, other: Row, lost?: () => void): Row {
    return both(was, one, other, lost);
  }
}

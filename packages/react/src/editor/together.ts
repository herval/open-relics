// What an editor has whose rows are more than one thing, such as a panel with its lines or a note with its words: two may
// change the same one at once, and it's what both made of it.

import { Live } from "./live.js";
import { difference, isObj, merged, same, type Row, type RowChange, type RowChanges, type Rows } from "./rows.js";

export abstract class Together extends Live {
  /** Whether a row is one of those. */
  protected abstract shares(path: string): boolean;
  /** What `one` and `other` both made of `was`. `lost` hears that some of the words in `one` aren't in it. */
  protected abstract both(was: Row, one: Row, other: Row, lost?: () => void): Row;

  // Only what was changed here is as it was: somebody else may have changed another line of the same row since.
  protected override back(rows: Rows, patch: RowChanges): RowChanges {
    const out: Record<string, RowChange> = { ...patch };
    for (const [path, change] of Object.entries(patch)) {
      const has = rows.get(path);
      if (!change || !("set" in change) || !change.over || !this.shares(path) || !isObj(has)) continue;
      const set = difference(has, this.both(change.over, merged(change.over, change.set), has));
      if (Object.keys(set).length) out[path] = { ...change, set };
      else delete out[path];
    }
    return out;
  }
  // What somebody else changed in a row, and what was changed in it here meanwhile.
  protected override mend(was: Rows, had: Rows, lost: () => void): RowChanges {
    const out: Record<string, RowChange> = {};
    for (const [path, theirs] of this.page) {
      const [before, mine, now] = [had.get(path), was.get(path), this.rows.get(path)];
      if (theirs === before || mine === before || !this.shares(path)) continue;
      if (!isObj(before) || !isObj(mine) || !isObj(theirs) || !isObj(now)) continue;
      const set = difference(now, this.both(before, mine, theirs, lost));
      if (Object.keys(set).length) out[path] = { set };
    }
    return out;
  }
  override take(patch: RowChanges, n: number, both?: number): void {
    const was = this.rows;
    super.take(patch, n, both);
    // What's typed in may be at another place in its row by now: what's typed next is a step by itself.
    if (Object.keys(patch).some((path) => this.shares(path) && !same(was.get(path), this.rows.get(path)))) this.apart();
  }
}

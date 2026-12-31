import type { ReactNode } from "react";

/** What an app draws itself, which has nothing of these styles on it (.or-own). Nothing, where it leaves that to us. */
export function asApp(drawn: ReactNode, As: "div" | "span" = "div"): ReactNode {
  return drawn == null ? drawn : <As className="or-own">{drawn}</As>;
}

/**
 * A number as people write one: 1,200 or $4.50 or 12 %, and 1.234,56 or 0,125 where a comma is before the decimals. null when
 * there's nothing, undefined when it isn't one.
 */
export function numberIn(typed: string): number | null | undefined {
  const said = typed.replace(/[\s$€£¥%]/g, "").replace(/^[−–]/, "-");
  if (!said) return typed.trim() ? undefined : null;
  // No thousands begin with a 0.
  const plain = /^-?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d*)?$/.test(said)
    ? said.replaceAll(",", "")
    : /^-?(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+),\d*$/.test(said) && !/^-?[1-9]\d*,\d{3,}$/.test(said)
      ? said.replaceAll(".", "").replace(",", ".")
      : said;
  if (!/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(plain)) return undefined;
  return Number.isFinite(Number(plain)) ? Number(plain) : undefined;
}

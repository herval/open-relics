import { esc } from "./parts.js";

// TeX into the equations Word has of its own, which people change there as if typed in Word.
const pairs = (text: string) => {
  const words = text.trim().split(/\s+/);
  return Array.from({ length: words.length / 2 }, (_, i) => [words[i * 2], words[i * 2 + 1]] as const);
};
const symbols = new Map(
  pairs(`
  alpha α beta β gamma γ delta δ epsilon ϵ varepsilon ε zeta ζ eta η theta θ vartheta ϑ iota ι kappa κ lambda λ mu μ
  nu ν xi ξ omicron ο pi π varpi ϖ rho ρ varrho ϱ sigma σ varsigma ς tau τ upsilon υ phi ϕ varphi φ chi χ psi ψ omega ω
  Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Upsilon Υ Phi Φ Psi Ψ Omega Ω
  cdot ⋅ times × div ÷ pm ± mp ∓ ast ∗ star ⋆ circ ∘ bullet ∙ oplus ⊕ ominus ⊖ otimes ⊗ odot ⊙ wedge ∧ land ∧ vee ∨ lor ∨
  cap ∩ cup ∪ setminus ∖ le ≤ leq ≤ ge ≥ geq ≥ ne ≠ neq ≠ ll ≪ gg ≫ approx ≈ equiv ≡ sim ∼ simeq ≃ cong ≅ propto ∝ prec ≺
  succ ≻ mid ∣ nmid ∤ parallel ∥ perp ⊥ in ∈ notin ∉ ni ∋ subset ⊂ supset ⊃ subseteq ⊆ supseteq ⊇ vdash ⊢ models ⊨ asymp ≍
  to → rightarrow → gets ← leftarrow ← leftrightarrow ↔ Rightarrow ⇒ implies ⟹ Leftarrow ⇐ iff ⟺ Leftrightarrow ⇔ mapsto ↦
  longrightarrow ⟶ longleftarrow ⟵ uparrow ↑ downarrow ↓ hookrightarrow ↪ rightharpoonup ⇀ rightleftharpoons ⇌
  infty ∞ partial ∂ nabla ∇ forall ∀ exists ∃ nexists ∄ emptyset ∅ varnothing ∅ neg ¬ lnot ¬ angle ∠ triangle △ square □
  hbar ℏ ell ℓ Re ℜ Im ℑ aleph ℵ wp ℘ prime ′ degree ° dagger † ddagger ‡ therefore ∴ because ∵ top ⊤ bot ⊥ checkmark ✓
  ldots … dots … cdots ⋯ vdots ⋮ ddots ⋱ colon : lbrace { rbrace } langle ⟨ rangle ⟩ lceil ⌈ rceil ⌉ lfloor ⌊ rfloor ⌋
  vert | lvert | rvert | Vert ‖ lVert ‖ rVert ‖ backslash \\ S § P ¶ copyright © pounds £ euro € AA Å`),
);
const large = new Map(
  pairs(
    `sum ∑ prod ∏ coprod ∐ int ∫ iint ∬ iiint ∭ oint ∮ bigcup ⋃ bigcap ⋂ bigoplus ⨁ bigotimes ⨂ bigvee ⋁ bigwedge ⋀`,
  ),
);
const accents = new Map(
  pairs(`hat \u0302 widehat \u0302 check \u030c tilde \u0303 widetilde \u0303 acute \u0301 grave \u0300 dot \u0307
  ddot \u0308 breve \u0306 mathring \u030a vec \u20d7 overrightarrow \u20d7`),
);
const named = new Set(
  "sin cos tan cot sec csc sinh cosh tanh coth arcsin arccos arctan log ln lg exp deg dim ker hom arg gcd".split(" "),
);
const limits = new Set("lim max min sup inf limsup liminf argmax argmin det Pr".split(" "));
const spaces = new Map([
  [",", "\u2009"],
  [":", "\u2005"],
  [">", "\u2005"],
  [";", "\u2004"],
  [" ", "\u00a0"],
  ["!", ""],
  ["quad", "\u2003"],
  ["qquad", "\u2003\u2003"],
]);
const faces = new Map([
  ["mathrm", '<m:sty m:val="p"/>'],
  ["operatorname", '<m:sty m:val="p"/>'],
  ["mathbf", '<m:sty m:val="b"/>'],
  ["boldsymbol", '<m:sty m:val="bi"/>'],
  ["bm", '<m:sty m:val="bi"/>'],
  ["mathit", '<m:sty m:val="i"/>'],
  ["mathbb", '<m:scr m:val="double-struck"/><m:sty m:val="p"/>'],
  ["mathcal", '<m:scr m:val="script"/>'],
  ["mathscr", '<m:scr m:val="script"/>'],
  ["mathfrak", '<m:scr m:val="fraktur"/>'],
  ["mathsf", '<m:scr m:val="sans-serif"/>'],
  ["mathtt", '<m:scr m:val="monospace"/>'],
]);
const fences: Record<string, [string, string]> = {
  pmatrix: ["(", ")"],
  bmatrix: ["[", "]"],
  Bmatrix: ["{", "}"],
  vmatrix: ["|", "|"],
  Vmatrix: ["‖", "‖"],
  cases: ["{", ""],
};
const plain = '<m:sty m:val="p"/>';

const run = (text: string, look = "") =>
  `<m:r>${look && `<m:rPr>${look}</m:rPr>`}<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t xml:space="preserve">${esc(text)}</m:t></m:r>`;
// Word draws a dotted box where a part is empty.
const part = (name: string, xml: string) => `<m:${name}>${xml || run("\u200b")}</m:${name}>`;
const fence = (open: string, close: string, xml: string) =>
  `<m:d><m:dPr><m:begChr m:val="${esc(open)}"/><m:endChr m:val="${esc(close)}"/></m:dPr>${part("e", xml)}</m:d>`;

/** An `<m:oMath>` for a formula, or undefined when it has something this doesn't know. */
export function equation(tex: string): string | undefined {
  const tokens = tex.match(/\\(?:[a-zA-Z]+\*?|[^a-zA-Z])|%[^\n]*|\s+|[^\\]/gu) ?? [];
  let at = 0;
  let look = "";
  const skip = () => {
    while (/^(?:\s|%[^\n]*$)/.test(tokens[at] ?? "")) at++;
  };
  const peek = () => (skip(), tokens[at]);
  const next = () => {
    const token = peek();
    if (token === undefined) throw Error("The formula ends too soon.");
    at++;
    return token;
  };
  const expect = (token: string) => {
    if (next() !== token) throw Error("Expected " + token);
  };
  /** The words of a group as they're written. */
  function raw() {
    expect("{");
    let text = "";
    for (let depth = 1; ; at++) {
      const token = tokens[at];
      if (token === undefined) throw Error("A group has no end.");
      if (token === "{") depth++;
      if (token === "}" && !--depth) break;
      text += /^\\[^a-zA-Z]$/.test(token) ? token[1] : token;
    }
    at++;
    return text;
  }
  function sequence(ends: (token: string) => boolean) {
    let xml = "";
    for (let token = peek(); token !== undefined && !ends(token); token = peek()) xml += item(ends);
    return xml;
  }
  const closing = (token: string) => token === "}";
  function group() {
    if (peek() !== "{") return atom(closing);
    at++;
    const xml = sequence(closing);
    expect("}");
    return xml;
  }
  function delimiter() {
    const token = next();
    if (token === ".") return "";
    return token[0] === "\\" ? (symbols.get(token.slice(1)) ?? (token === "\\|" ? "‖" : token.slice(1))) : token;
  }
  function table(name: string) {
    if (name === "array") raw();
    const rows: string[][] = [[""]];
    const ends = (token: string) => token === "&" || token === "\\\\" || token === "\\end";
    for (;;) {
      const row = rows[rows.length - 1];
      row[row.length - 1] = sequence(ends);
      const token = next();
      if (token === "&") row.push("");
      else if (token === "\\\\") rows.push([""]);
      else break;
    }
    if (raw() !== name) throw Error("Environments cross.");
    if (rows.length > 1 && rows.at(-1)!.join("") === "") rows.pop();
    if (/^(?:align|aligned|split|gather|gathered|eqnarray)\*?$/.test(name))
      return `<m:eqArr>${rows.map((row) => part("e", row.join(run("&")))).join("")}</m:eqArr>`;
    const width = Math.max(...rows.map((row) => row.length));
    const side = name === "cases" ? "left" : "center";
    const xml = `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${width}"/><m:mcJc m:val="${side}"/></m:mcPr></m:mc></m:mcs></m:mPr>${rows
      .map((row) => `<m:mr>${Array.from({ length: width }, (_, i) => part("e", row[i] ?? "")).join("")}</m:mr>`)
      .join("")}</m:m>`;
    if (fences[name]) return fence(...fences[name], xml);
    if (name === "matrix" || name === "smallmatrix" || name === "array") return xml;
    throw Error("Unknown environment " + name);
  }
  function command(name: string, ends: (token: string) => boolean): string {
    const symbol = symbols.get(name);
    if (symbol) return run(symbol, look);
    if (spaces.has(name)) return spaces.get(name) ? run(spaces.get(name)!, plain) : "";
    if (/^[%$#&_{}|]$/.test(name)) return run(name === "|" ? "‖" : name, plain);
    if (/^[dtc]?frac$/.test(name)) return `<m:f>${part("num", group())}${part("den", group())}</m:f>`;
    if (/^[dt]?binom$/.test(name))
      return fence(
        "(",
        ")",
        `<m:f><m:fPr><m:type m:val="noBar"/></m:fPr>${part("num", group())}${part("den", group())}</m:f>`,
      );
    if (name === "sqrt") {
      if (peek() !== "[")
        return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>${part("e", group())}</m:rad>`;
      at++;
      const degree = sequence((token) => token === "]");
      expect("]");
      return `<m:rad>${part("deg", degree)}${part("e", group())}</m:rad>`;
    }
    if (/^(?:text|textrm|textit|textbf|mbox|textsf|texttt)$/.test(name)) return run(raw(), "<m:nor/>");
    if (faces.has(name)) {
      const before = look;
      look = faces.get(name)!;
      const xml = group();
      look = before;
      return xml;
    }
    if (accents.has(name))
      return `<m:acc><m:accPr><m:chr m:val="${accents.get(name)}"/></m:accPr>${part("e", group())}</m:acc>`;
    if (/^(?:overline|bar|underline)$/.test(name))
      return `<m:bar><m:barPr><m:pos m:val="${name === "underline" ? "bot" : "top"}"/></m:barPr>${part("e", group())}</m:bar>`;
    if (name === "overbrace" || name === "underbrace") {
      const top = name === "overbrace";
      return `<m:groupChr><m:groupChrPr><m:chr m:val="${top ? "⏞" : "⏟"}"/><m:pos m:val="${top ? "top" : "bot"}"/><m:vertJc m:val="${top ? "bot" : "top"}"/></m:groupChrPr>${part("e", group())}</m:groupChr>`;
    }
    if (/^(?:overset|stackrel|underset)$/.test(name)) {
      const over = part("lim", group());
      const kind = name === "underset" ? "limLow" : "limUpp";
      return `<m:${kind}>${part("e", group())}${over}</m:${kind}>`;
    }
    if (name === "left") {
      const open = delimiter();
      const xml = sequence((token) => token === "\\right");
      expect("\\right");
      return fence(open, delimiter(), xml);
    }
    if (/^(?:[bB]igg?[lrm]?|middle)$/.test(name)) return run(delimiter(), plain);
    if (name === "begin") return table(raw());
    if (name === "not") return run((symbols.get(next().replace(/^\\/, "")) ?? tokens[at - 1]) + "\u0338", plain);
    if (named.has(name) || limits.has(name)) {
      const word = name.replace(/^(lim|arg)(?=.)/, "$1 ");
      let xml = run(word, plain);
      const [sub, sup] = scripts();
      if (sub && limits.has(name)) xml = `<m:limLow>${part("e", xml)}${part("lim", sub)}</m:limLow>`;
      else if (sub) xml = script(xml, sub, "");
      if (sup) xml = script(xml, "", sup);
      const token = peek();
      return `<m:func>${part("fName", xml)}${part("e", token === undefined || ends(token) ? "" : item(ends))}</m:func>`;
    }
    if (/^(?:displaystyle|textstyle|limits|nolimits|nonumber|notag)$/.test(name)) return "";
    throw Error("Unknown command " + name);
  }
  function atom(ends: (token: string) => boolean): string {
    const token = next();
    if (token === "{") {
      at--;
      return group();
    }
    if (token[0] === "\\") return command(token.slice(1).replace(/\*$/, ""), ends);
    if (token === "^" || token === "_" || token === "}" || token === "&") throw Error("Unexpected " + token);
    if (/\d/.test(token)) {
      let number = token;
      while (/^\d$/.test(tokens[at] ?? "") || (/^[.,]$/.test(tokens[at] ?? "") && /^\d$/.test(tokens[at + 1] ?? "")))
        number += tokens[at++];
      return run(number, look);
    }
    return run(token === "-" ? "−" : token === "*" ? "∗" : token === "~" ? "\u00a0" : token, look);
  }
  function scripts(): [sub: string, sup: string] {
    let sub = "";
    let sup = "";
    for (;;) {
      const token = peek();
      if (token === "\\limits" || token === "\\nolimits") at++;
      else if (token === "_") {
        at++;
        sub += group();
      } else if (token === "^") {
        at++;
        sup += group();
      } else if (token === "'") {
        at++;
        sup += run("′");
      } else return [sub, sup];
    }
  }
  function script(base: string, sub: string, sup: string) {
    if (sub && sup) return `<m:sSubSup>${part("e", base)}${part("sub", sub)}${part("sup", sup)}</m:sSubSup>`;
    if (sub) return `<m:sSub>${part("e", base)}${part("sub", sub)}</m:sSub>`;
    return sup ? `<m:sSup>${part("e", base)}${part("sup", sup)}</m:sSup>` : base;
  }
  function item(ends: (token: string) => boolean): string {
    const sign = large.get((peek() ?? "").slice(1));
    if (sign && tokens[at][0] === "\\") {
      const over = !tokens[at].includes("int");
      at++;
      const [sub, sup] = scripts();
      // What it goes over: up to the next sign of the same line.
      const body = sequence(
        (token) =>
          ends(token) || /^(?:[=<>+\-,;]|\\(?:leq?|geq?|neq?|approx|equiv|sim|to|quad|qquad|Rightarrow))$/.test(token),
      );
      return `<m:nary><m:naryPr><m:chr m:val="${sign}"/><m:limLoc m:val="${over ? "undOvr" : "subSup"}"/><m:subHide m:val="${sub ? 0 : 1}"/><m:supHide m:val="${sup ? 0 : 1}"/></m:naryPr><m:sub>${sub}</m:sub><m:sup>${sup}</m:sup>${part("e", body)}</m:nary>`;
    }
    const base = /^[_^']$/.test(peek() ?? "") ? "" : atom(ends);
    return script(base, ...scripts());
  }
  try {
    const xml = sequence(() => false);
    return xml && `<m:oMath>${xml}</m:oMath>`;
  } catch {
    return;
  }
}

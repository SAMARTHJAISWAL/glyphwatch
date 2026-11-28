// Turning findings into something a person can read.

const EXPLAIN = {
  invisible: "invisible: it takes up no space, but it's there",
  blank: "a character that looks like empty space but counts as a letter",
  bidi: "changes text direction: code can display in a different order from how it runs (Trojan Source)",
  space: "an unusual space that looks like a normal one",
  typography: "a typographic character where code usually has a plain ASCII one",
  tag: "invisible tag characters: they can carry hidden text that people can't see but AI models read",
  variation: "a variation selector with nothing to vary",
  "hidden data": "bytes hidden in variation selectors",
  control: "a control character",
  private: "a private-use character with no standard meaning",
  fullwidth: "a fullwidth letter that looks like an ordinary one",
  lookalike: "letters from another alphabet that look Latin, a classic phishing trick",
};

export const explain = (kind) => EXPLAIN[kind] ?? kind;

/** Merge runs of the same kind of character next to each other. */
export function groups(findings) {
  const out = [];
  for (const f of findings) {
    const last = out.at(-1);
    const len = f.cp === null ? 0 : f.cp > 0xffff ? 2 : 1;
    if (last && f.cp !== null && last.cp !== null && last.kind === f.kind && last.severity === f.severity && last.end === f.index) {
      last.count++;
      last.end = f.index + len;
      if (!last.shorts.includes(f.short)) last.shorts.push(f.short);
    } else {
      out.push({ ...f, count: 1, end: f.index + len, shorts: [f.short] });
    }
  }
  return out;
}

const paint = (color) => {
  const wrap = (code) => (s) => (color ? `\x1b[${code}m${s}\x1b[0m` : String(s));
  return { bold: wrap(1), dim: wrap(2), red: wrap(31), yellow: wrap(33), cyan: wrap(36), green: wrap(32), inverse: wrap(7) };
};

/** One line of text with the suspicious characters replaced by visible markers. */
export function reveal(line, lineFindings, color = false) {
  const c = paint(color);
  const at = new Map(lineFindings.filter((f) => f.cp !== null).map((f) => [f.col, f]));
  let out = "";
  let col = 1;
  for (const ch of line) {
    const f = at.get(col);
    if (f) out += (f.severity === "danger" ? c.red : f.severity === "warning" ? c.yellow : c.dim)(c.inverse(`⟨${f.short}⟩`));
    else out += ch === "\t" ? "  " : ch;
    col++;
  }
  return out;
}

function snippet(text, f, color) {
  const lines = text.split("\n");
  const line = lines[f.line - 1] ?? "";
  const onLine = f.all.filter((x) => x.line === f.line);
  let shown = reveal(line, onLine, color);
  const plain = shown.replace(/\x1b\[\d+m/g, "");
  if (plain.length > 100) {
    // keep the area around the first finding
    const chars = [...line];
    const start = Math.max(0, f.col - 40);
    shown = `${start ? "…" : ""}${reveal(chars.slice(start, start + 90).join(""), onLine.map((x) => ({ ...x, col: x.col - start })), color)}${start + 90 < chars.length ? "…" : ""}`;
  }
  return shown;
}

/** The report for one file (or stdin). */
export function renderFile(name, text, result, { color = false, minimum = "warning" } = {}) {
  const c = paint(color);
  const rank = { info: 0, warning: 1, danger: 2 };
  const shown = groups(result.findings).filter((g) => rank[g.severity] >= rank[minimum]);
  if (!shown.length && !result.messages.length) return "";
  const out = [c.bold(name)];
  for (const m of result.messages) {
    out.push(`  ${`${m.line}:${m.col}`.padEnd(8)} ${c.red("danger ")}  ${c.bold(`hidden message in ${m.length} ${m.kind}:`)} ${c.cyan(JSON.stringify(m.text))}`);
  }
  const byLine = new Map();
  for (const g of shown) {
    if (g.kind === "tag" || g.kind === "hidden data") continue; // already shown as a message
    if (!byLine.has(g.line)) byLine.set(g.line, []);
    byLine.get(g.line).push(g);
  }
  for (const [line, gs] of byLine) {
    const worst = gs.some((g) => g.severity === "danger") ? "danger" : gs.some((g) => g.severity === "warning") ? "warning" : "info";
    const sev = worst === "danger" ? c.red("danger ") : worst === "warning" ? c.yellow("warning") : c.dim("info   ");
    const names = new Map();
    for (const g of gs) {
      const label = g.cp === null ? g.name : `${g.hex} ${g.name}`;
      names.set(label, (names.get(label) || 0) + g.count);
    }
    const what = [...names].map(([label, n]) => (n > 1 ? `${n}× ${label}` : label)).join(", ");
    out.push(`  ${`${line}:${gs[0].col}`.padEnd(8)} ${sev}  ${what}`);
    for (const kind of new Set(gs.map((g) => g.kind))) out.push(`  ${" ".repeat(8)}          ${c.dim(explain(kind))}`);
    out.push(`  ${" ".repeat(8)}          ${snippet(text, { ...gs[0], all: result.findings }, color)}`);
  }
  return `${out.join("\n")}\n`;
}

export function summary(totals, files, scanned, { color = false, fixed = false } = {}) {
  const c = paint(color);
  if (!totals.danger && !totals.warning) return c.green(`✔ No hidden or lookalike characters in ${scanned} file${scanned === 1 ? "" : "s"}.`);
  const parts = [];
  if (totals.danger) parts.push(c.red(`${totals.danger} dangerous`));
  if (totals.warning) parts.push(c.yellow(`${totals.warning} warning${totals.warning === 1 ? "" : "s"}`));
  const where = scanned > 1 ? ` in ${files} of ${scanned} files` : "";
  return `${totals.danger ? c.red("✖") : c.yellow("!")} ${parts.join(", ")}${where}.${fixed ? "" : " Run with --fix to remove them."}`;
}

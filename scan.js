// Find the characters people can't see, the letters that only look Latin,
// and the messages hidden in tag characters or variation selectors.

import { describe, hex, LOOKALIKE, scriptOf } from "./chars.js";

const RANK = { info: 0, warning: 1, danger: 2 };

const isEmojiBase = (cp) =>
  (cp >= 0x1f000 && cp <= 0x1faff) || (cp >= 0x2600 && cp <= 0x27bf) || (cp >= 0x2190 && cp <= 0x21ff) ||
  (cp >= 0x2b00 && cp <= 0x2bff) || (cp >= 0x2300 && cp <= 0x23ff) || cp === 0x00a9 || cp === 0x00ae ||
  cp === 0x203c || cp === 0x2049 || cp === 0x2122 || cp === 0x2139 || (cp >= 0x3030 && cp <= 0x303d) ||
  cp === 0x3297 || cp === 0x3299 || (cp >= 0x30 && cp <= 0x39) || cp === 0x23 || cp === 0x2a;

const isIdeograph = (cp) => /\p{Script=Han}/u.test(String.fromCodePoint(cp));
// Scripts where joiners between letters are normal spelling.
const JOINER_SCRIPTS = /[\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Syriac}\p{Script=Mongolian}]/u;
const RTL_LETTERS = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/** Bytes hidden in variation selectors: VS1-16 carry 0-15, VS17-256 carry 16-255. */
export function vsByte(cp) {
  if (cp >= 0xfe00 && cp <= 0xfe0f) return cp - 0xfe00;
  if (cp >= 0xe0100 && cp <= 0xe01ef) return cp - 0xe0100 + 16;
  return null;
}

/** Split text into code points with their positions. */
function points(text) {
  const out = [];
  let line = 1;
  let col = 1;
  let i = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    out.push({ ch, cp, i, line, col });
    i += ch.length;
    if (ch === "\n") {
      line++;
      col = 1;
    } else col++;
  }
  return out;
}

/**
 * Scan text. `mode` is "code" (source files: stricter) or "prose".
 * Returns { findings, messages, words, counts, worst }.
 *   findings  one per suspicious character: { line, col, index, cp, hex, name, short, kind, severity }
 *   messages  text hidden in tag characters or variation selectors
 *   words     words mixing Latin with lookalike letters from other scripts
 */
export function scan(text, { mode = "code" } = {}) {
  const pts = points(text);
  const findings = [];
  const messages = [];
  const rtl = RTL_LETTERS.test(text);

  // hidden messages: runs of tag characters, and runs of variation selectors
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    if (p.cp >= 0xe0000 && p.cp <= 0xe007f) {
      let j = k;
      while (j < pts.length && pts[j].cp >= 0xe0000 && pts[j].cp <= 0xe007f) j++;
      const run = pts.slice(k, j);
      const flagSequence = k > 0 && pts[k - 1].cp === 0x1f3f4 && run.at(-1).cp === 0xe007f && run.length <= 8;
      if (flagSequence) {
        for (const r of run) r.legit = true;
      } else {
        const text2 = run.map((r) => (r.cp >= 0xe0020 && r.cp <= 0xe007e ? String.fromCharCode(r.cp - 0xe0000) : "")).join("");
        if (text2) messages.push({ kind: "tag characters", line: p.line, col: p.col, length: run.length, text: text2 });
      }
      k = j - 1;
    } else if (vsByte(p.cp) !== null) {
      let j = k;
      while (j < pts.length && vsByte(pts[j].cp) !== null) j++;
      const run = pts.slice(k, j);
      const base = k > 0 ? pts[k - 1].cp : null;
      const single = run.length === 1;
      if (single && (p.cp === 0xfe0f || p.cp === 0xfe0e) && base !== null && isEmojiBase(base)) {
        p.legit = true; // the ordinary emoji / text presentation selectors
      } else if (single && p.cp >= 0xe0100 && base !== null && isIdeograph(base)) {
        p.legit = true; // an ideographic variation sequence
      } else if (single && p.cp <= 0xfe0f && base !== null && /[\p{Script=Mongolian}\p{Script=Phags_Pa}\p{Script=Myanmar}\p{Script=Han}]/u.test(String.fromCodePoint(base))) {
        p.legit = true;
      } else if (run.length >= 2) {
        const bytes = Uint8Array.from(run.map((r) => vsByte(r.cp)));
        const decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
        for (const r of run) r.smuggled = true;
        messages.push({ kind: "variation selectors", line: p.line, col: p.col, length: run.length, text: decoded });
      }
      k = j - 1;
    }
  }

  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    if (p.legit) continue;
    let d = describe(p.cp);
    if (!d) {
      if (mode === "code" && p.cp >= 0xff01 && p.cp <= 0xff5e) {
        findings.push(finding(p, { name: `FULLWIDTH ${String.fromCharCode(p.cp - 0xfee0)}`, short: "FW", kind: "fullwidth" }, "warning"));
      }
      continue;
    }
    let severity = d.severity[mode];
    if (severity === null || severity === undefined) continue;
    const prev = pts[k - 1];
    const next = pts[k + 1];
    if (p.cp === 0xfeff && p.i === 0) severity = "info"; // a byte order mark at the very start is normal
    if ((p.cp === 0x200d || p.cp === 0xfe0f) && prev && next && (isEmojiBase(prev.cp) || vsByte(prev.cp) !== null) && isEmojiBase(next.cp)) continue; // emoji sequences
    if ((p.cp === 0x200c || p.cp === 0x200d) && prev && next && JOINER_SCRIPTS.test(prev.ch + next.ch)) continue; // normal spelling
    if (d.kind === "bidi" && rtl && mode === "prose") severity = "info";
    if (p.smuggled) {
      d = { ...d, kind: "hidden data" };
      severity = "danger";
    }
    if (d.kind === "tag") severity = "danger";
    findings.push(finding(p, d, severity));
  }

  const words = lookalikeWords(pts);
  for (const w of words) {
    findings.push({ line: w.line, col: w.col, index: w.index, cp: null, hex: "", name: `"${w.word}" mixes ${w.scripts.join(" and ")} letters (looks like "${w.ascii}")`, short: "MIX", kind: "lookalike", severity: "danger" });
  }
  findings.sort((a, b) => a.index - b.index);

  const counts = { danger: 0, warning: 0, info: 0 };
  for (const f of findings) counts[f.severity]++;
  if (messages.length) counts.danger = Math.max(counts.danger, 1);
  const worst = counts.danger ? "danger" : counts.warning ? "warning" : counts.info ? "info" : null;
  return { findings, messages, words, counts, worst };
}

function finding(p, d, severity) {
  return { line: p.line, col: p.col, index: p.i, cp: p.cp, hex: hex(p.cp), name: d.name, short: d.short, kind: d.kind, severity };
}

/** Words that mix Latin with letters that only look Latin. */
function lookalikeWords(pts) {
  const out = [];
  let k = 0;
  while (k < pts.length) {
    if (!/[\p{L}\p{N}_]/u.test(pts[k].ch)) {
      k++;
      continue;
    }
    let j = k;
    while (j < pts.length && /[\p{L}\p{M}\p{N}_]/u.test(pts[j].ch)) j++;
    const word = pts.slice(k, j);
    const scripts = new Set(word.map((p) => scriptOf(p.ch)).filter(Boolean));
    const fakes = word.filter((p) => LOOKALIKE.has(p.cp));
    if (scripts.has("Latin") && fakes.length && scripts.size >= 2) {
      out.push({
        word: word.map((p) => p.ch).join(""),
        ascii: word.map((p) => LOOKALIKE.get(p.cp) ?? p.ch).join(""),
        scripts: [...scripts].filter((s) => s !== "other"),
        line: word[0].line,
        col: word[0].col,
        index: word[0].i,
        fakes: fakes.map((p) => ({ ch: p.ch, hex: hex(p.cp), looksLike: LOOKALIKE.get(p.cp) })),
      });
    }
    k = j;
  }
  return out;
}

export function atLeast(severity, threshold) {
  return RANK[severity] >= RANK[threshold];
}

/**
 * Remove what's dangerous or invisible. Unusual spaces become plain spaces,
 * and with `lookalikes` the fake letters in mixed words become their Latin twins.
 * Legitimate uses (emoji sequences, a leading byte order mark, joiners in
 * Arabic or Indic words) are kept.
 */
export function clean(text, { mode = "code", lookalikes = true, minimum = "warning" } = {}) {
  const r = scan(text, { mode });
  const drop = new Map();
  for (const f of r.findings) {
    if (f.cp === null || !atLeast(f.severity, minimum)) continue;
    drop.set(f.index, f.kind === "space" ? " " : f.kind === "typography" ? null : f.kind === "fullwidth" ? String.fromCharCode(f.cp - 0xfee0) : "");
  }
  // smuggled bytes and tag runs go even below the threshold, and all of a run goes
  for (const f of r.findings) if (f.kind === "hidden data" || f.kind === "tag") drop.set(f.index, "");
  let out = "";
  let i = 0;
  for (const ch of text) {
    if (drop.has(i) && drop.get(i) !== null) out += drop.get(i);
    else if (lookalikes && r.words.length && LOOKALIKE.has(ch.codePointAt(0)) && inMixedWord(r.words, i)) out += LOOKALIKE.get(ch.codePointAt(0));
    else out += ch;
    i += ch.length;
  }
  return out;
}

function inMixedWord(words, index) {
  return words.some((w) => index >= w.index && index < w.index + w.word.length);
}

/** Hide a message in variation selectors after a visible character (for the demo). */
export function hideInEmoji(carrier, secret) {
  const bytes = new TextEncoder().encode(secret);
  let out = carrier;
  for (const b of bytes) out += String.fromCodePoint(b < 16 ? 0xfe00 + b : 0xe0100 + b - 16);
  return out;
}

/** Hide ASCII text in invisible tag characters (the trick used for hidden AI instructions). */
export function hideInTags(visible, secret) {
  let tags = "";
  for (const ch of secret) {
    const c = ch.charCodeAt(0);
    if (c >= 0x20 && c <= 0x7e) tags += String.fromCodePoint(0xe0000 + c);
  }
  return visible + tags;
}

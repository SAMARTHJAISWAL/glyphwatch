// What each suspicious character is, and how worried to be about it.
//
// kind      what it is, in a word or two
// danger    severity in source code / in prose: "danger", "warning" or "info"

const t = (name, short, kind, code, prose) => ({ name, short, kind, severity: { code, prose } });

export const SPECIAL = new Map([
  // invisible, zero width
  [0x200b, t("ZERO WIDTH SPACE", "ZWSP", "invisible", "warning", "warning")],
  [0x200c, t("ZERO WIDTH NON-JOINER", "ZWNJ", "invisible", "warning", "warning")],
  [0x200d, t("ZERO WIDTH JOINER", "ZWJ", "invisible", "warning", "warning")],
  [0x2060, t("WORD JOINER", "WJ", "invisible", "warning", "warning")],
  [0xfeff, t("ZERO WIDTH NO-BREAK SPACE (BOM)", "BOM", "invisible", "warning", "warning")],
  [0x180e, t("MONGOLIAN VOWEL SEPARATOR", "MVS", "invisible", "warning", "warning")],
  [0x2061, t("FUNCTION APPLICATION", "FA", "invisible", "warning", "warning")],
  [0x2062, t("INVISIBLE TIMES", "IT", "invisible", "warning", "warning")],
  [0x2063, t("INVISIBLE SEPARATOR", "IS", "invisible", "warning", "warning")],
  [0x2064, t("INVISIBLE PLUS", "IP", "invisible", "warning", "warning")],
  [0x00ad, t("SOFT HYPHEN", "SHY", "invisible", "warning", "info")],
  [0x034f, t("COMBINING GRAPHEME JOINER", "CGJ", "invisible", "warning", "warning")],
  [0x115f, t("HANGUL CHOSEONG FILLER", "HCF", "blank", "warning", "warning")],
  [0x1160, t("HANGUL JUNGSEONG FILLER", "HJF", "blank", "warning", "warning")],
  [0x3164, t("HANGUL FILLER", "HF", "blank", "danger", "warning")],
  [0xffa0, t("HALFWIDTH HANGUL FILLER", "HHF", "blank", "danger", "warning")],
  [0x2800, t("BRAILLE PATTERN BLANK", "BPB", "blank", "warning", "info")],
  // direction controls (Trojan Source)
  [0x202a, t("LEFT-TO-RIGHT EMBEDDING", "LRE", "bidi", "danger", "warning")],
  [0x202b, t("RIGHT-TO-LEFT EMBEDDING", "RLE", "bidi", "danger", "warning")],
  [0x202c, t("POP DIRECTIONAL FORMATTING", "PDF", "bidi", "danger", "warning")],
  [0x202d, t("LEFT-TO-RIGHT OVERRIDE", "LRO", "bidi", "danger", "warning")],
  [0x202e, t("RIGHT-TO-LEFT OVERRIDE", "RLO", "bidi", "danger", "warning")],
  [0x2066, t("LEFT-TO-RIGHT ISOLATE", "LRI", "bidi", "danger", "warning")],
  [0x2067, t("RIGHT-TO-LEFT ISOLATE", "RLI", "bidi", "danger", "warning")],
  [0x2068, t("FIRST STRONG ISOLATE", "FSI", "bidi", "danger", "warning")],
  [0x2069, t("POP DIRECTIONAL ISOLATE", "PDI", "bidi", "danger", "warning")],
  [0x200e, t("LEFT-TO-RIGHT MARK", "LRM", "bidi", "warning", "info")],
  [0x200f, t("RIGHT-TO-LEFT MARK", "RLM", "bidi", "warning", "info")],
  [0x061c, t("ARABIC LETTER MARK", "ALM", "bidi", "warning", "info")],
  // unusual spaces
  [0x00a0, t("NO-BREAK SPACE", "NBSP", "space", "warning", "info")],
  [0x1680, t("OGHAM SPACE MARK", "OSM", "space", "warning", "info")],
  [0x202f, t("NARROW NO-BREAK SPACE", "NNBSP", "space", "warning", "info")],
  [0x205f, t("MEDIUM MATHEMATICAL SPACE", "MMSP", "space", "warning", "info")],
  [0x3000, t("IDEOGRAPHIC SPACE", "IDSP", "space", "warning", "info")],
  [0x2028, t("LINE SEPARATOR", "LSEP", "space", "danger", "warning")],
  [0x2029, t("PARAGRAPH SEPARATOR", "PSEP", "space", "danger", "warning")],
  // typographic punctuation that breaks code
  [0x2018, t("LEFT SINGLE QUOTATION MARK", "\u2018", "typography", "info", null)],
  [0x2019, t("RIGHT SINGLE QUOTATION MARK", "\u2019", "typography", "info", null)],
  [0x201c, t("LEFT DOUBLE QUOTATION MARK", "\u201c", "typography", "info", null)],
  [0x201d, t("RIGHT DOUBLE QUOTATION MARK", "\u201d", "typography", "info", null)],
  [0x2013, t("EN DASH", "\u2013", "typography", "info", null)],
  [0x2014, t("EM DASH", "\u2014", "typography", "info", null)],
  [0x2212, t("MINUS SIGN", "\u2212", "typography", "info", null)],
]);

const SPACE_NAMES = ["EN QUAD", "EM QUAD", "EN SPACE", "EM SPACE", "THREE-PER-EM SPACE", "FOUR-PER-EM SPACE", "SIX-PER-EM SPACE", "FIGURE SPACE", "PUNCTUATION SPACE", "THIN SPACE", "HAIR SPACE"];
SPACE_NAMES.forEach((name, i) => SPECIAL.set(0x2000 + i, t(name, "SP", "space", "warning", "info")));

const hex = (cp) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;

/** Describe any code point we care about, or null for ordinary characters. */
export function describe(cp) {
  if (SPECIAL.has(cp)) return SPECIAL.get(cp);
  if (cp >= 0xe0000 && cp <= 0xe007f) {
    const ascii = cp >= 0xe0020 && cp <= 0xe007e ? ` "${String.fromCharCode(cp - 0xe0000)}"` : "";
    return t(`TAG CHARACTER${ascii}`, "TAG", "tag", "danger", "danger");
  }
  if ((cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef)) {
    const n = cp <= 0xfe0f ? cp - 0xfe00 + 1 : cp - 0xe0100 + 17;
    return t(`VARIATION SELECTOR-${n}`, `VS${n}`, "variation", "warning", "warning");
  }
  if (cp < 0x20 && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) return t(`CONTROL CHARACTER ${hex(cp)}`, "CTRL", "control", "warning", "warning");
  if (cp === 0x7f || (cp >= 0x80 && cp <= 0x9f)) return t(`CONTROL CHARACTER ${hex(cp)}`, "CTRL", "control", "warning", "warning");
  if ((cp >= 0xe000 && cp <= 0xf8ff) || (cp >= 0xf0000 && cp <= 0x10fffd)) return t("PRIVATE USE CHARACTER", "PUA", "private", "warning", "info");
  return null;
}

// Letters from other scripts that look like Latin ones.
export const LOOKALIKE = new Map(
  Object.entries({
    // Cyrillic
    а: "a", в: "b", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", ѕ: "s", і: "i", ј: "j", ԁ: "d", ӏ: "l", һ: "h", ԛ: "q", ԝ: "w", ү: "y", ɡ: "g",
    А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", О: "O", Р: "P", С: "C", Т: "T", Х: "X", Ѕ: "S", І: "I", Ј: "J", Ү: "Y", Ԁ: "D", Ԍ: "G", Ԛ: "Q", Ԝ: "W",
    // Greek
    ο: "o", ν: "v", ρ: "p", ι: "i", α: "a", κ: "k", υ: "u", τ: "t",
    Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M", Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X",
    // Armenian
    օ: "o", ս: "u", հ: "h", ց: "g", զ: "q",
  }).map(([k, v]) => [k.codePointAt(0), v]),
);

/** The script a letter belongs to, for the scripts that matter here. */
export function scriptOf(ch) {
  if (/\p{Script=Latin}/u.test(ch)) return "Latin";
  if (/\p{Script=Cyrillic}/u.test(ch)) return "Cyrillic";
  if (/\p{Script=Greek}/u.test(ch)) return "Greek";
  if (/\p{Script=Armenian}/u.test(ch)) return "Armenian";
  if (/\p{L}/u.test(ch)) return "other";
  return null;
}

export { hex };

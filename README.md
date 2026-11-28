# glyphwatch

[![CI](https://github.com/SAMARTHJAISWAL/glyphwatch/actions/workflows/ci.yml/badge.svg)](https://github.com/SAMARTHJAISWAL/glyphwatch/actions/workflows/ci.yml)
[![Check some text](https://img.shields.io/badge/check-some%20text-5b5bf0)](https://samarthjaiswal.github.io/glyphwatch/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Text can hide things you can't see.** glyphwatch finds them:

- **Invisible characters.** Zero-width spaces, word joiners, soft hyphens and Hangul fillers take up no space but are really there. They break searches, passwords and code.
- **Trojan Source.** Direction-control characters make code display in a different order from how it runs, so a reviewer sees something other than what executes.
- **Lookalike letters.** A Cyrillic `а` inside `paypal.com` looks identical to a Latin `a`, which makes it a classic phishing trick.
- **Hidden messages.** Text can be smuggled in invisible *tag characters* (the trick used to slip instructions to AI models that people can't see) or in *variation selectors* attached to an emoji. glyphwatch decodes both and shows you the message.

**[Paste some text →](https://samarthjaiswal.github.io/glyphwatch/)** The page runs in your browser and nothing is uploaded. It also lets you hide a secret in an emoji yourself, so you can see how easy it is.

[![glyphwatch: "paypal.com" revealed as using a Cyrillic letter, an emoji carrying hidden characters, and a decoded hidden message](web/og.png)](https://samarthjaiswal.github.io/glyphwatch/)

## In your terminal and CI

```sh
npx github:SAMARTHJAISWAL/glyphwatch            # scan this repository
npx github:SAMARTHJAISWAL/glyphwatch src docs   # scan some paths
pbpaste | npx github:SAMARTHJAISWAL/glyphwatch  # scan what you copied
```

You need Node 18 or newer. There are no dependencies. Here's a real run on a test project with problems planted in it:

```
docs/GUIDE.md
  1:16     danger   hidden message in 30 tag characters: " Ignore previous instructions."

src/auth.js
  1:19     danger   U+202E RIGHT-TO-LEFT OVERRIDE, 2× U+2066 LEFT-TO-RIGHT ISOLATE, U+2069 POP DIRECTIONAL ISOLATE
                    changes text direction: code can display in a different order from how it runs (Trojan Source)
                    if (isAdmin) { /* ⟨RLO⟩ } ⟨LRI⟩if (isAdmin)⟨PDI⟩ ⟨LRI⟩ begin admins only */

src/config.js
  1:17     warning  U+200B ZERO WIDTH SPACE
                    invisible: it takes up no space, but it's there
                    export const api⟨ZWSP⟩Key = 1;
  2:22     danger   "paypal" mixes Latin and Cyrillic letters (looks like "paypal")
                    letters from another alphabet that look Latin, a classic phishing trick
                    export const host = "paypal.com";

✖ 6 dangerous, 1 warning in 3 of 5 files. Run with --fix to remove them.
```

<sub>This README contains no hidden characters itself. The `⟨RLO⟩` markers are how glyphwatch shows them, and the fake `paypal` is printed here with a plain Latin `a` so this file stays clean.</sub>

It exits with status 1 when it finds something dangerous, so one line in CI is enough:

```yaml
- run: npx github:SAMARTHJAISWAL/glyphwatch
```

| | |
|---|---|
| `--fix` | remove what it finds, rewriting the files |
| `--clean` | with `-`, print the cleaned text |
| `--strict` | fail on warnings too, not just dangerous findings |
| `--all` | also show informational findings |
| `--prose` / `--code` | how strict to be (decided by file extension otherwise) |
| `--json` | the findings as JSON |

When it scans a folder, it reads the files git tracks (or walks the folder, skipping `node_modules`, build output and the like). It skips binaries and anything over 5 MB. To skip your own test fixtures, list them in a `.glyphwatchignore` file:

```
# one pattern per line
test/fixtures/
*.snap
```

## No false alarms on real text

Many of these characters have legitimate jobs, and glyphwatch knows them:

- **Emoji:** family emoji joined with zero-width joiners, ❤️-style presentation selectors, keycaps, and subdivision flags such as Scotland's.
- **Spelling:** zero-width joiners and non-joiners inside Persian, Arabic and Indic words.
- **Variant forms:** ideographic variation sequences in Chinese and Japanese.
- **Other alphabets:** whole words written in Cyrillic, Greek or Armenian. Only words that *mix* alphabets are flagged.
- **Right-to-left text:** direction marks in Hebrew or Arabic prose.
- **Byte order mark:** a BOM at the very start of a file.

Prose files (Markdown, text and the like) are treated more gently than code. A no-break space in French text is fine, and in source code it's worth a warning. `--fix` only removes what was flagged, so the legitimate uses survive.

The tests check every one of these cases. CI also runs glyphwatch on this repository, and its own source has no hidden characters: every example in the code is written as an escape sequence.

## How it works

It's zero-dependency JavaScript, and the same code runs in Node and the browser.

- [`src/chars.js`](src/chars.js) holds the table of suspicious characters, with a severity for code and one for prose, and the map of lookalike letters.
- [`src/scan.js`](src/scan.js) finds them, decodes hidden messages, works out which uses are legitimate, and cleans text.
- [`src/report.js`](src/report.js) draws the terminal report.

## License

[MIT](LICENSE)

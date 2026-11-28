#!/usr/bin/env node
// glyphwatch: find the characters you can't see.

import { execFileSync } from "node:child_process";
import { fstatSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { atLeast, clean, scan } from "../src/scan.js";
import { groups, renderFile, summary } from "../src/report.js";

const VERSION = "0.1.0";

const USAGE = `glyphwatch: find the characters you can't see

Usage:
  glyphwatch [path...]       scan files and folders (default: this folder)
  pbpaste | glyphwatch -     scan text from standard input

It finds invisible characters, Trojan Source direction tricks, letters from
other alphabets posing as Latin ones, and messages hidden in tag characters
or variation selectors (including hidden instructions aimed at AI models).

Options:
  --fix          remove what it finds, rewriting the files
  --clean        with -, print the cleaned text instead of a report
  --strict       exit 1 on warnings too, not just on dangerous findings
  --all          also show informational findings
  --prose        treat everything as prose (gentler with spaces and RTL marks)
  --code         treat everything as code
  --json         print the findings as JSON
  --no-color     plain text
  -h, --help     show this help
  -v, --version  show the version

Exit status: 1 if anything dangerous was found (or any warning with --strict).
List paths to skip, one pattern per line, in a .glyphwatchignore file.
`;

const PROSE = /\.(md|markdown|mdx|txt|rst|adoc|asciidoc|textile|org|tex|csv|tsv|po|pot|srt|vtt)$/i;
const SKIP_DIRS = new Set([".git", "node_modules", ".hg", ".svn", "dist", "build", "target", "vendor", ".next", ".venv", "venv", "__pycache__", ".cache"]);
const MAX_BYTES = 5 * 1024 * 1024;

function args(argv) {
  const o = { paths: [], color: Boolean(process.stdout.isTTY) && !process.env.NO_COLOR };
  for (const a of argv) {
    if (a === "-h" || a === "--help") o.help = true;
    else if (a === "-v" || a === "--version") o.version = true;
    else if (a === "--fix") o.fix = true;
    else if (a === "--clean") o.clean = true;
    else if (a === "--strict") o.strict = true;
    else if (a === "--all") o.all = true;
    else if (a === "--prose") o.mode = "prose";
    else if (a === "--code") o.mode = "code";
    else if (a === "--json") o.json = true;
    else if (a === "--no-color") o.color = false;
    else if (a !== "-" && a.startsWith("-")) throw new Error(`unknown option ${a}`);
    else o.paths.push(a);
  }
  return o;
}

/** Files under a folder: what git tracks if it's a repository, else a walk that skips the usual build folders. */
function filesIn(dir) {
  try {
    const out = execFileSync("git", ["-C", dir, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 28 });
    return out.split("\0").filter(Boolean).map((p) => join(dir, p));
  } catch {
    const found = [];
    const walk = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) {
          if (!SKIP_DIRS.has(e.name)) walk(join(d, e.name));
        } else if (e.isFile()) found.push(join(d, e.name));
      }
    };
    walk(dir);
    return found;
  }
}

/**
 * Paths to skip, from a .glyphwatchignore file in the folder being scanned:
 * one pattern per line, * matches within a name, ** across folders, and a
 * pattern ending in / matches everything under that folder.
 */
function ignoreRules(root) {
  let text;
  try {
    text = readFileSync(join(root, ".glyphwatchignore"), "utf8");
  } catch {
    return () => false;
  }
  const res = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => {
      let p = l.replace(/^\.?\//, "");
      const dir = p.endsWith("/");
      if (dir) p = p.slice(0, -1);
      const body = p
        .split("**")
        .map((part) => part.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]"))
        .join(".*");
      const anchored = p.includes("/") ? `^${body}` : `(^|/)${body}`;
      return new RegExp(`${anchored}${dir ? "/" : "($|/)"}`);
    });
  return (rel) => res.some((re) => re.test(rel));
}

function readText(path) {
  const st = statSync(path);
  if (!st.isFile() || st.size > MAX_BYTES) return null;
  const buf = readFileSync(path);
  if (buf.subarray(0, 8000).includes(0)) return null; // binary
  const text = buf.toString("utf8");
  if (text.includes("�") && !buf.includes(Buffer.from("�"))) return null; // not UTF-8
  return text;
}

/** True when text is being piped or redirected in (not a terminal, and not an empty CI stdin). */
function pipedIn() {
  try {
    const st = fstatSync(0);
    return st.isFIFO() || st.isFile();
  } catch {
    return false;
  }
}

/**
 * Read stdin if text actually arrives. An empty or closed stdin (as in most CI
 * runs) gives null, and so does one that stays silent, so the folder gets scanned.
 */
function probeStdin(wait = 400) {
  return new Promise((resolve) => {
    const chunks = [];
    let got = false;
    const finish = (value) => {
      clearTimeout(timer);
      process.stdin.removeAllListeners();
      resolve(value);
    };
    const timer = setTimeout(() => {
      if (!got) {
        process.stdin.pause();
        finish(null);
      }
    }, wait);
    process.stdin.on("data", (c) => {
      got = true;
      chunks.push(c);
    });
    process.stdin.on("end", () => finish(got ? Buffer.concat(chunks).toString("utf8") : null));
    process.stdin.on("error", () => finish(null));
  });
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

function fail(message, code = 2) {
  process.stderr.write(`glyphwatch: ${message}\n`);
  process.exit(code);
}

async function main() {
  let o;
  try {
    o = args(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`glyphwatch: ${e.message}\n\n${USAGE}`);
    process.exit(2);
  }
  if (o.help) return void process.stdout.write(USAGE);
  if (o.version) return void process.stdout.write(`glyphwatch ${VERSION}\n`);

  const minimum = o.all ? "info" : "warning";
  let piped = null;
  if (!o.paths.length && !o.paths.includes("-")) {
    if (pipedIn()) piped = await readStdin();
    else if (!process.stdin.isTTY) piped = await probeStdin(); // Windows pipes don't report as pipes
  }
  const useStdin = o.paths.includes("-") || piped !== null;
  const totals = { danger: 0, warning: 0, info: 0 };
  const report = [];
  let flagged = 0;
  let scanned = 0;

  const handle = (name, text, mode, write) => {
    scanned++;
    const r = scan(text, { mode });
    const g = groups(r.findings);
    for (const f of g) totals[f.severity]++;
    if (r.messages.length && !g.some((f) => f.severity === "danger")) totals.danger++;
    const bad = r.messages.length || g.some((f) => atLeast(f.severity, minimum));
    if (bad) flagged++;
    if (o.json) {
      if (r.findings.length || r.messages.length) report.push({ file: name, mode, ...r });
    } else if (bad) {
      process.stdout.write(`${renderFile(name, text, r, { color: o.color, minimum })}\n`);
    }
    if (o.fix && write && (r.findings.some((f) => atLeast(f.severity, "warning")) || r.messages.length)) {
      const fixed = clean(text, { mode });
      if (fixed !== text) {
        write(fixed);
        if (!o.json) process.stdout.write(`  fixed ${name}\n\n`);
      }
    }
  };

  if (useStdin) {
    const text = piped ?? (await readStdin());
    const mode = o.mode ?? "prose";
    if (o.clean) return void process.stdout.write(clean(text, { mode }));
    handle("(standard input)", text, mode, null);
  } else {
    const roots = o.paths.length ? o.paths : ["."];
    for (const root of roots) {
      let st;
      try {
        st = statSync(root);
      } catch {
        fail(`${root}: no such file or folder`);
      }
      const ignored = st.isDirectory() ? ignoreRules(root) : () => false;
      const files = st.isDirectory() ? filesIn(root) : [root];
      for (const path of files) {
        if (ignored(relative(root, path).split(sep).join("/"))) continue;
        let text;
        try {
          text = readText(path);
        } catch {
          continue;
        }
        if (text === null) continue;
        // forward slashes on every system, so reports and JSON read the same everywhere
        const name = (relative(process.cwd(), path) || path).split(sep).join("/");
        handle(name, text, o.mode ?? (PROSE.test(path) ? "prose" : "code"), (fixed) => writeFileSync(path, fixed));
      }
    }
  }

  if (o.json) {
    process.stdout.write(`${JSON.stringify({ scanned, totals, files: report }, null, 2)}\n`);
  } else {
    process.stdout.write(`${summary(totals, flagged, scanned, { color: o.color, fixed: o.fix || useStdin })}\n`);
    if (useStdin && (totals.danger || totals.warning)) process.stdout.write("Get the cleaned text with: glyphwatch - --clean\n");
  }
  const failed = totals.danger > 0 || (o.strict && totals.warning > 0);
  process.exit(failed && !o.fix ? 1 : 0);
}

main().catch((e) => fail(e.message));

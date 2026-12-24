#!/usr/bin/env node
/**
 * Freeze guard for Sections 1–3 (docs/MASTER_SPEC.md §3).
 *
 *   node tools/freeze/check.mjs                      verify against manifest.json
 *   node tools/freeze/check.mjs --app-root apps/web  same, after the monorepo move
 *   node tools/freeze/check.mjs --print              print current hashes
 *
 * This script never writes. If it fails, restore the frozen file; do not
 * regenerate manifest.json (guardrail G-08: baselines change only with written
 * client approval, logged in docs/CHANGELOG.md).
 *
 * Node built-ins only. The "value" entry imports a .ts file, which needs a Node
 * version with type stripping on by default (this project uses Node 24).
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const MANIFEST = join(dirname(fileURLToPath(import.meta.url)), "manifest.json");

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** CRLF → LF on raw bytes (latin1 maps bytes 1:1), so no other byte can change. */
const toLf = (buf) => Buffer.from(buf.toString("latin1").replaceAll("\r\n", "\n"), "latin1");

class Missing extends Error {}

const listings = new Map();
function namesIn(dir) {
  if (!listings.has(dir)) {
    let names = [];
    try {
      names = readdirSync(dir);
    } catch {
      // a missing or unreadable directory has no entries
    }
    listings.set(dir, new Set(names));
  }
  return listings.get(dir);
}

/**
 * Resolve a manifest path by exact name, segment by segment. Windows and macOS
 * would otherwise open "herosequence.tsx" for "HeroSequence.tsx" and hide a
 * rename that breaks on Linux.
 */
function locate(root, path) {
  let current = root;
  for (const segment of path.split("/")) {
    if (!namesIn(current).has(segment)) throw new Missing(`not found: ${path}`);
    current = join(current, segment);
  }
  return current;
}

function walk(dir, prefix) {
  return [...namesIn(dir)].flatMap((name) => {
    const full = join(dir, name);
    const path = `${prefix}/${name}`;
    return statSync(full).isDirectory() ? walk(full, path) : [path];
  });
}

/** Each kind returns { hash, note? }. */
const HASHERS = {
  text: (root, entry) => ({ hash: sha256(toLf(readFileSync(locate(root, entry.path)))) }),

  binary: (root, entry) => ({ hash: sha256(readFileSync(locate(root, entry.path))) }),

  /** One hash over the sorted lines "path:sha256" of every matching file. */
  aggregate: (root, entry) => {
    const files = walk(locate(root, entry.dir), entry.dir)
      .filter((path) => path.endsWith(entry.extension))
      .sort();
    const lines = files.map((path) => `${path}:${sha256(readFileSync(join(root, path)))}`);
    const hint = files.length === entry.count ? `; one was renamed or edited, see: git status ${entry.dir}` : "";
    return { hash: sha256(lines.join("\n")), note: `${files.length} files found, ${entry.count} expected${hint}` };
  },

  /** Hash of JSON.stringify(<named export>); the rest of that file may change. */
  value: async (root, entry) => {
    const file = locate(root, entry.path);
    const exports = await import(pathToFileURL(file).href);
    if (exports[entry.export] === undefined) throw new Missing(`no export "${entry.export}" in ${entry.path}`);
    return { hash: sha256(JSON.stringify(exports[entry.export])) };
  },
};

async function measure(root, entry) {
  try {
    const { hash, note } = await HASHERS[entry.kind](root, entry);
    return { id: entry.id, expected: entry.sha256, actual: hash, status: hash === entry.sha256 ? "OK" : "CHANGED", note };
  } catch (error) {
    const status = error instanceof Missing ? "MISSING" : "ERROR";
    return { id: entry.id, expected: entry.sha256, actual: null, status, note: error.message };
  }
}

function printFailures(failures) {
  const short = (hash) => (hash ? hash.slice(0, 16) : "-");
  const rows = [
    ["STATUS", "EXPECTED", "ACTUAL", "ARTEFACT"],
    ...failures.map((f) => [f.status, short(f.expected), short(f.actual), f.id]),
  ];
  const widths = [0, 1, 2].map((col) => Math.max(...rows.map((row) => row[col].length)));
  rows.forEach((row, i) => {
    console.error("  " + row.map((cell, col) => (col < 3 ? cell.padEnd(widths[col]) : cell)).join("  "));
    const note = i > 0 && failures[i - 1].note;
    if (note) console.error(`  ${" ".repeat(widths[0])}  ${note}`);
  });
}

async function main() {
  const { values: options } = parseArgs({
    options: {
      "app-root": { type: "string", default: "." },
      print: { type: "boolean", default: false },
    },
  });

  const root = resolve(options["app-root"]);
  const { entries } = JSON.parse(readFileSync(MANIFEST, "utf8"));

  const results = [];
  for (const entry of entries) results.push(await measure(root, entry));

  if (options.print) {
    for (const r of results) console.log(`${r.actual ?? r.status.padEnd(64)}  ${r.id}`);
    return;
  }

  const failures = results.filter((r) => r.status !== "OK");
  if (failures.length === 0) {
    console.log(`freeze:check PASS (${results.length} of ${results.length} entries match, app root: ${root})`);
    return;
  }

  console.error(`freeze:check FAIL (${failures.length} of ${results.length} entries differ, app root: ${root})\n`);
  printFailures(failures);
  console.error("\nSections 1-3 are frozen (docs/MASTER_SPEC.md §3). Restore these files; do not regenerate the manifest.");
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(`freeze:check ERROR: ${error.message}`);
  process.exitCode = 1;
});

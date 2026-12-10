#!/usr/bin/env node
// Checks one repository against RELEASES.md. Usage: node check.mjs [repo-dir]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";

export const STANDARD_RULES = [
  "breaking:major",
  "build:false",
  "chore:false",
  "ci:false",
  "docs:false",
  "feat:minor",
  "fix:patch",
  "perf:patch",
  "refactor:false",
  "revert:patch",
  "style:false",
  "test:false",
];

const CONFIG_NAME =
  /^(\.releaserc(\.(json|js|cjs|mjs|ya?ml))?|release\.config\.(js|cjs|mjs))$/;
const SKIP_DIRS = new Set([
  ".git",
  ".release-standard",
  "node_modules",
  ".venv",
  "venv",
  "dist",
  "build",
  ".pio",
]);

const RELEASE_CREATORS = [
  /softprops\/action-gh-release/,
  /ncipollo\/release-action/,
  /\bgh release create\b/,
  /\bcreateRelease\b/,
  /\bgit tag\s+(-a\s+)?["']?v?\$?\{?\d/,
];

const PINS = [
  {
    pattern: /vars\.[A-Z0-9_]*(HEAD_SHA|RUN_ID|ARTIFACT_ID|APP_SHA256)\b/,
    message:
      "release reads a hand-set repository variable; take the run and artifact from the merged PR instead",
  },
  {
    pattern: /^\s*(EXPECTED_|RELEASE_)?(VERSION|TAG)\s*:\s*["']?v?\d+\.\d+\.\d+/,
    message: "release pins a literal version; semantic-release picks the version from the PR title",
  },
];

function walk(dir, root, out) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, root, out);
    else if (CONFIG_NAME.test(name)) out.push(relative(root, path));
  }
  return out;
}

export function extractRules(text) {
  const rules = new Set();
  const value = String.raw`(false|["'](?:major|minor|patch)["'])`;
  const typeRule = new RegExp(
    String.raw`["']?type["']?\s*:\s*["'](\w+)["']\s*,\s*["']?release["']?\s*:\s*` + value,
    "g",
  );
  const breakingRule = new RegExp(
    String.raw`["']?breaking["']?\s*:\s*true\s*,\s*["']?release["']?\s*:\s*` + value,
    "g",
  );
  for (const [, type, release] of text.matchAll(typeRule)) {
    rules.add(`${type}:${release.replace(/["']/g, "")}`);
  }
  for (const [, release] of text.matchAll(breakingRule)) {
    rules.add(`breaking:${release.replace(/["']/g, "")}`);
  }
  return [...rules].sort();
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

export function checkRepo(root, { rulesException = "" } = {}) {
  const errors = [];
  const notices = [];
  const fail = (file, line, message) => errors.push({ file, line, message });

  const configs = walk(root, root, []);
  const packageJson = join(root, "package.json");
  try {
    if (JSON.parse(readFileSync(packageJson, "utf8")).release) configs.push("package.json");
  } catch {}

  if (rulesException) {
    notices.push(`Release rules not checked: ${rulesException}`);
  } else if (configs.length === 0) {
    fail(".", 1, "no semantic-release config found (.releaserc.json, release.config.js, …)");
  } else {
    let standard = 0;
    for (const file of configs) {
      const text = readFileSync(join(root, file), "utf8");
      const rules = extractRules(text);
      if (rules.length === 0) continue;
      if (rules.join() === STANDARD_RULES.join()) {
        standard++;
        continue;
      }
      const missing = STANDARD_RULES.filter((r) => !rules.includes(r));
      const extra = rules.filter((r) => !STANDARD_RULES.includes(r));
      fail(file, 1, `release rules differ from the standard (missing: ${missing.join(", ") || "none"}; different: ${extra.join(", ") || "none"})`);
    }
    if (standard === 0 && errors.length === 0) {
      fail(configs[0], 1, "no releaseRules found; copy them from RELEASES.md");
    }
  }

  const workflowDir = join(root, ".github", "workflows");
  let workflows = [];
  try {
    workflows = readdirSync(workflowDir).filter((f) => /\.ya?ml$/.test(f));
  } catch {}

  let titleCheck = false;
  for (const name of workflows) {
    const file = join(".github", "workflows", name);
    const text = readFileSync(join(root, file), "utf8");
    if (/amannn\/action-semantic-pull-request/.test(text)) titleCheck = true;

    const usesSemanticRelease = /semantic-release/.test(text);
    for (const creator of RELEASE_CREATORS) {
      const match = creator.exec(text);
      if (match && !usesSemanticRelease) {
        fail(file, lineOf(text, match.index), "creates a release or tag without semantic-release; let semantic-release pick the version");
      }
    }
    text.split("\n").forEach((line, i) => {
      for (const { pattern, message } of PINS) {
        if (pattern.test(line)) fail(file, i + 1, message);
      }
    });
  }
  if (!titleCheck) {
    fail(".github/workflows", 1, "no PR title check (amannn/action-semantic-pull-request) found");
  }

  return { errors, notices, configs };
}

if (process.argv[1] && basename(process.argv[1]) === "check.mjs") {
  const root = process.argv[2] ?? ".";
  const { errors, notices } = checkRepo(root, {
    rulesException: process.env.RELEASE_RULES_EXCEPTION ?? "",
  });
  for (const n of notices) console.log(`::notice::${n}`);
  for (const e of errors) console.log(`::error file=${e.file},line=${e.line}::${e.message}`);
  if (errors.length) {
    console.log(`\n${errors.length} problem(s). The standard: https://github.com/Jan-IngenHousz-Institute/.github/blob/main/RELEASES.md`);
    process.exit(1);
  }
  console.log("Release setup follows the org standard.");
}

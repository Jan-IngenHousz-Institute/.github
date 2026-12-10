import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { checkRepo, extractRules, STANDARD_RULES } from "./check.mjs";

const standardJson = JSON.stringify({
  branches: ["main"],
  plugins: [
    [
      "@semantic-release/commit-analyzer",
      {
        preset: "conventionalcommits",
        releaseRules: [
          { type: "feat", release: "minor" },
          { type: "fix", release: "patch" },
          { type: "perf", release: "patch" },
          { type: "revert", release: "patch" },
          ...["docs", "style", "chore", "refactor", "test", "build", "ci"].map((type) => ({
            type,
            release: false,
          })),
          { breaking: true, release: "major" },
        ],
      },
    ],
  ],
}, null, 2);

const titleCheck = `jobs:
  validate-pr:
    name: Validate PR title
    steps:
      - uses: amannn/action-semantic-pull-request@v6
`;

const autoRelease = `on:
  push:
    branches: [main]
jobs:
  release:
    steps:
      - run: npx semantic-release
`;

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), "release-standard-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const messages = (root, options) => checkRepo(root, options).errors.map((e) => e.message);

test("reads rules from JSON and from unquoted JS objects", () => {
  assert.deepEqual(extractRules(standardJson), STANDARD_RULES);
  const js = `releaseRules: [{ type: "feat", release: "minor" }, { breaking: true, release: 'major' }]`;
  assert.deepEqual(extractRules(js), ["breaking:major", "feat:minor"]);
});

test("a standard repository passes", () => {
  const root = repo({
    ".releaserc.json": standardJson,
    ".github/workflows/pr.yml": titleCheck,
    ".github/workflows/release.yml": autoRelease,
  });
  assert.deepEqual(messages(root), []);
});

test("a monorepo whose app configs extend the base passes", () => {
  const root = repo({
    ".releaserc.js": `export default ${standardJson};`,
    "apps/web/.releaserc.js": `import base from "../../.releaserc.js";\nexport default { ...base, tagFormat: "web-v\${version}" };`,
    ".github/workflows/pr-title.yml": titleCheck,
  });
  assert.deepEqual(messages(root), []);
});

test("per-release pins fail", () => {
  const root = repo({
    ".releaserc.json": standardJson,
    ".github/workflows/pr.yml": titleCheck,
    ".github/workflows/release.yml": `env:
  EXPECTED_VERSION: 1.4.0
  EXPECTED_TAG: v1.4.0
  QUALIFIED_PR_RUN_ID: \${{ vars.AMBIT_V140_PR_RUN_ID }}
  QUALIFIED_APP_SHA256: \${{ vars.AMBIT_V140_APP_SHA256 }}
jobs:
  release:
    steps:
      - run: npx semantic-release
`,
  });
  const found = checkRepo(root).errors;
  assert.deepEqual(found.map((e) => e.line), [2, 3, 4, 5]);
});

test("a version computed from a variable is not a pin", () => {
  const root = repo({
    ".releaserc.json": standardJson,
    ".github/workflows/pr.yml": titleCheck,
    ".github/workflows/release.yml": `jobs:
  release:
    steps:
      - run: EXPECTED_VERSION="\${VERSION}" npx semantic-release
`,
  });
  assert.deepEqual(messages(root), []);
});

test("a release made without semantic-release fails", () => {
  const root = repo({
    ".releaserc.json": standardJson,
    ".github/workflows/pr.yml": titleCheck,
    ".github/workflows/gui.yml": `jobs:
  release:
    steps:
      - uses: softprops/action-gh-release@v2
        with:
          tag_name: calibratron-v0.1.4
`,
  });
  assert.match(messages(root).join(), /without semantic-release/);
});

test("changed rules fail unless the caller states an exception", () => {
  const changed = standardJson.replace(`"type": "docs",\n            "release": false`, `"type": "docs",\n            "release": "patch"`);
  const root = repo({
    ".releaserc.json": changed,
    ".github/workflows/pr.yml": titleCheck,
  });
  assert.match(messages(root).join(), /docs:patch/);
  assert.deepEqual(messages(root, { rulesException: "plugins are markdown" }), []);
});

test("a missing config or title check fails", () => {
  const root = repo({ ".github/workflows/build.yml": "jobs: {}\n" });
  const found = messages(root).join("\n");
  assert.match(found, /no semantic-release config/);
  assert.match(found, /no PR title check/);
});

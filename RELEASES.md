# How JII repositories release

Every JII repository that publishes releases does it the same way as openJII. Merging a pull request
is the release decision. Nobody picks a version, creates a tag or copies an ID by hand.

## The flow

```mermaid
flowchart LR
  T[PR title<br/>feat: … / fix: …] --> C[Title check]
  C --> B[PR CI builds and tests<br/>stamped with the previewed version]
  B --> M[Squash merge to main]
  M --> R[semantic-release<br/>tags and publishes]
```

1. **The PR title is the version decision.** It must be a Conventional Commit. The squash merge uses
   it as the commit subject on `main`.
2. **semantic-release picks the version** from those subjects, using exactly these rules:

   | Title type | Release |
   | --- | --- |
   | `feat` | minor |
   | `fix`, `perf`, `revert` | patch |
   | `docs`, `style`, `chore`, `refactor`, `test`, `build`, `ci` | none |
   | any type with `!`, or a `BREAKING CHANGE` footer | major |

3. **A merge to `main` releases automatically.** For binaries (firmware, desktop apps), PR CI builds
   the artifact with the previewed version and the release job publishes it. A repository may
   rebuild on `main` instead when the PR build can't be reused.
4. **Deployment is separate.** Rolling a release out to a fleet, to production or to an app store is
   a step of its own (openJII's production release, `ambit_deploy.py`, the store promotion). Gates
   belong there, not in versioning.

## Not allowed

These are what the **Release standard** check fails on:

- Version or tag literals in a release workflow (`EXPECTED_VERSION: 1.4.0`).
- Repository variables that carry a run ID, artifact ID, head SHA or file hash for one release.
  The release job finds the merged PR's build itself.
- Creating a release or a tag outside semantic-release, such as a script that bumps the patch
  number.
- Release rules other than the table above, unless the caller passes `rules-exception` with a
  reason.
- A repository without a PR title check.

Before adding a release gate, a pin or a new release mechanism to one repository, change this page
first, so every repository moves together.

## Setting up a repository

1. Add `.releaserc.json` with the rules above (copy one from
   [miniPar](https://github.com/Jan-IngenHousz-Institute/miniPar/blob/main/.releaserc.json)).
   A product prefix in `tagFormat` (`calibratron-v${version}`) is fine.
2. Add the title check and the standard check:

   ```yaml
   # .github/workflows/release-standard.yml
   name: Release standard
   on:
     pull_request:
     push:
       branches: [main]
   permissions:
     contents: read
   jobs:
     release-standard:
       name: Release standard
       uses: Jan-IngenHousz-Institute/.github/.github/workflows/release-standard.yml@main
   ```

   For the title check, use `amannn/action-semantic-pull-request` in a job named
   `Validate PR title`.
3. Repository settings: squash merging only, squash commit title **Pull request title**, message
   **Pull request description**, delete branches on merge.
4. A `main` ruleset (public repositories, or private ones on a paid plan): pull request required, no
   bypass, squash only, linear history, and required checks `Validate PR title`,
   `Release standard / Check` and the build.

`release-standard/audit.sh` checks steps 2 to 4 for every listed repository. It needs an admin
`gh` login, because repository settings and rulesets are not readable from Actions.

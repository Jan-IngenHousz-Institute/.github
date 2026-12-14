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
  number. Hardware revision tags, below, are the one exception.
- Release rules other than the table above, unless the caller passes `rules-exception` with a
  reason.
- A repository without a PR title check.

Before adding a release gate, a pin or a new release mechanism to one repository, change this page
first, so every repository moves together.

## Hardware revisions

A repository that holds a circuit board releases hardware as well as firmware. A board revision is
set in the design files and fixed when the board goes to the fab, so it cannot come from a PR title.
It gets its own tag, which semantic-release never reads.

A hardware release has three numbers:

| Number | Set in | Changes when |
| --- | --- | --- |
| PCB revision | KiCad title block, printed on the board | anything in the fabrication files changes, silkscreen included |
| BOM revision | KiCad project text variable `BOM_REV` (empty or 0 for the first assembly) | parts or values change on the same bare board |
| Firmware interface | given at the first release, then carried from release to release | a chip or connector moves to a different microcontroller pin |

- **Tag:** `<product>-rev<PCB>[.<BOM>]`, for example `miniPar-rev1.4`, then `miniPar-rev1.4.1` after a
  pull-up value change. It must not match the repository's `tagFormat`, so it never takes the `v*`
  form, and firmware versions never see it.
- **Who tags:** the release script, not a person. It reads both revisions from the design files and
  stops on an existing tag, a DRC error, a stale zone fill, or a BOM revision whose fabrication files
  differ from its PCB revision. It tags only when the design files are committed, and never pushes.
- **Firmware interface:** the script compares what each microcontroller signal pin connects to with
  the previous release. A layout change or a new pull-up value keeps the number. A pin that now
  reaches another chip or connector stops the release until someone states whether the firmware
  must follow (next number) or not (same number). Firmware selects its pin map by this number, never
  by the PCB or BOM revision.
- **Package:** `releases/<tag>/` holds the Gerbers, drill files, BOM, placement, the DRC and ERC
  reports, a MANIFEST (source commit, the three numbers, sha256 of every file), and NOTES.md, which
  names the first firmware version that supports the interface. It reaches `main` with the hardware
  pull request.
- **Prototype or production:** a prototype order may be tagged on a feature branch. A production
  order is tagged only on `main`.
- **PR titles:** a hardware change that needs a new firmware interface ships in one pull request with
  that firmware change (`feat(firmware): …`). Any other hardware change uses `chore(pcb): …` or
  `chore(bom): …`, so it releases no firmware.
- **On the unit:** each unit stores its hardware tag and interface at bring-up, and reports both next
  to its firmware version.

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

#!/usr/bin/env bash
# Checks the settings half of RELEASES.md for every repository that releases.
# Needs a gh login with admin access to the repositories.
set -uo pipefail

ORG=Jan-IngenHousz-Institute
# Repositories that publish releases. Add a repository here when it starts releasing.
REPOS=(
  open-jii
  ambit
  ambyte-iot
  miniPar
  MultispeQ-Firmware
  openjii-equipment
  tcscp-ambit-flimlab
  ambit-Calibratron
  CO2Dot
  home
)

problems=0
report() {
  echo "  ✗ $1"
  problems=$((problems + 1))
}

for repo in "${REPOS[@]}"; do
  echo "$repo"
  settings=$(gh api "repos/$ORG/$repo" --jq '[.allow_squash_merge, .allow_merge_commit, .allow_rebase_merge, .squash_merge_commit_title, .squash_merge_commit_message, .delete_branch_on_merge, .private] | @tsv')
  IFS=$'\t' read -r squash merge rebase title message delete private <<<"$settings"
  [[ "$squash/$merge/$rebase" == "true/false/false" ]] || report "merge methods are not squash only"
  [[ "$title" == "PR_TITLE" ]] || report "squash title is $title, not PR_TITLE"
  [[ "$message" == "PR_BODY" ]] || report "squash message is $message, not PR_BODY"
  [[ "$delete" == "true" ]] || report "branches are not deleted on merge"

  gh api "repos/$ORG/$repo/contents/.github/workflows/release-standard.yml" --silent 2>/dev/null ||
    report "no .github/workflows/release-standard.yml"

  ruleset=$(gh api "repos/$ORG/$repo/rulesets" --jq '.[] | select(.name == "main") | .id' 2>/dev/null) || ruleset=""
  if [[ -z "$ruleset" ]]; then
    if [[ "$private" == "true" ]]; then
      echo "  · private repository on the free plan: no ruleset possible"
    else
      report "no main ruleset"
    fi
    continue
  fi
  checks=$(gh api "repos/$ORG/$repo/rulesets/$ruleset" --jq '[.rules[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context] | join("\n")')
  for required in "Validate PR title" "Release standard / Check"; do
    grep -qxF "$required" <<<"$checks" || report "ruleset does not require \"$required\""
  done
  bypass=$(gh api "repos/$ORG/$repo/rulesets/$ruleset" --jq '.bypass_actors | length')
  [[ "$bypass" == "0" ]] || report "ruleset has $bypass bypass actors"
done

echo
if ((problems)); then
  echo "$problems problem(s). See RELEASES.md."
  exit 1
fi
echo "Every repository follows RELEASES.md."

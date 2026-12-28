#!/usr/bin/env bash
# After a merge into main, says that check.yml has nothing to run again. The merge gives exactly the files of the head of
# its pull request, the jobs of check.yml have passed there, and they had passed on main before: a pull request skips the
# jobs that it cannot affect, so it says nothing about a failure that was already in main.
# Writes nothing when in doubt, and then everything runs.
set -euo pipefail

all_checks() { echo "$1 Running all checks."; exit 0; }

head=$(git rev-parse -q --verify 'HEAD^2') || all_checks "Not a merge commit."
[[ "$(git rev-parse 'HEAD^{tree}')" == "$(git rev-parse "$head^{tree}")" ]] ||
  all_checks "The merge differs from the pull request."
# Pull requests can only read the package cache that a run on main has saved, so main has to save a new one.
git diff --quiet 'HEAD^1' HEAD -- pnpm-lock.yaml || all_checks "The package cache of main needs an update."

# passed <commit> <the conclusions of `image` that are fine>
passed() {
  # The latest run of each job. 15368 is the GitHub Actions app, the same as in the ruleset for main.
  [[ "$(gh api "repos/$GITHUB_REPOSITORY/commits/$1/check-runs?per_page=100" --jq '
    [.check_runs[] | select(.app.id == 15368)] | group_by(.name) | map(max_by(.id) | {(.name): .conclusion}) | add // {}
    | .quality == "success" and (.image | IN('"$2"'))
      and ([.contracts, ."worker-chain"] | all(IN("success", "skipped")))')" == true ]]
}
passed "$head" '"success", "skipped"' || all_checks "The pull request has a check that did not pass or finish."
passed "$(git rev-parse 'HEAD^1')" '"success"' || all_checks "main had a check that did not pass or finish."

echo "Already checked in the pull request, as $head."
for name in changed contracts worker-chain site-image worker-image; do echo "$name=false"; done | tee -a "$GITHUB_OUTPUT"

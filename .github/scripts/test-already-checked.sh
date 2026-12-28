#!/usr/bin/env bash
# Run with bash from the repository root. Real merges, with a stand-in for the answers of GitHub.
set -euo pipefail
script="$PWD/.github/scripts/already-checked.sh"
repo=$(mktemp -d)
trap 'rm -rf "$repo"' EXIT
cd "$repo"
git init -q -b main
git config user.name "CI"
git config user.email "ci@example.invalid"
git config commit.gpgsign false
mkdir .git/bin
cat > .git/bin/gh <<'GH'
#!/usr/bin/env bash
# gh api <path> --jq <filter>
[[ "$2" =~ ^repos/owner/name/commits/([0-9a-f]{40})/check-runs\?per_page=100$ ]] || exit 1
jq "$4" ".git/runs-${BASH_REMATCH[1]}.json"
GH
chmod +x .git/bin/gh

# runs <commit> <conclusion of quality, image, contracts, worker-chain>
# An older failed run and a later failure of another app must not count.
runs() {
  local commit
  commit=$(git rev-parse "$1")
  shift
  jq -n '[$ARGS.positional, ["quality", "image", "contracts", "worker-chain"]] | transpose
    | {check_runs: ([{id: 1, name: "quality", conclusion: "failure", app: {id: 15368}},
        {id: 99, name: "quality", conclusion: "failure", app: {id: 1}}]
      + (to_entries | map({id: (.key + 2), name: .value[1], app: {id: 15368},
        conclusion: (if .value[0] == "running" then null else .value[0] end)})))}' --args "$@" > ".git/runs-$commit.json"
}
# check <expected: skip or run>
check() {
  local actual=run
  : > .git/outputs
  PATH="$repo/.git/bin:$PATH" GITHUB_REPOSITORY=owner/name GITHUB_OUTPUT="$repo/.git/outputs" bash "$script" > .git/log 2>&1
  if [[ -s .git/outputs ]]; then actual=skip; fi
  if [[ "$actual" == skip ]] &&
    [[ "$(sort .git/outputs | tr '\n' ' ')" != "changed=false contracts=false site-image=false worker-chain=false worker-image=false " ]]; then
    actual="a wrong list"
  fi
  if [[ "$actual" != "$1" ]]; then
    echo "line ${BASH_LINENO[0]}: expected $1, got $actual"
    cat .git/log
    exit 1
  fi
}
change() { mkdir -p "$(dirname "$1")"; echo change >> "$1"; git add -A; git commit -qm change; }
release() { git checkout -q main; git merge -q --no-ff -m release next; }
green=(success success success success)

change app/page.tsx
runs HEAD "${green[@]}"
check run # not a merge commit
git checkout -q -b next
change app/page.tsx
release
check run # GitHub does not answer for the head
runs HEAD^2 "${green[@]}"; check skip
runs HEAD^2 success skipped skipped skipped; check skip
runs HEAD^2 failure success success success; check run
runs HEAD^2 skipped success success success; check run
runs HEAD^2 success failure success success; check run
runs HEAD^2 success success failure success; check run
runs HEAD^2 success success success running; check run
runs HEAD^2 success success success; check run

# The image failed in this release and was merged anyway. The next release cannot affect it and skips it.
runs HEAD success failure success success
git checkout -q next
change wallet/main.ts # next does not contain the merge commit of the release before
release
runs HEAD^2 success skipped skipped skipped; check run
runs HEAD^1 success skipped success success; check run
runs HEAD^1 success success running success; check run
runs HEAD^1 success success skipped skipped; check skip

runs HEAD "${green[@]}"
git checkout -q next
change pnpm-lock.yaml
release
runs HEAD^2 "${green[@]}"; check run

# main has something that next does not have.
change app/other.tsx
runs HEAD "${green[@]}"
git checkout -q next
change app/page.tsx
release
runs HEAD^2 "${green[@]}"; check run

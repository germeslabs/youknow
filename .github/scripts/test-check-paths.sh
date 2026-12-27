#!/usr/bin/env bash
# Run with bash from the repository root. Use real commits to exercise deletions and missing history.
set -euo pipefail
script="$PWD/.github/scripts/check-paths.sh"
repo=$(mktemp -d)
trap 'rm -rf "$repo"' EXIT
cd "$repo"
git init -q
git config user.name "CI"
git config user.email "ci@example.invalid"
git config commit.gpgsign false
git commit -qm base --allow-empty

check() {
  local expected=$1 path name value
  shift
  for path in "$@"; do
    mkdir -p "$(dirname "$path")"
    echo change >> "$path"
  done
  if (( $# )); then
    git add -A
    git commit -qm change
  fi
  : > .git/outputs
  GITHUB_OUTPUT="$repo/.git/outputs" bash "$script" > /dev/null
  for name in changed contracts worker-chain site-image worker-image wallet-native; do
    value=false
    if [[ " $expected " == *" $name "* ]]; then value=true; fi
    echo "$name=$value"
  done > .git/expected
  if ! diff -u .git/expected .git/outputs; then
    git log -1 --name-status --oneline
    exit 1
  fi
}

all="changed contracts worker-chain site-image worker-image wallet-native"
# The initial commit has no first parent. Keep the expected git error out of the CI log.
check "$all" 2>.git/missing-parent.log
check "" README.md docs/specs/site.md .claude/example.sh LICENSE worker/README.md wallet/README.md docs/specs/wallet/w01-foundation.md
check "$all" .github/PULL_REQUEST_TEMPLATE.md
check "$all" .github/workflows/check.yml
check "changed worker-chain site-image" app/src/page.tsx docs/notes.md
check "changed worker-chain site-image" app/next.config.ts
check "changed site-image" deploy/Dockerfile
check "changed site-image" docs/design/journey.html
check "changed site-image" app/public/journey.html
check "changed worker-chain site-image" app/package.json
check "changed worker-chain site-image worker-image" worker/package.json
check "changed worker-chain site-image worker-image wallet-native" package.json
check "changed worker-chain site-image worker-image wallet-native" pnpm-lock.yaml
check "$all" .nvmrc
check "changed contracts worker-chain" .gitmodules
check "changed contracts worker-chain" contracts/src/Market.sol
check "changed contracts worker-chain worker-image" shared/scripts/abi.mjs
check "changed contracts worker-chain worker-image" shared/src/abi/market.ts
check "changed contracts worker-chain worker-image" shared/src/deployments.json
check "changed worker-chain worker-image" shared/src/db/index.ts
check "changed worker-chain worker-image" worker/src/main.ts
check "changed" wallet/tests/server/server.test.ts wallet/vitest.config.ts
check "changed wallet-native" wallet/src/server/main.ts
check "changed wallet-native" wallet/src/security/order.ts
check "changed wallet-native" wallet/src/wallet/service/main.ts
check "changed wallet-native" wallet/tsdown.config.ts
check "changed wallet-native" wallet/package.json
check "changed wallet-native" wallet/desktop/src-tauri/src/main.rs
check "changed wallet-native" wallet/src/ipc/client.ts
check "changed wallet-native" wallet/src/config/profile.ts
check "changed wallet-native" wallet/src/contracts/public/tools.ts
check "changed wallet-native" wallet/tests/vectors/ipc-v1.json
check "changed wallet-native" wallet/tests/native/window.test.ts
check "changed wallet-native" wallet/tests/provider/stub-cdp.mjs
check "changed wallet-native" wallet/tests/isolation/linux/run.py
check "changed wallet-native" wallet/tooling/boundaries.ts
check "changed worker-chain worker-image wallet-native" wallet/src/server/main.ts shared/src/forecast.ts
check "changed worker-chain site-image worker-image wallet-native" wallet/package.json pnpm-lock.yaml
git mv worker/src/main.ts docs/example.md
git commit -qm rename
check "changed worker-chain worker-image"
check "changed worker-chain worker-image" $'worker/notes.md\nexample.ts'
check "changed contracts worker-chain site-image worker-image" contracts/src/Other.sol worker/src/other.ts deploy/compose.yaml

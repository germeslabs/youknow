#!/usr/bin/env bash
# Usage: snapshot.sh <base commit> <head commit> [patch]
# Builds a repository with two commits in the current empty folder: `main` is the base, `change` is what to review.
# Nothing else is there: no later history, no remote and no review comments that would give the answer away.
# Submodules stay empty, so contracts do not compile here. That is not a fault of the change under review.
set -euo pipefail

evals=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
source=${YOUKNOW_REPO:-$(git -C "$evals" rev-parse --show-toplevel)}
base=$1 head=$2 patch=${3:-}

[ -z "$(ls -A)" ] || { echo "$PWD is not empty" >&2; exit 1; }

for commit in "$base" "$head"; do
  git -C "$source" cat-file -e "$commit^{commit}" 2>/dev/null ||
    git -C "$source" fetch --quiet https://github.com/germeslabs/youknow.git "$commit"
done

commit_all() {
  git add --all --force
  git -c user.name=dev -c user.email=dev@example.com commit --quiet --no-verify -m "$1"
}

git init --quiet --initial-branch=main
git -C "$source" archive "$base" | tar -x
commit_all "Base"

git checkout --quiet -b change
git rm -r --quiet .
git -C "$source" archive "$head" | tar -x
[ -z "$patch" ] || git apply "$patch"
commit_all "Change"

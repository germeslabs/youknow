#!/usr/bin/env bash
# Both PR jobs use the same rules, but quality must be able to run independently.
set -euo pipefail

paths=$(mktemp)
trap 'rm -f "$paths"' EXIT
changed=false
contracts=false
chain=false
site=false
worker=false

# Finish the diff before reading any paths. A failed diff may have produced a partial list.
if ! git diff -z --name-only --no-renames HEAD^1 HEAD -- > "$paths"; then
  echo "::warning::Cannot read the pull request diff. Running all checks."
  changed=true contracts=true chain=true site=true worker=true
else
  while IFS= read -r -d '' path; do
    case "$path" in
      .github/*) changed=true contracts=true chain=true site=true worker=true; break ;;
      # The site serves these files through links in app/public/, and its image checks that they are there.
      docs/design/*|app/public/*) changed=true site=true; continue ;;
      docs/*|.claude/*|LICENSE|*.md) continue ;;
      # A test of the app reads the vectors, and the lockfile must fit every manifest.
      wallet/tests/vectors/*|wallet/package.json) changed=true; continue ;;
      # The rest is not checked in CI: the wallet is to be removed, and no image contains it.
      wallet/*) continue ;;
    esac
    changed=true
    case "$path" in
      .gitmodules|contracts/*) contracts=true chain=true ;;
      shared/scripts/*|shared/src/abi/*|shared/src/deployments.json) contracts=true chain=true worker=true ;;
      shared/*|worker/*) chain=true worker=true ;;
      .nvmrc) contracts=true chain=true site=true worker=true ;;
      # The site image is started and asked for its pages.
      app/*) chain=true site=true ;;
      package.json|pnpm-*) chain=true site=true worker=true ;;
    esac
    # A workspace manifest can also affect the site image.
    case "$path" in
      deploy/*|*/package.json|app/next.config.*) site=true ;;
    esac
  done < "$paths"
fi

{
  echo "changed=$changed"
  echo "contracts=$contracts"
  echo "worker-chain=$chain"
  echo "site-image=$site"
  echo "worker-image=$worker"
} | tee -a "$GITHUB_OUTPUT"

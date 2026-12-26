#!/usr/bin/env bash
# Run by cron every minute on the server. Deploys the site when main has a new commit with green checks,
# and returns to the previous image if the new one does not become healthy. Never touches the worker.
# The server pulls, so GitHub holds no key to it. Turn off: touch ~/.config/youknow/autodeploy-off
# By hand: ./autodeploy.sh --now works while it is off, at any time of the hour, and retries a failed commit.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
STATE="${AUTODEPLOY_STATE:-$HOME/.local/state/youknow}"
API="${GITHUB_API:-https://api.github.com/repos/germeslabs/youknow}"
IMAGE="${AUTODEPLOY_IMAGE:-youknow}"
NOW=
[[ "${1:-}" != --now ]] || NOW=1

log() { echo "$(date '+%F %T') $*"; }
fail() {
  log "$*"
  echo "$target" >"$STATE/autodeploy-skip" || true # do not try this commit again
  "$HERE/alert.sh" --send "youknow deploy: $*" || log "could not send the message"
  exit 1
}

# Prints green, red or pending for the jobs in .github/workflows/check.yml.
checks() {
  curl -fsS -m 15 "$API/commits/$1/check-runs?per_page=100" | python3 -c '
import json, sys
runs = {r["name"]: r["conclusion"] for r in json.load(sys.stdin)["check_runs"]}
needed = [runs.get(name) for name in ("quality", "image")]
print("green" if all(c == "success" for c in needed) else "pending" if None in needed else "red")'
}

# Ends a cron run silently. By hand, says why nothing happened.
quit() { [[ -z "$NOW" ]] || log "$*"; exit 0; }
up() { docker compose up -d --wait --wait-timeout 180 --no-deps web; }

# In a function, because the update below replaces this file while bash is reading it.
main() {
  [[ -n "$NOW" || ! -e "$HOME/.config/youknow/autodeploy-off" ]] || exit 0
  mkdir -p "$STATE"
  exec 9>"$STATE/autodeploy.lock"
  flock -n 9 || quit "another update is running"
  cd "$HERE"

  [[ "$(git branch --show-current)" == main ]] || quit "the checkout is not on main" # someone is testing a branch
  git fetch -q origin main
  # The commit that is really running. HEAD moves before the build, so after an interrupted update it is ahead of this.
  [[ -s "$STATE/deployed" ]] || git rev-parse HEAD >"$STATE/deployed"
  old=$(cat "$STATE/deployed")
  target=$(git rev-parse origin/main)
  [[ "$old" != "$target" ]] || quit "already on the latest main, ${old:0:7}"
  [[ -n "$NOW" || "$(cat "$STATE/autodeploy-skip" 2>/dev/null)" != "$target" ]] || exit 0
  short=${target:0:7}

  case "$(checks "$target")" in
    green) ;;
    red) fail "checks failed on $short, the site stays on ${old:0:7}." ;;
    *) quit "checks on $short are not finished" ;; # cron looks again in a minute
  esac

  # A build competes with the worker for memory and CPU. Hourly rounds are settled around the full hour.
  minute=$((10#$(date +%M)))
  if [[ -z "$NOW" ]] && ((minute >= 53 || minute < 5)) && [[ -n "$(docker compose --profile worker ps -q --status running worker)" ]]; then
    exit 0
  fi

  # New dependencies need about 2 GB, and a full disk would stop the database and the other services here.
  free_gb=$(($(df -Pk "$HERE" | awk 'NR == 2 { print $4 }') / 1024 / 1024))
  ((free_gb >= 5)) || fail "only $free_gb GB of disk space left, $short is not deployed."

  log "deploying $short"
  git diff --quiet HEAD || fail "there are local changes in the checkout, $short is not deployed."
  # After an interrupted update the container may run an unproven image. The tag from before it is still right.
  web=$(docker compose ps -aq web)
  if [[ -n "$web" && "$(git rev-parse HEAD)" == "$old" ]]; then
    docker tag "$(docker inspect -f '{{.Image}}' "$web")" "$IMAGE:previous"
  fi
  git merge -q --ff-only "$target" && [[ "$(git rev-parse HEAD)" == "$target" ]] ||
    fail "the checkout has commits that are not in main, $short is not deployed."

  if ! docker compose build -q web; then
    git reset -q --keep "$old"
    fail "the image for $short does not build, the site stays on ${old:0:7}."
  fi
  if ! up; then
    docker compose logs --tail 30 web || true
    git reset -q --keep "$old"
    { docker tag "$IMAGE:previous" "$IMAGE:latest" && up; } || fail "$short is not healthy, and the rollback to ${old:0:7} failed. The site is DOWN."
    fail "$short is not healthy, rolled back to ${old:0:7}."
  fi
  echo "$target" >"$STATE/deployed"
  if ! git diff --quiet "$old" "$target" -- backup.mjs compose.yaml; then
    docker compose up -d --no-deps --force-recreate backup || fail "$short is deployed, but the backup container did not start."
  fi
  docker image prune -f --filter label=project=youknow >/dev/null
  log "deployed $short"
}

main "$@"
exit

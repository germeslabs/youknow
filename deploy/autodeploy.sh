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
ACTIONS = 15368  # the GitHub Actions app, the same as in the ruleset for main
runs = {r["name"]: r["conclusion"] for r in json.load(sys.stdin)["check_runs"] if r["app"]["id"] == ACTIONS}
needed = [runs.get(name) for name in ("quality", "image")]
print("green" if all(c == "success" for c in needed) else "pending" if None in needed else "red")'
}

# Ends a cron run silently. By hand, says why nothing happened.
quit() { [[ -z "$NOW" ]] || log "$*"; exit 0; }
up() { docker compose up -d --wait --wait-timeout 180 --no-deps web; }
web_image() { # empty when there is no container
  local id
  id=$(docker compose ps -aq web) || return 1 # a Docker error is not "no container"
  [[ -z "$id" ]] || docker inspect -f '{{.Image}}' "$id"
}
# Replaces the file in one step, so that a killed run cannot leave half a line.
save() { echo "$*" >"$STATE/deployed.new" && mv "$STATE/deployed.new" "$STATE/deployed"; }
# Puts the last healthy image back. Git must not block this: a failed reset only adds a note.
restore_good() {
  note=
  git reset -q --keep "$old" || note=" The checkout could not be reset, so its compose.yaml may be newer."
  docker tag "$good" "$IMAGE:latest" && up && rm -f "$STATE/replacing"
}

# In a function, because the update below replaces this file while bash is reading it.
main() {
  [[ -n "$NOW" || ! -e "$HOME/.config/youknow/autodeploy-off" ]] || exit 0
  mkdir -p "$STATE"
  exec 9>"$STATE/autodeploy.lock"
  flock -n 9 || quit "another update is running"
  cd "$HERE"

  [[ "$(git branch --show-current)" == main ]] || quit "the checkout is not on main" # someone is testing a branch
  # The last version that was healthy: its commit and image ID. Neither HEAD nor the running container can tell this
  # after an interrupted update. On the first run nobody knows which commit the container is from, so "first" makes
  # that run deploy even if the checkout is already on the latest main.
  if [[ ! -s "$STATE/deployed" ]]; then
    image=$(web_image)
    save "$(git rev-parse HEAD)" "${image:--}" first
  fi
  read -r old good first <"$STATE/deployed"
  from=${old:0:7}
  [[ -z "$first" ]] || from="the version from before"
  # Present only while a new image is being tried out. The run that left it was killed, so the site may be broken.
  # Repair it before anything below can stop this run. alert.sh reports a site that stays down.
  # Without a saved image there is nothing to go back to, only a new deployment helps.
  if [[ -e "$STATE/replacing" ]] && docker image inspect "$good" >/dev/null 2>&1; then
    log "the last update did not finish, going back to $from"
    # If the old version does not start either, a fix in main must still get through.
    restore_good || { log "could not go back to $from"; from="$from, which is not healthy"; }
  fi
  timeout 60 git fetch -q origin main
  target=$(git rev-parse origin/main)
  [[ "$old" != "$target" || -n "$first" ]] || quit "already on the latest main, $from"
  [[ -n "$NOW" || "$(cat "$STATE/autodeploy-skip" 2>/dev/null)" != "$target" ]] || exit 0
  short=${target:0:7}

  case "$(checks "$target")" in
    green) ;;
    red) fail "checks failed on $short, the site stays on $from." ;;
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
  # Not simply the running image: after an interrupted update it can be a broken one. The running one is used only if
  # the saved image is gone, for example after an update without this script.
  docker image inspect "$good" >/dev/null 2>&1 || good=$(web_image)
  [[ -z "$good" ]] || docker tag "$good" "$IMAGE:previous"
  git merge -q --ff-only "$target" && [[ "$(git rev-parse HEAD)" == "$target" ]] ||
    fail "could not move the checkout to $short, the site stays on $from. See autodeploy.log."

  if ! docker compose build -q web; then
    git reset -q --keep "$old" || log "could not reset the checkout"
    fail "the image for $short does not build, the site stays on $from."
  fi
  touch "$STATE/replacing"
  if ! up; then
    docker compose logs --tail 30 web || true
    restore_good || fail "$short is not healthy, and the rollback to $from failed. The site is DOWN.$note"
    fail "$short is not healthy, rolled back to $from.$note"
  fi
  # Before the commit is saved, so that a run killed here is repeated completely.
  backup=ok
  if [[ -n "$first" ]] || ! git diff --quiet "$old" "$target" -- backup.mjs compose.yaml; then
    docker compose up -d --no-deps --force-recreate backup || backup=
  fi
  image=$(web_image)
  save "$target" "$image"
  rm -f "$STATE/replacing"
  [[ -n "$backup" ]] || fail "$short is deployed, but the backup container did not start."
  docker image prune -f --filter label=project=youknow >/dev/null
  log "deployed $short"
}

main "$@"
exit

#!/usr/bin/env bash
# Replaces the live database with a copy from the youknow_backups volume. Usage: ./restore.sh app-<time>.sqlite
set -euo pipefail
cd "$(dirname "$0")"

copy="${1:?give the file name of a copy, for example app-2026-12-26T05-22-05Z.sqlite}"
in_backup() { docker compose run --rm -T --no-deps backup "$@" </dev/null; }

# The same lock as autodeploy.sh: an update must not start the site while the files are being replaced.
mkdir -p "$HOME/.local/state/youknow"
exec 9>"$HOME/.local/state/youknow/autodeploy.lock"
flock 9

in_backup test -s "/backups/$copy" || { echo "No such copy: $copy. Nothing was changed." >&2; exit 1; }

# An open connection would write its old changes back over the restored file, so everything stops first.
trap 'docker compose start web backup' EXIT
for service in worker web backup; do
  ids=$(docker compose --profile worker ps -q "$service")
  [[ -z "$ids" ]] || docker stop -t 40 $ids >/dev/null
done

in_backup sh -euc '
  umask 077
  saved=/backups/before-restore-$(date -u +%Y-%m-%dT%H-%M-%SZ)
  mkdir "$saved"
  for file in /data/app.sqlite /data/app.sqlite-wal /data/app.sqlite-shm; do
    [ ! -e "$file" ] || cp -p "$file" "$saved/"
  done
  cp "/backups/$1" /data/app.sqlite.new
  rm -f /data/app.sqlite-wal /data/app.sqlite-shm
  mv /data/app.sqlite.new /data/app.sqlite
  echo "Restored $1. The previous files are in $saved"' sh "$copy"

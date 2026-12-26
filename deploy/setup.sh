#!/usr/bin/env bash
# Installs the systemd units and the nginx site. Usage: see deploy/README.md. Safe to run again.
set -euo pipefail

: "${DOMAIN:?set DOMAIN}" "${NODE_BIN:?set NODE_BIN to a Node 24 binary}"
PORT="${PORT:-3100}"
WORKER_ENTRY="${WORKER_ENTRY:-}" # path relative to app/; without it only the web app is installed
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO_DIR="$(dirname "$HERE")"

die() { echo "setup: $*" >&2; exit 1; }
render() {
  sed -e "s|@REPO_DIR@|$REPO_DIR|g" -e "s|@NODE_BIN@|$NODE_BIN|g" -e "s|@PORT@|$PORT|g" \
    -e "s|@DOMAIN@|$DOMAIN|g" -e "s|@WORKER_ENTRY@|$WORKER_ENTRY|g" "$1"
}

[[ $EUID -eq 0 ]] || die "run with sudo"
[[ "$("$NODE_BIN" --version)" == v24.* ]] || die "$NODE_BIN is not Node 24"
[[ -d "$REPO_DIR/app/.next" ]] || die "build the app first"
services=(web)
if [[ -n "$WORKER_ENTRY" ]]; then
  [[ -f "$REPO_DIR/app/$WORKER_ENTRY" ]] || die "no such file: app/$WORKER_ENTRY"
  services+=(worker)
fi

getent group youknow >/dev/null || groupadd --system youknow
install -d -m 700 /etc/youknow # systemd reads the env files as root, the services cannot
install -d -m 2770 -g youknow /var/lib/youknow

for name in "${services[@]}"; do
  user="youknow-$name"
  # One user per service, so the web app cannot read the worker's environment.
  id "$user" >/dev/null 2>&1 || useradd --system --gid youknow --no-create-home --shell /usr/sbin/nologin "$user"
  runuser -u "$user" -- "$NODE_BIN" --version >/dev/null || die "$user cannot run $NODE_BIN"
  runuser -u "$user" -- test -r "$REPO_DIR/app/package.json" || die "$user cannot read $REPO_DIR"
  [[ -e "/etc/youknow/$name.env" ]] || install -m 600 "$HERE/env/$name.env.example" "/etc/youknow/$name.env"
  render "$HERE/systemd/$user.service" >"/etc/systemd/system/$user.service"
done

# SQLite creates files as 644, which would lock out the second service. Its -wal and -shm files copy this mode.
[[ -e /var/lib/youknow/app.sqlite ]] || install -m 660 -g youknow /dev/null /var/lib/youknow/app.sqlite

site=/etc/nginx/sites-available/youknow.conf
[[ -e "$site" ]] || render "$HERE/nginx/youknow.conf" >"$site" # keep certbot's changes on later runs
ln -sfn "$site" /etc/nginx/sites-enabled/youknow.conf
# A broken file left enabled would also take down the other sites on the next nginx restart.
nginx -t || { rm -f /etc/nginx/sites-enabled/youknow.conf; die "nginx rejected $site"; }

systemctl daemon-reload
echo "Installed: ${services[*]}. Nothing was started. Next: fill in /etc/youknow/*.env, see deploy/README.md"

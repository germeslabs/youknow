#!/usr/bin/env bash
# Run by cron every minute on the host. Sends a Telegram message when the site has been silent for 3 minutes,
# and another one when it is back. The worker is not covered yet: it has to report its last step first.
set -euo pipefail

CONFIG="${ALERT_ENV:-$HOME/.config/youknow/alert.env}"
STATE="${ALERT_STATE:-$HOME/.local/state/youknow}"
URL="${ALERT_URL:-http://127.0.0.1:3100/api/health}"
SILENT_SECONDS=180

# shellcheck source=/dev/null
. "$CONFIG"
: "${TELEGRAM_BOT_TOKEN:?}" "${TELEGRAM_CHAT_ID:?}"
mkdir -p "$STATE"
now=$(date +%s)

send() {
  # The URL holds the token. Read it from stdin, so that it does not show up in the process list.
  printf 'url = "%s/bot%s/sendMessage"\n' "${TELEGRAM_API:-https://api.telegram.org}" "$TELEGRAM_BOT_TOKEN" |
    curl -fsS -m 15 -o /dev/null --config - --data-urlencode "chat_id=$TELEGRAM_CHAT_ID" --data-urlencode "text=$1"
}

if [[ "${1:-}" == --test ]]; then
  send "youknow: test message, alerts work."
elif [[ "${1:-}" == --send ]]; then
  send "$2"
elif curl -fsS -m 10 -o /dev/null "$URL" 2>/dev/null; then
  if [[ -e "$STATE/alerted" ]]; then
    send "youknow: the site is back." && rm "$STATE/alerted"
  fi
  rm -f "$STATE/down-since"
else
  # On a full disk the time cannot be saved. Then report at once: a repeated message is better than none.
  [[ -s "$STATE/down-since" ]] || echo "$now" 2>/dev/null >"$STATE/down-since" || true
  since=$(cat "$STATE/down-since" 2>/dev/null || true)
  if ((now - ${since:-0} >= SILENT_SECONDS)) && [[ ! -e "$STATE/alerted" ]]; then
    # Marked only after a successful send, so a failed message is tried again in a minute.
    send "youknow: the site has not answered for 3 minutes. See deploy/README.md, section Check." && touch "$STATE/alerted"
  fi
fi

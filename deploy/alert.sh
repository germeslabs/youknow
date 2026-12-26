#!/usr/bin/env bash
# Run by cron every minute on the host. Sends a Telegram message when the site or the worker has been silent for
# 3 minutes or the worker reports a problem, and another one when it is over. The codes of the problems and what to do
# are in docs/specs/worker.md, section 10.
set -euo pipefail

CONFIG="${ALERT_ENV:-$HOME/.config/youknow/alert.env}"
STATE="${ALERT_STATE:-$HOME/.local/state/youknow}"
URL="${ALERT_URL:-http://127.0.0.1:3100/api/health}"
SILENT_SECONDS=180
# A problem that comes and goes gives one message, not one every minute.
GONE_SECONDS=300
HELP="https://github.com/germeslabs/youknow/blob/main/docs/specs/worker.md#10-health-and-problems"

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

# Takes the answer of the site. One file in $STATE/problems for every reported code: empty while the problem lasts, then
# with the time of the first answer without it.
check_worker() {
  local silent list codes="" code file name absent new=() gone=()
  silent=$(grep -oE '"workerSilentSeconds":([0-9]+|null)' <<<"$1" | cut -d: -f2 || true)
  list=$(grep -oE '"workerProblems":\[("[a-z0-9_]+"(,"[a-z0-9_]+")*)?\]' <<<"$1" | cut -d: -f2 || true)
  codes=$(grep -oE '[a-z0-9_]+' <<<"$list" || true)
  if [[ "$silent" =~ ^[0-9]+$ ]] && ((silent >= SILENT_SECONDS)); then codes+=$'\nworker_silent'; fi

  mkdir -p "$STATE/problems"
  for code in $codes; do
    if [[ -e "$STATE/problems/$code" ]]; then : >"$STATE/problems/$code"; else new+=("$code"); fi
  done
  for file in "$STATE"/problems/*; do
    [[ -e "$file" ]] || continue
    name=${file##*/}
    # Without a valid field nobody knows whether the problem is gone, so it stays as it is.
    if [[ "$name" == worker_silent ]]; then [[ -n "$silent" ]] || continue; else [[ -n "$list" ]] || continue; fi
    if grep -qxF "$name" <<<"$codes"; then continue; fi
    absent=$(cat "$file")
    if [[ -z "$absent" ]]; then
      echo "$now" >"$file"
    elif ((now - absent >= GONE_SECONDS)); then
      gone+=("$name")
    fi
  done

  # Saved only after a successful send, so a failed message is tried again in a minute.
  if ((${#new[@]})); then
    send "youknow worker, new problem: ${new[*]}. What to do: $HELP"
    for code in "${new[@]}"; do : >"$STATE/problems/$code"; done
  fi
  if ((${#gone[@]})); then
    send "youknow worker, problem is gone: ${gone[*]}."
    for code in "${gone[@]}"; do rm "$STATE/problems/$code"; done
  fi
}

if [[ "${1:-}" == --test ]]; then
  send "youknow: test message, alerts work."
elif [[ "${1:-}" == --send ]]; then
  send "$2"
elif health=$(curl -fsS -m 10 "$URL" 2>/dev/null); then
  if [[ -e "$STATE/alerted" ]]; then
    send "youknow: the site is back." && rm "$STATE/alerted"
  fi
  rm -f "$STATE/down-since"
  check_worker "$health"
else
  # On a full disk the time cannot be saved. Then report at once: a repeated message is better than none.
  [[ -s "$STATE/down-since" ]] || echo "$now" 2>/dev/null >"$STATE/down-since" || true
  since=$(cat "$STATE/down-since" 2>/dev/null || true)
  if ((now - ${since:-0} >= SILENT_SECONDS)) && [[ ! -e "$STATE/alerted" ]]; then
    # Marked only after a successful send, so a failed message is tried again in a minute.
    send "youknow: the site has not answered for 3 minutes. See deploy/README.md, section Check." && touch "$STATE/alerted"
  fi
fi

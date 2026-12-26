#!/usr/bin/env bash
# Keeps short rounds coming one after another: every 5 minutes it asks the worker for a round from the template `demo` that
# starts 10 minutes later. The last one ends at 23:00 on 27 December 2026 in Chiang Mai. See README.md.
set -u

step=300
lead=600
off=~/.config/youknow/short-rounds-off
last=$(date -d '2026-12-27T22:55:00+07:00' +%s)
cd "$(dirname "$(readlink -f "$0")")" || exit 1

# `request-round` counts the delay from the time of the latest block, so a round would start a few seconds off the minute.
# This gives the command the block time that leads to the exact start. It changes nothing for the running worker.
pin='const t = Number(process.env.ROUND_START) - Number(process.env.ROUND_LEAD);
const ask = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const response = await ask(url, options);
  if (!String(options?.body).includes("eth_getBlockByNumber")) return response;
  const answer = await response.json();
  if (answer.result) answer.result.timestamp = "0x" + t.toString(16);
  return new Response(JSON.stringify(answer), { status: response.status, headers: { "content-type": "application/json" } });
};'
pin="data:text/javascript;base64,$(printf %s "$pin" | base64 -w 0)"

request() {
  timeout 120 docker compose exec -T -e ROUND_START="$1" -e ROUND_LEAD="$lead" worker \
    node --import "$pin" dist/commands.js request-round demo --delay "$lead" </dev/null 2>&1 | tail -1
}

start=$((($(date +%s) + lead + step - 1) / step * step))
while [ "$start" -le "$last" ]; do
  wait=$((start - lead - $(date +%s)))
  [ "$wait" -gt 0 ] && sleep "$wait"
  [ -e "$off" ] && break
  # After a pause of the server a round could start before anybody has entered it.
  [ $((start - $(date +%s))) -ge 120 ] && echo "$(date -Is) start $(date -d "@$start" -Is): $(request "$start")"
  start=$((start + step))
done
echo "$(date -Is) stopped"

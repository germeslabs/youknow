#!/usr/bin/env bash
# Runs one CourtMarket deal step by step. The owner of both wallets runs it; see README.md in this folder.
set -euo pipefail

usage() {
  cat <<'TEXT'
Usage: deal.sh <chiado|gnosis> <step> [arguments]

  status                                         wallets, the deal, its deadlines and payouts
  practice                                       Chiado: deploy a test token and a practice court
  deploy                                         deploy the market
  offer <question> <probability> <price> <close> <answer>
                                                 question /ipfs/CID, probability of Yes in basis points,
                                                 price in USDC, minutes until sales close and until the answer
  buy
  answer <yes|no> [evidence /ipfs/CID]
  dispute [evidence /ipfs/CID]
  agent                                          Gnosis: an AI agent checks the seller's answer and, if it is
                                                 false, writes the evidence and prepares the dispute
  ruling <0|1|2>                                 Chiado: ruling of the practice court (refused, Yes, No)
  verify                                         Gnosis: publish the source of the market on Sourcify
  court-step                                     Gnosis: make the next court step if the court is waiting
  claim [seller|buyer|both] [usdc|xdai|both]     pay what is due, or only one side or one coin
  cancel                                         withdraw an unsold offer, then claim the deposits
  upload <file>                                  put a file on IPFS for 0.01 USDC on Base, paid by the buyer

DEAL=<id> selects an older deal. NEW_MARKET=1 lets practice and deploy replace the saved market.
ENV_FILE=<path> is the file with the wallets, STATE_FILE=<path> the file with the addresses and the salt.
TEXT
  exit 1
}

[ $# -ge 2 ] || usage
network=$1 step=$2
shift 2

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
contracts=$(cd "$here/../.." && pwd)
main_checkout=$(cd "$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)/.." && pwd)
env_file=${ENV_FILE:-$main_checkout/contracts/.env}
[ -f "$env_file" ] || { echo "No wallet file: $env_file" >&2; exit 1; }
export PATH="$PATH:$HOME/.foundry/bin"
grep -q -- --start-fresh <<<"$(forge script --help 2>/dev/null)" || {
  echo "This Foundry is too old or missing. Install the version from CI: foundryup --install 1.11.0" >&2
  exit 1
}

read_var() { { grep -m1 "^$1=" "$2" || true; } | cut -d= -f2- | tr -d ' \r"'"'"; }

case $network in
  chiado) rpc=$(read_var CHIADO_RPC_URL "$env_file"); rpc=${rpc:-https://rpc.chiadochain.net}; chain=10200 ;;
  gnosis) rpc=$(read_var GNOSIS_RPC_URL "$env_file"); rpc=${rpc:-https://rpc.gnosischain.com}; chain=100 ;;
  *) usage ;;
esac
rpc=${RPC_URL:-$rpc}
actual_chain=$(cast chain-id --rpc-url "$rpc")
[ "$actual_chain" = "$chain" ] || { echo "The RPC is on chain $actual_chain, expected $chain" >&2; exit 1; }

# The state holds the salt of a hidden forecast. The name matches `.env.*` in .gitignore.
state=${STATE_FILE:-$(dirname "$env_file")/.env.court-$network}
umask 077
touch "$state"

load_state() {
  local name
  for name in USDC COURT MARKET SALT PROBABILITY; do
    unset "$name"
    local value; value=$(read_var "$name" "$state")
    if [ -n "$value" ]; then export "$name=$value"; fi
  done
}
set_state() {
  local rest; rest=$(grep -v "^$1=" "$state" || true)
  printf '%s\n%s=%s\n' "$rest" "$1" "$2" | sed '/^$/d' > "$state.tmp"
  mv "$state.tmp" "$state"
}
load_state

for wallet in SELLER BUYER; do
  export "${wallet}_ADDRESS=$(read_var "${wallet}_ADDRESS" "$env_file")"
done
load_key() {
  local key; key=$(read_var "$1_PRIVATE_KEY" "$env_file")
  [[ "${key#0x}" =~ ^[0-9a-fA-F]{64}$ ]] || { echo "$1_PRIVATE_KEY in the wallet file is not a private key" >&2; exit 1; }
  export "$1_PRIVATE_KEY=0x${key#0x}"
}

script() { (cd "$contracts" && forge script script/court/CourtDeal.s.sol:CourtDeal --rpc-url "$rpc" "$@"); }
# The trace of a failed run contains the salt of a hidden forecast, so only the error itself is shown.
errors() { grep -A4 -E '^Error' <<<"$1" >&2 || echo "forge failed without an error message" >&2; }
# Prints the script's own lines, or the error if it failed.
quiet() {
  local out
  if out=$(script "$@" 2>&1); then
    sed -n '/^== Logs ==/,/^$/p' <<<"$out" | sed '1d;/^$/d;s/^  //'
  else
    errors "$out"
    return 1
  fi
}

backup_state() {
  backup="$state.$(date +%Y%m%d-%H%M%S).$$"
  cp "$state" "$backup"
}
# A repeat while the first transaction still waits could make a second offer or a second market.
require_no_pending() {
  local address=$1 latest pending
  latest=$(cast nonce "$address" --block latest --rpc-url "$rpc")
  pending=$(cast nonce "$address" --block pending --rpc-url "$rpc")
  [ "$latest" = "$pending" ] || { echo "$address has a transaction that is not confirmed yet. Wait and check the status." >&2; exit 1; }
}
require_link() {
  [[ $1 =~ ^/ipfs/[A-Za-z0-9]+(/[A-Za-z0-9._/-]*)?$ ]] || { echo "Not an /ipfs/ link: $1" >&2; exit 1; }
}
require_evidence() {
  if [ -z "$1" ]; then echo "Note: no evidence is attached."; return; fi
  require_link "$1"
  if [ "$network" = gnosis ]; then
    local result=0 reply=
    node "$here/check-case-file.mjs" evidence "$1" || result=$?
    if [ $result -eq 2 ]; then
      # A question, not a refusal: the gateway may be down while the 15-minute window is open.
      read -r -p "The evidence could not be checked. Type anyway to use it: " reply || true
      [ "$reply" = anyway ] || { echo "Not sent."; exit 1; }
    elif [ $result -ne 0 ]; then
      exit 1
    fi
  fi
}

# send <wallet> <signature> [arguments]: simulate, ask on Gnosis, then broadcast.
send() {
  local wallet=$1 out line address record code
  shift
  load_key "$wallet"
  address=${wallet}_ADDRESS
  require_no_pending "${!address}"
  quiet --sig "$@"
  if [ "$network" = gnosis ]; then
    read -r -p "Real money on Gnosis. Type yes to send \"$step\": " reply
    if [ "$reply" != yes ]; then
      # Nothing was sent, so a declined offer must not replace the salt of the previous deal.
      if [ -n "${backup:-}" ]; then cp "$backup" "$state"; fi
      echo "Not sent."
      exit 1
    fi
  fi
  local result=0
  # --start-fresh: without it forge refuses to repeat a step after one failed send.
  out=$(script --broadcast --slow --start-fresh --sig "$@" 2>&1) || result=$?
  # The simulation prints the address too, so it is saved only when the contract is there.
  while read -r line; do
    code=$(cast code "${line#*=}" --rpc-url "$rpc") || code=
    if [[ $code =~ ^0x[0-9a-fA-F]+$ ]]; then
      set_state "${line%%=*}" "${line#*=}"
    else
      echo "No contract seen at the new address. If it appears later, set the ${line%%=*} line in $state to: $line" >&2
    fi
  done < <(sed -n 's/^ *STATE //p' <<<"$out")
  if [ $result -ne 0 ]; then
    errors "$out"
    echo "Sending failed or was not confirmed. Run \"deal.sh $network status\" before trying again." >&2
    exit 1
  fi
  if [ "$step" = court-step ] && grep -q "no court step is possible" <<<"$out"; then return; fi
  record="$contracts/broadcast/CourtDeal.s.sol/$chain/${1%%(*}-latest.json"
  if [ -f "$record" ]; then grep -oE '"hash": *"0x[0-9a-f]{64}"' "$record" | grep -oE '0x[0-9a-f]+' | sed 's/^/transaction /' || true; fi
  echo "Done: $step"
  load_state
}

case $step in
  status)
    quiet --sig "status()"
    ;;
  practice | deploy)
    if [ -n "${MARKET:-}" ] && [ "${NEW_MARKET:-}" != 1 ]; then
      echo "There is a market already: $MARKET. To replace it, finish its deals and set NEW_MARKET=1." >&2
      exit 1
    fi
    backup_state
    send SELLER "$step()"
    ;;
  offer)
    [ $# -eq 5 ] || usage
    question=$1 probability=$2 close=$4 answer_in=$5
    number='^(0|[1-9][0-9]{0,5})$'
    [[ $probability =~ $number && $close =~ $number && $answer_in =~ $number ]] || usage
    require_link "$question"
    [[ $3 =~ ^[0-9]+(\.[0-9]{1,6})?$ ]] || usage
    price=$(cast parse-units "$3" 6)
    if [ "$network" = gnosis ]; then node "$here/check-case-file.mjs" question "$question"; fi
    quiet --sig "requireSaltFree()"
    load_key SELLER
    require_no_pending "$SELLER_ADDRESS"
    old_salt=${SALT:-}
    export SALT="0x$(openssl rand -hex 32)" PROBABILITY="$probability"
    offer=("offer(string,uint256,uint64,uint64)" "$question" "$price" $((close * 60)) $((answer_in * 60)))
    # A trial run first: an offer that cannot be made leaves the saved salt alone.
    quiet --sig "${offer[@]}" >/dev/null
    if [ -n "$old_salt" ]; then echo "The previous deal, if there was one, is now reached with DEAL=<id>, see deal.sh status."; fi
    backup_state
    # Saved before the offer: without the salt the forecast cannot be revealed and the collateral is lost.
    set_state SALT "$SALT"
    set_state PROBABILITY "$PROBABILITY"
    send SELLER "${offer[@]}"
    ;;
  buy) send BUYER "buy()" ;;
  answer)
    case ${1:-} in yes) yes=true ;; no) yes=false ;; *) usage ;; esac
    require_evidence "${2:-}"
    send SELLER "answer(bool,string)" "$yes" "${2:-}"
    ;;
  dispute)
    require_evidence "${1:-}"
    send BUYER "dispute(string)" "${1:-}"
    ;;
  agent)
    [ "$network" = gnosis ] && [ -n "${MARKET:-}" ] || { echo "There is no market on Gnosis." >&2; exit 1; }
    quiet --sig "requireMarket()"
    # The same deal that `dispute` finds, not the latest one: anyone can make offers in the market.
    deal=${DEAL:-$(quiet --sig "status()" | sed -n 's/^deal \([0-9][0-9]*\): .*/\1/p' | head -1)}
    [ -n "$deal" ] || { echo "The deal was not found. Set DEAL=<id>." >&2; exit 1; }
    evidence=$(mktemp -d)/evidence.json result=0
    env -u SALT -u PROBABILITY node "$here/buyer-agent.mjs" "$MARKET" "$deal" "$rpc" "$evidence" || result=$?
    # 10 means dispute. In a rehearsal the deal is over, so there is nothing to send.
    if [ $result -ne 10 ]; then
      if [ $result -ne 0 ] && [ -z "${REPLAY:-}" ]; then
        echo "No dispute was opened. If the window is open, check the answer by hand. To dispute it: DEAL=$deal deal.sh gnosis dispute [evidence /ipfs/CID]" >&2
      fi
      exit $result
    fi
    if [ -n "${REPLAY:-}" ]; then echo "Rehearsal: nothing is sent."; exit 0; fi
    export DEAL=$deal
    # The model takes time, so the window is checked again. Nothing is paid in the last two minutes: the upload
    # itself can take one, and the dispute needs the other.
    if ! left=$(node "$here/buyer-agent.mjs" window "$MARKET" "$deal" "$rpc"); then
      echo "Nothing was paid. The evidence is kept in $evidence" >&2
      echo "If the window is still open, dispute without evidence: DEAL=$deal deal.sh gnosis dispute" >&2
      exit 1
    fi
    export PAY_BEFORE=$(($(date +%s) + left - 120))
    # A person confirms the upload and the dispute.
    if ! link=$("$here/deal.sh" gnosis upload "$evidence" | tee /dev/stderr | tail -1); then
      echo "The evidence was not uploaded and the dispute is NOT open. Before the window closes, either try again:" >&2
      echo "  PAY_BEFORE=$PAY_BEFORE deal.sh gnosis upload $evidence" >&2
      echo "  DEAL=$deal deal.sh gnosis dispute <the link it prints>" >&2
      echo "or dispute without evidence:" >&2
      echo "  DEAL=$deal deal.sh gnosis dispute" >&2
      exit 1
    fi
    exec "$here/deal.sh" gnosis dispute "$link"
    ;;
  ruling)
    [[ ${1:-} =~ ^[012]$ ]] || usage
    send BUYER "practiceRuling(uint256)" "$1"
    ;;
  verify)
    [ "$network" = gnosis ] && [ -n "${MARKET:-}" ] || { echo "There is no market on Gnosis to verify." >&2; exit 1; }
    # The sources here are of the current version, so a market of another one must not reach the explorer.
    quiet --sig "requireMarket()"
    types="constructor(address,address,uint256,uint256,uint256,uint64,uint64,uint64)"
    values=()
    for getter in "usdc()(address)" "court()(address)"; do values+=("$(cast call "$MARKET" "$getter" --rpc-url "$rpc")"); done
    extra=$(cast call "$MARKET" "courtExtraData()(bytes)" --rpc-url "$rpc")
    values+=("$(cast to-dec "0x${extra:2:64}")" "$(cast to-dec "0x${extra:66:64}")")
    for getter in "maxPrice()(uint256)" "revealWindow()(uint64)" "disputeWindow()(uint64)" "courtTimeout()(uint64)"; do
      value=$(cast call "$MARKET" "$getter" --rpc-url "$rpc")
      values+=("${value%% *}")
    done
    echo "Constructor values: ${values[*]}"
    (cd "$contracts" && forge verify-contract "$MARKET" src/court/CourtMarket.sol:CourtMarket --chain 100 \
      --constructor-args "$(cast abi-encode "$types" "${values[@]}")" --watch \
      --verifier sourcify)
    ;;
  court-step) send BUYER "courtStep()" ;;
  claim)
    case ${1:-both} in both | seller | buyer) ;; *) usage ;; esac
    case ${2:-both} in both | usdc | xdai) ;; *) usage ;; esac
    # Anyone may trigger a payout, so one key is enough. A side claims with its own wallet, and the buyer's
    # wallet claims for both. The other wallet does it when the file has no key for the first one.
    if [ "${1:-both}" = seller ]; then signer=SELLER other=BUYER; else signer=BUYER other=SELLER; fi
    if [ -z "$(read_var "${signer}_PRIVATE_KEY" "$env_file")" ]; then signer=$other; fi
    signer_address=${signer}_ADDRESS
    echo "Signed by the configured $(tr '[:upper:]' '[:lower:]' <<<"$signer"): ${!signer_address}"
    send "$signer" "claim(string,string,string)" "${1:-both}" "${2:-both}" "$signer"
    ;;
  cancel) send SELLER "cancel()" ;;
  upload)
    [ -f "${1:-}" ] || usage
    file=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
    node "$here/check-case-file.mjs" any "$file"
    node "$here/upload.mjs" "$file" "$BUYER_ADDRESS" "$here/deal.sh" "$network" sign-upload
    ;;
  sign-upload) # Called by upload.mjs, so that only Foundry gets the key.
    [ $# -eq 5 ] || usage
    load_key BUYER
    quiet --sig "signUpload(address,uint256,uint256,uint256,bytes32)" "$@"
    ;;
  *) usage ;;
esac

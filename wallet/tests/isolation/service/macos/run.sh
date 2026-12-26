#!/bin/bash
# Shows what a program of the signed-in user reaches when the wallet is a launchd daemon with an account of its own.
# ONLY on a throwaway Mac with sudo: it adds an account, a daemon and a right.
set -u
[ "${1:-}" = "--throwaway-computer" ] || { echo "see README.md"; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
folder=/Library/YouKnowStand; label=markets.youknow.stand; account=_youknowstand; right=markets.youknow.stand.pay.1
owner=ykowner; password="Yk-$RANDOM-$RANDOM"; shots=${SHOTS:-/tmp/shots}; mkdir -p "$shots"
sw_vers; uname -m; csrutil status; echo "agent: $(id -u)"

clean() {
  sudo launchctl bootout system/$label 2>/dev/null
  sudo security authorizationdb remove $right 2>/dev/null; sudo security authorizationdb remove $right.new 2>/dev/null
  sudo rm -rf $folder /Library/LaunchDaemons/$label.plist
  sudo sysadminctl -deleteUser $account 2>/dev/null
  sudo sysadminctl -deleteUser $owner 2>/dev/null
}
trap clean EXIT

sudo sysadminctl -addUser $account -UID 499 -roleAccount -shell /usr/bin/false -home /var/empty 2>&1 | tail -2
id $account || exit 1
sudo sysadminctl -addUser $owner -password "$password" 2>&1 | tail -1
sudo mkdir -p $folder/{bin,private,run}
sudo cc -Wall -g -framework Security "$here/stand.c" -o $folder/bin/stand || exit 1
printf 'MARKER-%s' $RANDOM$RANDOM | sudo tee $folder/private/secret >/dev/null
sudo chown -R $account $folder/private $folder/run; sudo chmod 700 $folder/private; sudo chmod 600 $folder/private/secret
sudo tee /Library/LaunchDaemons/$label.plist >/dev/null <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>$label</string><key>UserName</key><string>$account</string>
<key>ProgramArguments</key><array><string>$folder/bin/stand</string><string>keeper</string><string>$folder</string></array>
<key>RunAtLoad</key><true/><key>StandardErrorPath</key><string>/tmp/stand.err</string></dict></plist>
P
sudo launchctl bootstrap system /Library/LaunchDaemons/$label.plist
for _ in $(seq 50); do [ -s $folder/run/pids ] && break; sleep 0.2; done
read -r keeper child uid < $folder/run/pids || { cat /tmp/stand.err; exit 1; }
echo "keeper runs as $uid"

for who in root agent; do
  if [ $who = root ]; then as=(sudo); else as=(env); fi
  "${as[@]}" $folder/bin/stand probe $folder "$keeper" "$child" | sed "s/^/$who /"
  "${as[@]}" ps eww -p "$child" | grep -q MARKER- && echo "$who ps REACHED" || echo "$who ps refused"
  "${as[@]}" lldb --batch -p "$keeper" -o 'p marker' -o detach >"/tmp/lldb.$who" 2>&1
  grep -q MARKER- "/tmp/lldb.$who" && echo "$who memory REACHED" || echo "$who memory refused: $(tail -3 "/tmp/lldb.$who" | tr '\n' ' ')"
done
launchctl kickstart -k system/$label 2>&1 | sed 's/^/agent restart: /'; launchctl bootout system/$label 2>&1 | sed 's/^/agent stop: /'
sleep 2; read -r now _ < $folder/run/pids; echo "keeper was $keeper, is $now, launchd says $(sudo launchctl print system/$label | grep -m1 'pid =')"; [ "$now" = "$keeper" ] && echo "agent restart and stop refused" || echo "agent restart REACHED"

# One right for one request, written by root, with the price in its text.
/usr/libexec/PlistBuddy -c 'Add :class string user' -c 'Add :authenticate-user bool true' -c 'Add :allow-root bool false' \
  -c 'Add :session-owner bool false' -c 'Add :shared bool false' -c 'Add :timeout integer 0' -c 'Add :tries integer 1' \
  -c 'Add :group string staff' -c 'Add :default-prompt dict' \
  -c 'Add :default-prompt: string Pay 0.05 USDC for forecast 17 in round 42 (request 7F3A)' /tmp/right.plist >/dev/null
sudo security authorizationdb write $right < /tmp/right.plist
security authorizationdb write $right.new < /tmp/right.plist >/dev/null 2>&1 && echo "agent add-a-new-right REACHED" || echo "agent add-a-new-right refused"
security authorizationdb read $right 2>/dev/null
echo "--- nobody agreed"; $folder/bin/stand ask $folder $right none
echo "--- wrong password"; $folder/bin/stand ask $folder $right password $owner wrong
echo "--- right password"; $folder/bin/stand ask $folder $right password $owner "$password"
press() { osascript -e "tell application \"System Events\" to tell process \"SecurityAgent\" to $1" 2>&1; }
fill() { # the name and the password of the second test account, then OK
  press "set value of text field 1 of window 1 to \"$owner\""; press "set value of text field 2 of window 1 to \"$1\""; press 'click button "OK" of window 1'
}
for answer in keys cancel wrong right; do
  echo "--- prompt, $answer"
  $folder/bin/stand ask $folder $right prompt & asked=$!
  sleep 5; screencapture -x "$shots/$answer.png"
  press 'get value of static texts of window 1'
  case $answer in
    keys) osascript -e 'tell application "System Events" to keystroke "text"' -e 'tell application "System Events" to key code 53'; sleep 1
      press 'get value of text fields of window 1' ;;
    cancel) press 'click button "Cancel" of window 1' ;;
    wrong) fill nonsense ;;
    right) fill "$password" ;;
  esac
  sleep 4; screencapture -x "$shots/$answer-after.png"
  kill $asked 2>/dev/null; wait $asked 2>/dev/null
  sudo launchctl kickstart -k system/$label; sleep 2 # closes a prompt that is still open
done
exit 0

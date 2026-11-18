#!/bin/sh
# Behavior tests for the space-log command. Run: sh space-log.test.sh
set -u
cmd="$(cd "$(dirname "$0")" && pwd)/space-log"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export HERDR_APP_HOME="$tmp"
inbox="$tmp/data/space-log/inbox"
fails=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected [$3] got [$2]"; fails=$((fails + 1)); fi; }

HC_TERMINAL_ID=t7 sh "$cmd" 'Planned the "edit" flow' >/dev/null
f="$(ls "$inbox"/*.json | head -n 1)"
check "a line lands in the inbox as JSON" "$(jq -r .text "$f")" 'Planned the "edit" flow'
check "the line names its terminal" "$(jq -r .terminal "$f")" "t7"
check "the line has its id" "$(jq -r .id "$f")" "$(basename "$f" .json)"
check "the time is in milliseconds" "$(jq -r '.at > 1700000000000' "$f")" "true"

HC_TERMINAL_ID=t7 sh "$cmd" 'two
lines	and a \ backslash' >/dev/null
g="$(ls -t "$inbox"/*.json | head -n 1)"
check "newlines, tabs and backslashes stay valid JSON" "$(jq -r .text "$g")" 'two lines and a \ backslash'

out="$(env -u HC_TERMINAL_ID sh "$cmd" 'x' 2>&1; echo "exit=$?")"
check "outside Herdr it refuses" "$(printf '%s' "$out" | tail -n 1)" "exit=1"

out="$(HC_TERMINAL_ID=t7 sh "$cmd" 2>&1; echo "exit=$?")"
check "with no text it prints usage and fails" "$(printf '%s' "$out" | tail -n 1)" "exit=2"

ctx="$(printf '{}' | HC_TERMINAL_ID=t7 sh "$cmd" hook | jq -r .hookSpecificOutput.hookEventName)"
check "hook tells the agent about the command at session start" "$ctx" "SessionStart"
none="$(printf '{}' | env -u HC_TERMINAL_ID sh "$cmd" hook; echo "exit=$?")"
check "hook says nothing outside Herdr" "$none" "exit=0"

[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }

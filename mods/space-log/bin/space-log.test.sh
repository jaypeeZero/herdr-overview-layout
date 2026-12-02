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
start="$(printf '{}' | HC_TERMINAL_ID=t7 sh "$cmd" hook | jq -r .hookSpecificOutput.additionalContext)"
check "hook still opens with the phrase other instructions key on" "$(printf '%s' "$start" | cut -c1-29)" "You are running inside Herdr."
check "hook tells the agent about the board" "$(printf '%s' "$start" | grep -c 'space-log board set <key>')" "1"

# The board: the command drops a request and prints the answer the mod writes back.
requests="$tmp/data/space-log/board/requests"
answers="$tmp/data/space-log/board/answers"
# Plays the mod: waits for the next request, then answers it with a status line and a message.
answer_next() {
  i=0
  while [ -z "$(ls "$requests"/*.json 2>/dev/null)" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
  req="$(ls "$requests"/*.json | head -n 1)"
  id="$(basename "$req" .json)"
  cp "$req" "$tmp/last.json"
  [ ! -f "$requests/$id.txt" ] || cp "$requests/$id.txt" "$tmp/last.txt"
  rm -f "$req" "$requests/$id.txt"
  printf '%s\n%s\n' "$1" "$2" >"$answers/$id.txt"
  : >"$answers/$id.done"
}

printf 'release 0.5.0\n  ✅ 1-3  "inputs" \\ done\n\tindented\n' >"$tmp/card"
HC_TERMINAL_ID=t7 sh "$cmd" board set release <"$tmp/card" >"$tmp/out" 2>&1 &
pid=$!
answer_next ok "Saved card release (3 lines)."
wait "$pid"; rc=$?
check "set sends the card key" "$(jq -r .key "$tmp/last.json")" "release"
check "set names its terminal" "$(jq -r .terminal "$tmp/last.json")" "t7"
check "set sends the card text byte for byte" "$(cmp -s "$tmp/card" "$tmp/last.txt" && echo same)" "same"
check "set prints the mod's answer" "$(cat "$tmp/out")" "Saved card release (3 lines)."
check "a saved card exits 0" "$rc" "0"
check "the answer files are removed" "$(ls "$answers")" ""

HC_TERMINAL_ID=t7 sh "$cmd" board clear release >"$tmp/out" 2>&1 &
pid=$!
answer_next refused "refused: card release changed since you last read it."
wait "$pid"; rc=$?
check "clear sends its op" "$(jq -r .op "$tmp/last.json")" "clear"
check "a refusal prints the reason" "$(cat "$tmp/out")" "refused: card release changed since you last read it."
check "a refusal exits 1" "$rc" "1"

HC_TERMINAL_ID=t7 sh "$cmd" board show >"$tmp/out" 2>&1 &
pid=$!
answer_next ok 'Board for space "story": 1 card'
wait "$pid"; rc=$?
check "show sends its op" "$(jq -r .op "$tmp/last.json")" "show"
check "show prints the board" "$(cat "$tmp/out")" 'Board for space "story": 1 card'

out="$(HC_TERMINAL_ID=t7 sh "$cmd" board set 'Bad Key' <"$tmp/card" 2>&1; echo "exit=$?")"
check "a key outside a-z 0-9 - is refused" "$(printf '%s' "$out" | tail -n 1)" "exit=2"
out="$(HC_TERMINAL_ID=t7 sh "$cmd" board set 2>&1; echo "exit=$?")"
check "set with no key is refused" "$(printf '%s' "$out" | tail -n 1)" "exit=2"
out="$(env -u HC_TERMINAL_ID sh "$cmd" board show 2>&1; echo "exit=$?")"
check "the board outside Herdr refuses" "$(printf '%s' "$out" | tail -n 1)" "exit=1"

out="$(HC_TERMINAL_ID=t7 SPACE_LOG_WAIT_TENTHS=3 sh "$cmd" board show 2>&1; echo "exit=$?")"
check "with no answer it says nothing was confirmed and fails" "$(printf '%s' "$out" | tail -n 1)" "exit=1"
check "with no answer the request is withdrawn" "$(ls "$requests")" ""

# The reminder: the mod keeps a ready JSON string per lead terminal; the hook passes it on.
mkdir -p "$tmp/data/space-log/board/remind"
printf '"Board has: release"' >"$tmp/data/space-log/board/remind/t7.ctx"
rem="$(printf '{}' | HC_TERMINAL_ID=t7 sh "$cmd" remind | jq -r .hookSpecificOutput.additionalContext)"
check "remind passes on the terminal's reminder" "$rem" "Board has: release"
rem="$(printf '{}' | HC_TERMINAL_ID=t8 sh "$cmd" remind; echo "exit=$?")"
check "remind says nothing for a terminal with no reminder" "$rem" "exit=0"
rem="$(printf '{}' | env -u HC_TERMINAL_ID sh "$cmd" remind; echo "exit=$?")"
check "remind says nothing outside Herdr" "$rem" "exit=0"

[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }

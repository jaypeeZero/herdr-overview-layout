#!/bin/sh
# Behavior tests for the agent-dispatch hook command. Run: sh agent-dispatch.test.sh
set -u
cmd="$(cd "$(dirname "$0")" && pwd)/agent-dispatch"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export HERDR_APP_HOME="$tmp/herdr-home"
doc="$HERDR_APP_HOME/mods/overview/agent-dispatch.md"
fails=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected [$3] got [$2]"; fails=$((fails + 1)); fi; }

# A HOME holding one Claude agent, one flat Devin agent, and one folder-layout Devin agent.
home="$tmp/home"
mkdir -p "$home/.claude/agents" "$home/.config/devin/agents/scout"
: >"$home/.claude/agents/builder.md"
: >"$home/.config/devin/agents/checker.md"
: >"$home/.config/devin/agents/scout/AGENT.md"

inside() { printf '%s' "$2" | HOME="$home" HC_TERMINAL_ID=t1 sh "$cmd" "$1"; }
outside() { printf '%s' "$2" | env -u HC_TERMINAL_ID HOME="$home" sh "$cmd" "$1"; }
decision() { printf '%s' "$1" | jq -r '.hookSpecificOutput.permissionDecision // empty'; }
claude_agent() { printf '{"tool_name":"Agent","tool_input":{"subagent_type":"%s","prompt":"do it"}}' "$1"; }
devin_subagent() { printf '{"tool_name":"run_subagent","tool_input":{"profile":"%s","task":"do it"}}' "$1"; }

check "outside Herdr, a custom Claude agent runs in-session" "$(outside guard "$(claude_agent builder)")" ""
check "inside Herdr, a custom Claude agent is sent to hc run" "$(decision "$(inside guard "$(claude_agent builder)")")" "deny"
check "inside Herdr, a built-in Claude agent runs in-session" "$(inside guard "$(claude_agent Explore)")" ""
check "inside Herdr, a custom Devin profile is sent to hc run" "$(decision "$(inside guard "$(devin_subagent checker)")")" "deny"
check "inside Herdr, a folder-layout Devin profile is sent to hc run" "$(decision "$(inside guard "$(devin_subagent scout)")")" "deny"
check "inside Herdr, a built-in Devin profile runs in-session" "$(inside guard "$(devin_subagent subagent_explore)")" ""
check "a prompt that only mentions a custom agent is not a dispatch of it" \
  "$(inside guard '{"tool_name":"Agent","tool_input":{"subagent_type":"Explore","prompt":"find where builder is defined"}}')" ""

reason="$(inside guard "$(claude_agent builder)" | jq -r .hookSpecificOutput.permissionDecisionReason)"
case $reason in *"$doc"*) named=yes ;; *) named=no ;; esac
check "the refusal names the dispatch doc" "$named" "yes"
case $reason in *"'builder'"*) named=yes ;; *) named=no ;; esac
check "the refusal names the agent" "$named" "yes"

ctx="$(inside session '{}' | jq -r .hookSpecificOutput.additionalContext)"
case $ctx in *"$doc"*) named=yes ;; *) named=no ;; esac
check "at session start inside Herdr, the agent is pointed at the dispatch doc" "$named" "yes"
check "at session start outside Herdr, nothing is said" "$(outside session '{}')" ""

out="$(outside other '{}' 2>&1; echo "exit=$?")"
check "an unknown mode prints usage and fails" "$(printf '%s' "$out" | tail -n 1)" "exit=2"

[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }

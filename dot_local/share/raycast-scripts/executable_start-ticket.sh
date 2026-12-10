#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Start Jira Ticket with Claude
# @raycast.mode silent

# Optional parameters:
# @raycast.icon 🎫
# @raycast.packageName Claude
# @raycast.argument1 { "type": "text", "placeholder": "Ticket URL or key" }
# @raycast.argument2 { "type": "text", "placeholder": "Notes for Claude", "optional": true }

set -euo pipefail

# Raycast runs with a minimal environment; claude lives in ~/.local/bin.
export PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:/opt/homebrew/bin:$PATH"

input="${1:-}"
text="${2:-}"

# Messages are shown as the Raycast HUD, so keep each to one short line.
if ! key=$(claude-ticket key "$input" 2> /dev/null); then
  echo "Not a Jira ticket"
  exit 1
fi

# The session is named exactly like the ticket. Every tmux target uses the "=" exact-match prefix:
# without it, tmux prefix-matches the session ABC-12 to ABC-123.
session="$key"
start_dir="$HOME/source"

# zsh -ic loads cct and the claude() wrapper; exec zsh keeps the window open so errors stay readable.
if [[ -n "$text" ]]; then
  inner=$(printf 'cct %q %q; exec zsh' "$key" "$text")
else
  inner=$(printf 'cct %q; exec zsh' "$key")
fi
cmd=$(printf 'zsh -ic %q' "$inner")

env_args=()
if [[ -n "${CLAUDE_NAME_DRYRUN:-}" ]]; then
  env_args=(-e "CLAUDE_NAME_DRYRUN=$CLAUDE_NAME_DRYRUN")
fi

# Case A: no session yet.
if ! tmux has-session -t "=$session" 2> /dev/null; then
  tmux new-session -d -s "$session" -n claude -c "$start_dir" "${env_args[@]+"${env_args[@]}"}" "$cmd"
  echo "🎫 Started: $key"
  exit 0
fi

# Window names in use, to find existing claude windows and the next free name.
windows=$(tmux list-windows -t "=$session" -F '#{window_activity} #{window_name}')

new_window() {
  tmux new-window -d -t "=$session:" -n "$1" -c "$start_dir" "${env_args[@]+"${env_args[@]}"}" "$cmd"
  echo "🎫 Started: $session:$1"
}

# Case C: free text means new work, so open another window: claude, claude-2, claude-3, ...
if [[ -n "$text" ]]; then
  name="claude"
  n=2
  while printf '%s\n' "$windows" | cut -d' ' -f2- | grep -Fxq "$name"; do
    name="claude-$n"
    n=$((n + 1))
  done
  new_window "$name"
  exit 0
fi

# Case B: focus the most recently active claude window.
win=$(printf '%s\n' "$windows" | grep -E '^[0-9]+ claude(-[0-9]+)?$' | sort -rn | head -1 | cut -d' ' -f2- || true)
if [[ -z "$win" ]]; then
  # The session was made by hand and has no claude window yet.
  new_window claude
  exit 0
fi

rc=0
tmux-focus "=$session:$win" || rc=$?
if [[ "$rc" -eq 2 ]]; then
  echo "Already running: $session:$win (no tmux client attached)"
  exit 0
fi
[[ "$rc" -eq 0 ]] || exit "$rc"
echo "🔀 Switched to $session:$win"

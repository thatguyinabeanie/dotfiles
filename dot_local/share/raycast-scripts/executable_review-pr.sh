#!/bin/bash

# Raycast Script Command syntax confirmed against:
#   https://raw.githubusercontent.com/raycast/script-commands/master/README.md
#   https://raw.githubusercontent.com/raycast/script-commands/master/documentation/ARGUMENTS.md
# (dropdown arguments need "data": [{"title","value"}], Raycast 1.64.0+)

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Review PR with Claude
# @raycast.mode silent

# Optional parameters:
# @raycast.icon 🔍
# @raycast.packageName Claude
# @raycast.argument1 { "type": "text", "placeholder": "PR URL or Jira ticket" }
# @raycast.argument2 { "type": "dropdown", "placeholder": "Effort", "optional": true, "data": [{"title": "medium", "value": "medium"}, {"title": "low", "value": "low"}, {"title": "high", "value": "high"}, {"title": "xhigh", "value": "xhigh"}, {"title": "max", "value": "max"}] }

set -euo pipefail

# Raycast runs with a minimal environment; claude lives in ~/.local/bin.
export PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:/opt/homebrew/bin:$PATH"

input="${1:-}"
effort="${2:-medium}"
session="review"

case "$effort" in
  low | medium | high | xhigh | max) ;;
  *)
    echo "Unknown effort: $effort"
    exit 1
    ;;
esac

# Messages are shown as the Raycast HUD, so keep each to one short line.
# Exits when window $1 already exists in the review session: focuses it, or only reports it when
# REVIEW_NO_FOCUS is set (the ticket triage agent sets it so launching reviews never moves the screen).
exit_if_running() {
  local name="$1"
  tmux list-windows -t "=$session" -F '#{window_name}' | grep -Fxq "$name" || return 0
  if [[ -n "${REVIEW_NO_FOCUS:-}" ]]; then
    echo "Already running: $session:$name"
    exit 0
  fi
  # tmux-focus picks the most recently active client (Raycast runs outside tmux) and raises Ghostty.
  local rc=0
  tmux-focus "=$session:$name" || rc=$?
  if [[ "$rc" -eq 2 ]]; then
    echo "Already running: $session:$name (no tmux client attached)"
    exit 0
  fi
  [[ "$rc" -eq 0 ]] || exit "$rc"
  echo "🔀 Switched to $session:$name"
  exit 0
}

env_args=()
if [[ -n "${CLAUDE_NAME_DRYRUN:-}" ]]; then
  env_args=(-e "CLAUDE_NAME_DRYRUN=$CLAUDE_NAME_DRYRUN")
fi

if [[ "$input" =~ ^https://github\.com/([^/]+)/([^/]+)/pull/([0-9]+) ]]; then
  repo="${BASH_REMATCH[2]%.git}"
  number="${BASH_REMATCH[3]}"
  name="$repo-$number"
  # ccr clones a missing repo itself, so the window starts in ~/source until the clone exists.
  start_dir="$HOME/source/$repo"
  [[ -d "$start_dir" ]] || start_dir="$HOME/source"
  # zsh -ic loads ccr and the claude() wrapper; exec zsh keeps the window open so errors stay readable.
  inner=$(printf 'ccr %q %q; exec zsh' "$input" "$effort")
  started="🔍 Review started: $session:$name"
elif key=$(claude-ticket key "$input" 2>/dev/null); then
  name="$key"
  start_dir="$HOME/source"
  inner=$(printf 'ccrt %q %q; exec zsh' "$key" "$effort")
  started="🔍 Triage started: $session:$name"
else
  echo "Not a PR URL or Jira ticket"
  exit 1
fi

if ! tmux has-session -t "=$session" 2>/dev/null; then
  tmux new-session -d -s "$session" -c "$HOME/source"
fi

exit_if_running "$name"

tmux new-window -d -t "=$session:" -n "$name" -c "$start_dir" "${env_args[@]+"${env_args[@]}"}" \
  "$(printf 'zsh -ic %q' "$inner")"

echo "$started"

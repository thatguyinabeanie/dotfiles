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
# @raycast.argument1 { "type": "text", "placeholder": "PR URL" }
# @raycast.argument2 { "type": "dropdown", "placeholder": "Effort", "optional": true, "data": [{"title": "medium", "value": "medium"}, {"title": "low", "value": "low"}, {"title": "high", "value": "high"}, {"title": "xhigh", "value": "xhigh"}, {"title": "max", "value": "max"}] }

set -euo pipefail

# Raycast runs with a minimal environment; claude lives in ~/.local/bin.
export PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:/opt/homebrew/bin:$PATH"

url="${1:-}"
effort="${2:-medium}"
session="review"

# Messages are shown as the Raycast HUD, so keep each to one short line.
if [[ ! "$url" =~ ^https://github\.com/([^/]+)/([^/]+)/pull/([0-9]+) ]]; then
  echo "Not a GitHub PR URL"
  exit 1
fi
repo="${BASH_REMATCH[2]%.git}"
number="${BASH_REMATCH[3]}"

case "$effort" in
  low | medium | high | xhigh | max) ;;
  *)
    echo "Unknown effort: $effort"
    exit 1
    ;;
esac

# ccr clones a missing repo itself, so the window starts in ~/source until the clone exists.
start_dir="$HOME/source/$repo"
[[ -d "$start_dir" ]] || start_dir="$HOME/source"

if ! tmux has-session -t "$session" 2>/dev/null; then
  tmux new-session -d -s "$session" -c "$HOME/source"
fi

name="$repo-$number"
if tmux list-windows -t "$session" -F '#{window_name}' | grep -Fxq "$name"; then
  # Raycast runs outside tmux, so there is no "current" client: pick the most recently active one.
  client=$(tmux list-clients -F '#{client_activity} #{client_name}' | sort -rn | head -1 | cut -d' ' -f2-)
  if [[ -z "$client" ]]; then
    echo "Already running: $session:$name (no tmux client attached)"
    exit 0
  fi
  tmux switch-client -c "$client" -t "$session:$name"
  open -a Ghostty
  echo "🔀 Switched to $session:$name"
  exit 0
fi

# zsh -ic loads ccr and the claude() wrapper; exec zsh keeps the window open so errors stay readable.
inner=$(printf 'ccr %q %q; exec zsh' "$url" "$effort")

env_args=()
if [[ -n "${CLAUDE_NAME_DRYRUN:-}" ]]; then
  env_args=(-e "CLAUDE_NAME_DRYRUN=$CLAUDE_NAME_DRYRUN")
fi

tmux new-window -d -t "$session:" -n "$name" -c "$start_dir" "${env_args[@]+"${env_args[@]}"}" \
  "$(printf 'zsh -ic %q' "$inner")"

echo "🔍 Review started: $session:$name"

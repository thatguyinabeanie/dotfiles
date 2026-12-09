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
session="orchestrator"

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

clone="$HOME/source/$repo"
if [[ ! -d "$clone" ]]; then
  echo "No clone at ~/source/$repo"
  exit 1
fi

if ! tmux has-session -t "$session" 2>/dev/null; then
  tmux new-session -d -s "$session" -c "$HOME/source"
fi

name="review-$repo-$number"
if tmux list-windows -t "$session" -F '#{window_name}' | grep -Fxq "$name"; then
  echo "Already running: $session:$name"
  exit 0
fi

# zsh -ic loads ccr and the claude() wrapper; exec zsh keeps the window open so errors stay readable.
inner=$(printf 'ccr %q %q; exec zsh' "$url" "$effort")

env_args=()
if [[ -n "${CLAUDE_NAME_DRYRUN:-}" ]]; then
  env_args=(-e "CLAUDE_NAME_DRYRUN=$CLAUDE_NAME_DRYRUN")
fi

tmux new-window -d -t "$session:" -n "$name" -c "$clone" "${env_args[@]+"${env_args[@]}"}" \
  "$(printf 'zsh -ic %q' "$inner")"

echo "🔍 Review started: $session:$name"

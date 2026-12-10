#!/bin/bash

# Raycast Script Command syntax confirmed against:
#   https://raw.githubusercontent.com/raycast/script-commands/master/README.md
#   https://raw.githubusercontent.com/raycast/script-commands/master/documentation/ARGUMENTS.md
# (dropdown arguments need "data": [{"title","value"}], Raycast 1.64.0+)

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Start Claude
# @raycast.mode silent

# Optional parameters:
# @raycast.icon 🤖
# @raycast.packageName Claude
# @raycast.argument1 { "type": "text", "placeholder": "PR URL or Jira ticket" }
# @raycast.argument2 { "type": "dropdown", "placeholder": "Mode", "optional": true, "data": [{"title": "Auto", "value": "auto"}, {"title": "Work", "value": "work"}, {"title": "Review low", "value": "review-low"}, {"title": "Review medium", "value": "review-medium"}, {"title": "Review high", "value": "review-high"}, {"title": "Review xhigh", "value": "review-xhigh"}, {"title": "Review max", "value": "review-max"}] }
# @raycast.argument3 { "type": "text", "placeholder": "Notes for Claude", "optional": true }

# Starts Claude in a tmux window for a PR or a Jira ticket.
#   Auto:   a PR gets a review at medium effort, a ticket gets work.
#   Work:   a ticket only. cct in a tmux session named after the ticket key.
#   Review: a PR runs ccr in the review session; a ticket runs ccrt (triage) there.
# Set START_CLAUDE_NO_FOCUS to report an already-running window instead of switching to it
# (the ticket triage agent sets it so launching reviews never moves the screen).

set -euo pipefail

# Raycast runs with a minimal environment; claude lives in ~/.local/bin.
export PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:/opt/homebrew/bin:$PATH"

input="${1:-}"
mode="${2:-}"
notes="${3:-}"
[[ -n "$mode" ]] || mode="auto"

# Messages are shown as the Raycast HUD, so keep each to one short line.
case "$mode" in
  auto | work | review-low | review-medium | review-high | review-xhigh | review-max) ;;
  *)
    echo "Unknown mode: $mode"
    exit 1
    ;;
esac

# Classify the input: a GitHub PR URL, or anything claude-ticket accepts as a Jira ticket.
kind=""
if [[ "$input" =~ ^https://github\.com/([^/]+)/([^/]+)/pull/([0-9]+) ]]; then
  kind="pr"
  repo="${BASH_REMATCH[2]%.git}"
  number="${BASH_REMATCH[3]}"
elif key=$(claude-ticket key "$input" 2> /dev/null); then
  kind="ticket"
else
  echo "Not a PR URL or Jira ticket"
  exit 1
fi

if [[ "$mode" == "auto" ]]; then
  if [[ "$kind" == "pr" ]]; then mode="review-medium"; else mode="work"; fi
fi
if [[ "$mode" == "work" && "$kind" == "pr" ]]; then
  echo "Work mode needs a Jira ticket"
  exit 1
fi

# CLAUDE_NAME_DRYRUN has to reach the new window, which tmux starts from its server environment.
env_args=()
if [[ -n "${CLAUDE_NAME_DRYRUN:-}" ]]; then
  env_args=(-e "CLAUDE_NAME_DRYRUN=$CLAUDE_NAME_DRYRUN")
fi

# Focuses window $2 of session $1 and exits, or only reports it when START_CLAUDE_NO_FOCUS is set.
focus_or_report() {
  local session="$1" window="$2"
  if [[ -n "${START_CLAUDE_NO_FOCUS:-}" ]]; then
    echo "Already running: $session:$window"
    exit 0
  fi
  # tmux-focus picks the most recently active client (Raycast runs outside tmux) and raises Ghostty.
  local rc=0
  tmux-focus "=$session:$window" || rc=$?
  if [[ "$rc" -eq 2 ]]; then
    echo "Already running: $session:$window (no tmux client attached)"
    exit 0
  fi
  [[ "$rc" -eq 0 ]] || exit "$rc"
  echo "🔀 Switched to $session:$window"
  exit 0
}

# Builds "zsh -ic '<fn> <args>; exec zsh'". zsh -ic loads the function and the claude() wrapper;
# exec zsh keeps the window open so errors stay readable. Notes are added only when non-empty.
shell_command() {
  local inner
  inner=$(printf '%q ' "$@")
  inner="${inner% }"
  [[ -z "$notes" ]] || inner+=$(printf ' %q' "$notes")
  printf 'zsh -ic %q' "$inner; exec zsh"
}

# Review: PR -> window <repo>-<n> running ccr; ticket -> window <KEY> running ccrt (triage).
start_review() {
  local effort="${mode#review-}" session="review" name start_dir cmd started
  if [[ "$kind" == "pr" ]]; then
    name="$repo-$number"
    # ccr clones a missing repo itself, so the window starts in ~/source until the clone exists.
    start_dir="$HOME/source/$repo"
    [[ -d "$start_dir" ]] || start_dir="$HOME/source"
    cmd=$(shell_command ccr "$input" "$effort")
    started="🔍 Review started: $session:$name"
  else
    name="$key"
    start_dir="$HOME/source"
    cmd=$(shell_command ccrt "$key" "$effort")
    started="🔍 Triage started: $session:$name"
  fi

  if ! tmux has-session -t "=$session" 2> /dev/null; then
    tmux new-session -d -s "$session" -c "$HOME/source"
  fi
  if tmux list-windows -t "=$session" -F '#{window_name}' | grep -Fxq "$name"; then
    focus_or_report "$session" "$name"
  fi

  tmux new-window -d -t "=$session:" -n "$name" -c "$start_dir" "${env_args[@]+"${env_args[@]}"}" "$cmd"
  echo "$started"
}

# Work: cct in a session named exactly like the ticket. Every tmux target uses the "=" exact-match
# prefix: without it, tmux prefix-matches the session ABC-12 to ABC-123.
start_work() {
  local session="$key" start_dir="$HOME/source" cmd windows name n win
  cmd=$(shell_command cct "$key")

  # Case A: no session yet.
  if ! tmux has-session -t "=$session" 2> /dev/null; then
    tmux new-session -d -s "$session" -n claude -c "$start_dir" "${env_args[@]+"${env_args[@]}"}" "$cmd"
    echo "🎫 Started: $key"
    return 0
  fi

  # Window names in use, to find existing claude windows and the next free name.
  windows=$(tmux list-windows -t "=$session" -F '#{window_activity} #{window_name}')

  # Case C: notes mean new work, so open another window: claude, claude-2, claude-3, ...
  if [[ -n "$notes" ]]; then
    name="claude"
    n=2
    while printf '%s\n' "$windows" | cut -d' ' -f2- | grep -Fxq "$name"; do
      name="claude-$n"
      n=$((n + 1))
    done
    open_work_window "$name"
    return 0
  fi

  # Case B: no notes, so focus the most recently active claude window.
  win=$(printf '%s\n' "$windows" | grep -E '^[0-9]+ claude(-[0-9]+)?$' | sort -rn | head -1 | cut -d' ' -f2- || true)
  if [[ -z "$win" ]]; then
    # The session was made by hand and has no claude window yet.
    open_work_window claude
    return 0
  fi
  focus_or_report "$session" "$win"
}

open_work_window() {
  tmux new-window -d -t "=$key:" -n "$1" -c "$HOME/source" "${env_args[@]+"${env_args[@]}"}" "$(shell_command cct "$key")"
  echo "🎫 Started: $key:$1"
}

if [[ "$mode" == "work" ]]; then start_work; else start_review; fi

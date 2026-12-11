#!/bin/bash

# Raycast Script Command syntax confirmed against:
#   https://raw.githubusercontent.com/raycast/script-commands/master/README.md
#   https://raw.githubusercontent.com/raycast/script-commands/master/documentation/ARGUMENTS.md

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Start On-call Triage
# @raycast.mode silent

# Optional parameters:
# @raycast.icon 🚨
# @raycast.packageName Claude
# @raycast.argument1 { "type": "text", "placeholder": "Zendesk link or number, or PagerDuty link" }
# @raycast.argument2 { "type": "text", "placeholder": "Notes for Claude", "optional": true }

# Starts a Claude on-call triage agent in ~/source, in the tmux window zd-<ticket> or pd-<incident>
# of the on-call session. The tmux and focus logic lives in start-claude.sh (mode on-call).

set -euo pipefail

exec "$(dirname "$0")/start-claude.sh" "${1:-}" on-call "${2:-}"

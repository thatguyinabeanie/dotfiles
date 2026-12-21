#!/usr/bin/env bash
# PostToolUse hook (Edit|Write|MultiEdit): fast, scoped checks on the file Claude just changed.
#   popsicle: Jest tests related to the edited file (jest --findRelatedTests), never the full suite.
#   console:  rubocop on the edited file only. No rspec: console specs need the Docker Postgres
#             and would collide with parallel agents (see engineering-rules "Local" section).
# Anything else: exit 0 silently. A broken toolchain never blocks an edit; it only adds a note.
set -uo pipefail

# Hooks run without an interactive shell, so mise-managed node and ruby are not on PATH by default.
export PATH="$HOME/.local/share/mise/shims:$PATH"

file=$(jq -r '.tool_input.file_path // empty')
[ -n "$file" ] && [ -f "$file" ] || exit 0

# Worktrees are nested inside each repo (.claude/worktrees or .worktrees), so a prefix match on
# the main clone covers them too; the checks then run from the worktree's own top level.
top=$(git -C "$(dirname "$file")" rev-parse --show-toplevel 2>/dev/null) || exit 0

# Writes a JSON note into Claude's context without failing the tool call.
note() {
  jq -n --arg msg "$1" '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext: $msg}}'
  exit 0
}

case "$file" in
  "$HOME"/source/popsicle/*.ts | "$HOME"/source/popsicle/*.tsx | \
  "$HOME"/source/popsicle/*.js | "$HOME"/source/popsicle/*.jsx)
    check="jest related tests"
    # A fresh worktree may have no node_modules yet; skip instead of installing.
    [ -x "$top/node_modules/.bin/jest" ] || note "post-edit-checks: skipped Jest, no node_modules in $top."
    output=$(cd "$top" && "$top/node_modules/.bin/jest" --findRelatedTests "$file" \
      --passWithNoTests --silent 2>&1)
    status=$?
    ;;
  "$HOME"/source/console/*.rb | "$HOME"/source/console/*.rake | \
  "$HOME"/source/console/*/Gemfile | "$HOME"/source/console/Gemfile)
    check="rubocop"
    # Missing gems (Bundler::GemNotFound) would look like a lint failure; report it as a skip.
    (cd "$top" && bundle check >/dev/null 2>&1) ||
      note "post-edit-checks: skipped rubocop, gems missing in $top (run bundle install)."
    # --force-exclusion keeps .rubocop_todo.yml / Exclude lists working for an explicit file path.
    output=$(cd "$top" && bundle exec rubocop --force-exclusion --format simple "$file" 2>&1)
    status=$?
    ;;
  *)
    exit 0
    ;;
esac

# Clean: say nothing, so passing checks cost no context.
[ "$status" -eq 0 ] && exit 0

# Failing: exit 2 so Claude Code shows stderr to Claude and it fixes the problem right away.
# Only the tail is sent: Jest failure dumps are long, and keeping context small is the point.
{
  echo "post-edit-checks: $check failed for $file (exit $status). Last 40 lines:"
  echo "$output" | tail -40
} >&2
exit 2

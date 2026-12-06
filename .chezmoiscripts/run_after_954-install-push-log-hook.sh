#!/usr/bin/env bash
# Install a small pre-push hook into every git repo under ~/source/*/ and the dotfiles repo (macOS). When you push, the hook logs
# ONE line to the brain-auto "git-push" daily note (commit subjects and the remote NAME only). It runs
# BEFORE the push finishes (git has no post-push hook), so a push that is then rejected is still logged.
# Runs on every apply (not run_onchange) so a newly cloned repo gets the hook on the next apply.
# .git/hooks does not sync between machines, which is why chezmoi installs it.
#
# Safe by design: it never overwrites a pre-push hook it did not write (it skips that repo quietly),
# never fails the apply, runs no git command, and prints only when it installs or updates a hook.
# Test overrides: PUSH_LOG_SCAN_DIR (default ~/source), PUSH_LOG_DOTFILES_DIR (default the chezmoi source repo),
# PUSH_LOG_STATE_FILE (the "already warned" list).
set -uo pipefail

SCAN="${PUSH_LOG_SCAN_DIR:-$HOME/source}"
STATE="${PUSH_LOG_STATE_FILE:-${XDG_STATE_HOME:-$HOME/.local/state}/assistant/push-log-hook-warned}"
DOTFILES="${PUSH_LOG_DOTFILES_DIR:-$HOME/.local/share/chezmoi}"
PREFIX="# git-push-log-hook"

# The shim. Read the quoted heredoc as literal text, so nothing in it is expanded here.
WANT=$(cat << 'EOF'
#!/bin/sh
# git-push-log-hook v1 (managed by chezmoi: .chezmoiscripts/run_after_954-install-push-log-hook.sh)
# Logs one line per push to brain-auto. It must never block, slow, or fail a push: every path exits 0.
# git gives $1 = remote name, $2 = remote URL (never logged), and stdin lines "<lref> <lsha> <rref> <rsha>".
remote="$1"
pos=""
neg=""
newref=0
while read -r _lref lsha rref rsha; do
  case "$rref" in refs/t3/*) continue ;; esac # T3 Code checkpoint refs are not real pushes
  case "$lsha" in *[!0]*) ;; *) continue ;; esac # all zeros = deleting a branch, nothing to log
  pos="$pos $lsha"
  case "$rsha" in
    *[!0]*)
      # Only use the old remote tip when this clone has it, or git log would fail.
      if git cat-file -e "$rsha^{commit}" 2> /dev/null; then neg="$neg $rsha"; else newref=1; fi
      ;;
    *) newref=1 ;;
  esac
done
bin="${BRAIN_AUTO_BIN:-$HOME/.local/bin/brain-auto}"
[ -x "$bin" ] || exit 0
[ -n "$pos" ] || exit 0
# The commit list is built here, before the push finishes, because git then moves the remote-tracking
# refs and "not on any remote" would be empty. A new branch lists only commits no remote ref has, capped.
[ "$newref" -eq 1 ] && neg="$neg --remotes"
tmp=$(mktemp "${TMPDIR:-/tmp}/push-log.XXXXXX" 2> /dev/null) || exit 0
# shellcheck disable=SC2086 # the shas are hex words, splitting is intended
git log --format=%s --max-count=51 $pos --not $neg > "$tmp" 2> /dev/null
common=$(git rev-parse --path-format=absolute --git-common-dir 2> /dev/null)
case "$common" in
  */.git) repo=$(basename "$(dirname "$common")") ;;
  *) repo=$(basename "$PWD") ;;
esac
at=$(date +%s)
# Background it with every stream closed so git never waits for it. The temp file is removed afterwards.
(
  "$bin" push-log --repo "$repo" --remote "$remote" --subjects-file "$tmp" --at "$at"
  rm -f "$tmp"
) > /dev/null 2>&1 < /dev/null &
exit 0
EOF
)

# Remember repos already warned about, so a repo with core.hooksPath does not warn on every apply.
already_warned() { grep -qxF "$1" "$STATE" 2> /dev/null; }
remember_warned() {
  mkdir -p "$(dirname "$STATE")" 2> /dev/null && printf '%s\n' "$1" >> "$STATE" 2> /dev/null
  return 0
}

install_one() {
  local repo="$1" hooks hook tmp
  hooks="$repo/.git/hooks"
  hook="$hooks/pre-push"
  # core.hooksPath makes git ignore .git/hooks. Read as plain text, no git.
  if grep -qiE '^[[:space:]]*hooksPath[[:space:]]*=' "$repo/.git/config" 2> /dev/null; then
    if ! already_warned "$repo"; then
      echo "push-log hook: $repo sets core.hooksPath, so .git/hooks is ignored and no hook was installed" >&2
      remember_warned "$repo"
    fi
    return 0
  fi
  if [ -e "$hook" ] || [ -L "$hook" ]; then
    # A symlink or a file without our marker is somebody else's hook: leave it alone.
    [ -L "$hook" ] && return 0
    grep -qF "$PREFIX" "$hook" 2> /dev/null || return 0
    [ "$(cat "$hook")" = "$WANT" ] && return 0
  fi
  mkdir -p "$hooks" 2> /dev/null || return 0
  tmp=$(mktemp "$hooks/.pre-push.XXXXXX" 2> /dev/null) || return 0
  if ! { printf '%s\n' "$WANT" > "$tmp" && chmod 755 "$tmp"; } 2> /dev/null; then
    rm -f "$tmp"
    return 0
  fi
  if [ -e "$hook" ]; then
    mv -f "$tmp" "$hook" 2> /dev/null || rm -f "$tmp"
  else
    # -n: if a foreign hook appeared since the check above, keep it.
    mv -n "$tmp" "$hook" 2> /dev/null
    rm -f "$tmp"
  fi
  [ "$(cat "$hook" 2> /dev/null)" = "$WANT" ] && echo "push-log hook: installed $hook"
}

# A repo has its own .git directory (a .git file means a worktree or submodule, which shares another repo's hooks).
is_repo() { [ -d "$1/.git" ] && [ ! -L "$1/.git" ]; }
for repo in "$SCAN"/*/ "$DOTFILES"; do
  repo="${repo%/}"
  is_repo "$repo" || continue
  install_one "$repo" || true
done
exit 0

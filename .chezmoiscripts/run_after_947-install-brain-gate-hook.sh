#!/usr/bin/env bash
# Install the vault pre-commit hook that runs brain-gate (every machine). Runs on every apply (not
# run_onchange), so it also installs after a late or repeated vault clone. It is idempotent and quiet.
# .git/hooks does not sync between machines, so chezmoi installs a small shim into it. The shim calls
# ~/.local/bin/brain-gate, so updating the gate never needs a reinstall.
#
# Safe by design: it never overwrites a hook it did not write (it says so and carries on), never
# fails the apply, and runs no git command against the vault.
# Test override: BRAIN_GATE_VAULT points it at another repo (see the R2.4 test in the migration plan).
set -uo pipefail

VAULT="${BRAIN_GATE_VAULT:-$HOME/.local/share/obsidian}"
MARKER="# brain-gate-hook v1 (managed by chezmoi: .chezmoiscripts/run_after_947-install-brain-gate-hook.sh)"

if [ ! -d "$VAULT/.git" ]; then
  echo "brain-gate hook: skipped, $VAULT is not a git repo (not cloned yet, or a gitfile)"
  exit 0
fi
# core.hooksPath would make git ignore .git/hooks. Read as a plain file, no git.
if grep -qiE '^[[:space:]]*hooksPath[[:space:]]*=' "$VAULT/.git/config" 2> /dev/null; then
  echo "brain-gate hook: WARNING core.hooksPath is set in $VAULT/.git/config, so .git/hooks is ignored and the gate will not run" >&2
fi

HOOK="$VAULT/.git/hooks/pre-commit"
WANT=$(cat << EOF
#!/bin/sh
$MARKER
# Runs brain-gate on the staged files. Exit 1 from the gate means "refused". If the gate is missing
# or crashes, refuse only when files under work/ are staged, so personal commits are never blocked.
gate="\${BRAIN_GATE_BIN:-\$HOME/.local/bin/brain-gate}"
if [ -x "\$gate" ]; then
  "\$gate" --hook
  rc=\$?
else
  echo "brain-gate: \$gate not found" >&2
  rc=127
fi
[ "\$rc" -eq 0 ] && exit 0
[ "\$rc" -eq 1 ] && exit 1
if [ -n "\$(git diff --cached --name-only -- work)" ]; then
  echo "brain-gate: the gate failed (exit \$rc) and files under work/ are staged, refusing" >&2
  exit 1
fi
echo "brain-gate: the gate failed (exit \$rc), nothing staged under work/, allowing the commit" >&2
exit 0
EOF
)

if [ -f "$HOOK" ]; then
  if [ "$(cat "$HOOK")" = "$WANT" ]; then
    echo "brain-gate hook: already up to date ($HOOK)"
    exit 0
  fi
  if ! grep -qF "# brain-gate-hook" "$HOOK"; then
    echo "brain-gate hook: NOT installed, $HOOK exists and is not ours. Merge it by hand: call 'brain-gate --hook' from it." >&2
    exit 0
  fi
fi

mkdir -p "$VAULT/.git/hooks"
tmp=$(mktemp "$VAULT/.git/hooks/.pre-commit.XXXXXX") || { echo "brain-gate hook: cannot write in $VAULT/.git/hooks" >&2; exit 0; }
printf '%s\n' "$WANT" > "$tmp"
chmod 755 "$tmp"
mv "$tmp" "$HOOK"
echo "brain-gate hook: installed $HOOK"

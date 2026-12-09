#!/usr/bin/env bash
# Install the vault hooks (every machine): pre-commit runs brain-gate and then brain-secret-scan on the
# staged changes; pre-push runs brain-secret-scan on the commits being pushed. Both hooks refuse first on a
# work Mac: work Macs treat the personal brain as read-only (12/09/2026). Runs on every apply (not
# run_onchange), so it also installs after a late or repeated vault clone. It is idempotent and quiet.
# .git/hooks does not sync between machines, so chezmoi installs small shims into it. The shims call
# ~/.local/bin/brain-gate and ~/.local/bin/brain-secret-scan, so updating either never needs a reinstall.
#
# Safe by design: it never overwrites a hook it did not write (it says so and carries on), never
# fails the apply, and runs no git command against the vault.
# Test override: BRAIN_GATE_DIR points it at another repo (see the R2.4 test in the migration plan).
# The shims read BRAIN_GATE_BIN and BRAIN_SECRET_SCAN_BIN at run time, so a test can point them at the
# chezmoi source copies before an apply.
set -uo pipefail

VAULT="${BRAIN_GATE_DIR:-$HOME/.local/share/brain}"
SRC=".chezmoiscripts/run_after_947-install-brain-gate-hook.sh"
# v2 adds the secret scan, v3 the work-Mac read-only refusal. The "# brain-gate-hook" prefix is how a v1 hook is recognised as ours.
MARKER="# brain-gate-hook v3 (managed by chezmoi: $SRC)"
PUSH_MARKER="# brain-secret-scan-hook v3 (managed by chezmoi: $SRC)"

if [ ! -d "$VAULT/.git" ]; then
  echo "brain hooks: skipped, $VAULT is not a git repo (not cloned yet, or a gitfile)"
  exit 0
fi
# core.hooksPath would make git ignore .git/hooks. Read as a plain file, no git.
if grep -qiE '^[[:space:]]*hooksPath[[:space:]]*=' "$VAULT/.git/config" 2> /dev/null; then
  echo "brain hooks: WARNING core.hooksPath is set in $VAULT/.git/config, so .git/hooks is ignored and the hooks will not run" >&2
fi

# Shared refusal. The flag is the one chezmoi stores at init; the path is absolute on purpose.
READONLY_GUARD() {
  cat << EOF
# 0. Work Macs treat the personal brain as read-only: no commits, no pushes.
if [ "\$(/usr/bin/defaults read com.chezmoi.config work_environment 2> /dev/null)" = "true" ]; then
  echo "brain $1: refused. Work Macs treat the personal brain as read-only." >&2
  exit 1
fi
EOF
}

WANT=$(cat << EOF
#!/bin/sh
$MARKER
$(READONLY_GUARD pre-commit)
# 1. brain-gate on the staged files. Exit 1 from the gate means "refused". If the gate is missing or
#    crashes, refuse only when files under work/ are staged, so personal commits are never blocked.
gate="\${BRAIN_GATE_BIN:-\$HOME/.local/bin/brain-gate}"
if [ -x "\$gate" ]; then
  "\$gate" --hook
  rc=\$?
else
  echo "brain-gate: \$gate not found" >&2
  rc=127
fi
[ "\$rc" -eq 1 ] && exit 1
if [ "\$rc" -ne 0 ]; then
  if [ -n "\$(git diff --cached --name-only -- work)" ]; then
    echo "brain-gate: the gate failed (exit \$rc) and files under work/ are staged, refusing" >&2
    exit 1
  fi
  echo "brain-gate: the gate failed (exit \$rc), nothing staged under work/, allowing the commit" >&2
fi
# 2. Secret scan of the staged changes. Unlike the gate, it fails closed: any non-zero exit refuses.
scan="\${BRAIN_SECRET_SCAN_BIN:-\$HOME/.local/bin/brain-secret-scan}"
if [ ! -x "\$scan" ]; then
  echo "brain-secret-scan: \$scan not found, refusing the commit (run chezmoi apply)" >&2
  exit 1
fi
"\$scan" hook pre-commit || exit 1
exit 0
EOF
)

PUSH_WANT=$(cat << EOF
#!/bin/sh
$PUSH_MARKER
$(READONLY_GUARD pre-push)
# Secret scan of the commits being pushed (stdin: one ref line each). The backstop for a commit made
# with --no-verify. Fails closed: any non-zero exit refuses the push.
scan="\${BRAIN_SECRET_SCAN_BIN:-\$HOME/.local/bin/brain-secret-scan}"
if [ ! -x "\$scan" ]; then
  echo "brain-secret-scan: \$scan not found, refusing the push (run chezmoi apply)" >&2
  exit 1
fi
"\$scan" hook pre-push "\$1" "\$2" || exit 1
exit 0
EOF
)

# install_hook <name> <our-marker-prefix> <content>: write the hook unless a hook we did not write is there.
install_hook() {
  local hook="$VAULT/.git/hooks/$1" prefix="$2" want="$3" tmp
  if [ -f "$hook" ]; then
    if [ "$(cat "$hook")" = "$want" ]; then
      echo "brain hooks: $1 already up to date ($hook)"
      return 0
    fi
    if ! grep -qF "$prefix" "$hook"; then
      echo "brain hooks: $1 NOT installed, $hook exists and is not ours. Merge it by hand." >&2
      return 0
    fi
  fi
  mkdir -p "$VAULT/.git/hooks"
  tmp=$(mktemp "$VAULT/.git/hooks/.$1.XXXXXX") || { echo "brain hooks: cannot write in $VAULT/.git/hooks" >&2; return 0; }
  printf '%s\n' "$want" > "$tmp"
  chmod 755 "$tmp"
  mv "$tmp" "$hook"
  echo "brain hooks: installed $hook"
}

install_hook pre-commit "# brain-gate-hook" "$WANT"
install_hook pre-push "# brain-secret-scan-hook" "$PUSH_WANT"

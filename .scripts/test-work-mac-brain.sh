#!/usr/bin/env bash
# shellcheck disable=SC2319,SC2016  # "check <name> 0 $?" reads the test before it; stubs are literal text
# Tests that brain-backup on a work Mac only commits and pushes the work brain and leaves the
# personal brain alone (agents own that one). Run: bash .scripts/test-work-mac-brain.sh
# Everything runs under a temporary HOME with temporary git repos. The real HOME is never used.
set -u
# The caller's shell may point these at the real HOME (BRAIN_DIR names the real vault).
unset BRAIN_DIR BRAINS_CONF WORK_ENVIRONMENT XDG_CONFIG_HOME XDG_STATE_HOME XDG_DATA_HOME
SRC=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
T=$(mktemp -d "${TMPDIR:-/tmp}/work-mac-brain.XXXXXX")
trap 'rm -rf "$T"' EXIT
export GIT_CONFIG_GLOBAL="$T/gitconfig" GIT_CONFIG_NOSYSTEM=1 PYTHONDONTWRITEBYTECODE=1
printf '[user]\n\tname = t\n\temail = t@example.invalid\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n' > "$GIT_CONFIG_GLOBAL"

# python3 may be a version-manager shim that fails under a temporary HOME, so resolve it first.
PY=$(python3 -c 'import sys; print(sys.executable)')

pass=0 fail=0
check() { # check <name> <expected rc> <actual rc>
  if [ "$2" = "$3" ]; then echo "PASS $1"; pass=$((pass + 1)); else echo "FAIL $1 (want $2, got $3)"; fail=$((fail + 1)); fi
}

VAULT_REMOTE="$T/remotes/thatguyinabeanie/obsidian-vault.git"
git init -q --bare "$VAULT_REMOTE"
git clone -q "$VAULT_REMOTE" "$T/seed" 2> /dev/null
echo note > "$T/seed/note.md" && echo idx > "$T/seed/Index.md" && echo '*.local' > "$T/seed/.gitignore"
git -C "$T/seed" add . && git -C "$T/seed" commit -qm seed && git -C "$T/seed" push -q origin main

H=""
new_home() { # new_home <name>: a fresh HOME holding a clean clone at .local/share/brain
  H="$T/home-$1"
  mkdir -p "$H/.local/share"
  git clone -q "$VAULT_REMOTE" "$H/.local/share/brain"
}

# --- brain-backup never touches the personal brain, still commits and pushes the work brain ----------------
new_home backup
mkdir -p "$H/.config/brain-backup" "$H/.config/assistant" "$H/.local/state/assistant" "$T/stubs"
ln -s "$SRC/dot_local/lib" "$H/.local/lib"
git init -q --bare "$T/work.git"
git clone -q "$T/work.git" "$H/work-brain" 2> /dev/null
git -C "$H/work-brain" commit -q --allow-empty -m init && git -C "$H/work-brain" push -q origin HEAD
echo "WORK_BRAIN_DIR=$H/work-brain" > "$H/.config/assistant/brains.conf"
# A leftover BRAIN_BACKUP_VAULT line from an old env file must be ignored.
printf 'BRAIN_BACKUP_WORK=true\nBRAIN_BACKUP_VAULT="$HOME/.local/share/brain"\n' > "$H/.config/brain-backup/env"
echo prompt > "$H/.config/brain-backup/prompt.md"
touch "$H/.local/state/assistant/claude-paused"
for s in mise osascript; do printf '#!/bin/sh\nexit 0\n' > "$T/stubs/$s"; chmod 755 "$T/stubs/$s"; done
echo more > "$T/seed/upstream.md" && git -C "$T/seed" add . && git -C "$T/seed" commit -qm upstream && git -C "$T/seed" push -q origin main
echo local > "$H/.local/share/brain/local.md"
echo work > "$H/work-brain/work.md"
v_head=$(git -C "$H/.local/share/brain" rev-parse HEAD)
v_remote=$(git -C "$VAULT_REMOTE" rev-parse main)
# brain-backup reads brains-conf.sh from HOME/.local/lib and claude-digest.sh beside it.
env HOME="$H" PATH="$T/stubs:$PATH" \
  bash "$SRC/dot_local/bin/executable_brain-backup" now > /dev/null 2>&1
check "brain-backup now succeeds" 0 $?
LOG="$H/.local/state/assistant/brain-backup.log"
[ "$(git -C "$H/.local/share/brain" rev-parse HEAD)" = "$v_head" ] && [ -f "$H/.local/share/brain/local.md" ] &&
  [ ! -e "$H/.local/share/brain/upstream.md" ] && [ "$(git -C "$VAULT_REMOTE" rev-parse main)" = "$v_remote" ]
check "vault: not pulled, committed or pushed" 0 $?
grep -q 'vault' "$LOG"
check "log never mentions the vault" 1 $?
[ "$(git -C "$T/work.git" rev-parse main)" = "$(git -C "$H/work-brain" rev-parse HEAD)" ] &&
  grep -q 'git\[work\]: pushed' "$LOG"
check "work brain: committed and pushed" 0 $?

# --- personal-brain writers skip on a work Mac -------------------------------------------------------
# WORK_ENVIRONMENT=true stands in for the flag chezmoi stores. The vault is present, as on the real work Mac.
new_home gates
ln -s "$SRC/dot_local/lib" "$H/.local/lib"
printf 'x\n' > "$H/.local/share/brain/Todo.md"
before=$(git -C "$H/.local/share/brain" status --porcelain | wc -l | tr -d ' ')
env HOME="$H" WORK_ENVIRONMENT=true bash "$SRC/dot_local/bin/executable_self-reflect" daily > "$T/reflect.txt" 2>&1
check "self-reflect on a work Mac exits 0" 0 $?
grep -q "skip: work Mac, personal brain is read-only" "$T/reflect.txt"
check "self-reflect on a work Mac says it skipped" 0 $?
[ ! -e "$H/.local/share/brain/assistant" ] && [ "$(cat "$H/.local/share/brain/Todo.md")" = x ]
check "self-reflect left the personal brain alone" 0 $?
env HOME="$H" WORK_ENVIRONMENT=true "$PY" "$SRC/dot_local/bin/executable_brain-index" personal > "$T/index.txt" 2>&1
check "brain-index personal on a work Mac exits 0" 0 $?
grep -q "skip: work Mac, personal brain is read-only" "$T/index.txt"
check "brain-index personal on a work Mac says it skipped" 0 $?
[ "$(git -C "$H/.local/share/brain" status --porcelain | wc -l | tr -d ' ')" = "$before" ]
check "brain-index wrote nothing into the personal brain" 0 $?

echo "passed $pass, failed $fail"
[ "$fail" -eq 0 ]

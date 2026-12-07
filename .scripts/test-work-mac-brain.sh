#!/usr/bin/env bash
# shellcheck disable=SC2319,SC2016  # "check <name> 0 $?" reads the test before it; stubs are literal text
# Tests the rule "a work Mac does not keep the personal brain": the removal script, brain-backup,
# brain-health, self-reflect and note-capture. Run: bash .scripts/test-work-mac-brain.sh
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

# --- removal script -------------------------------------------------------------------------------
# Strip the template's first and last lines, and point the defaults read at a fake.
for v in true false; do printf '#!/bin/sh\necho %s\n' "$v" > "$T/defaults-$v"; chmod 755 "$T/defaults-$v"; done
printf '#!/bin/sh\nexit 1\n' > "$T/defaults-unset" && chmod 755 "$T/defaults-unset"
for v in true false unset; do
  sed -e 1d -e '$d' "$SRC/.chezmoiscripts/run_after_946-remove-personal-brain-on-work.sh.tmpl" |
    sed "s#/usr/bin/defaults#$T/defaults-$v#" > "$T/remove-$v.sh"
done

H=""
new_home() { # new_home <name>: a fresh HOME holding a clean clone at .local/share/brain
  H="$T/home-$1"
  mkdir -p "$H/.local/share"
  git clone -q "$VAULT_REMOTE" "$H/.local/share/brain"
}
remove() { env HOME="$H" bash "$T/remove-$1.sh" > "$T/out.txt" 2>&1; }
moved() { [ ! -e "$H/.local/share/brain" ] && ls -d "$H"/.Trash/personal-brain-brain-* > /dev/null 2>&1; }
kept() { [ -d "$H/.local/share/brain/.git" ] && [ ! -e "$H/.Trash" ]; }

new_home clean
echo regenerated > "$H/.local/share/brain/Index.md"
mkdir "$H/.local/share/brain/.obsidian" && echo '{}' > "$H/.local/share/brain/.obsidian/app.json"
touch "$H/.local/share/brain/.DS_Store"
remove true
moved
check "clean vault (only Index.md and .obsidian changed) moves to the Trash" 0 $?
remove true
check "second run with no vault is quiet" 0 "$(wc -c < "$T/out.txt" | tr -d ' ')"

new_home ahead
git -C "$H/.local/share/brain" commit -q --allow-empty -m local
before=$(git -C "$VAULT_REMOTE" rev-parse main)
remove true
kept
check "unpushed commit: stays" 0 $?
grep -q "1 unpushed commits, 0 stashes, 0 local files" "$T/out.txt"
check "unpushed commit: warning has counts" 0 $?
[ "$(git -C "$VAULT_REMOTE" rev-parse main)" = "$before" ]
check "unpushed commit: nothing was pushed" 0 $?

new_home branch
git -C "$H/.local/share/brain" switch -qc side && git -C "$H/.local/share/brain" commit -q --allow-empty -m side
git -C "$H/.local/share/brain" switch -q main
remove true
kept
check "commit on another local branch: stays" 0 $?

new_home stash
echo edit >> "$H/.local/share/brain/note.md" && git -C "$H/.local/share/brain" stash -q
remove true
kept && grep -q "1 stashes" "$T/out.txt"
check "stash: stays" 0 $?

n=0
for kind in untracked-name.md ignored-name.local note.md; do
  n=$((n + 1))
  new_home "file$n"
  echo private-text >> "$H/.local/share/brain/$kind"
  remove true
  kept && grep -q "1 local files" "$T/out.txt"
  check "local file ($kind): stays" 0 $?
  grep -qE "private-text|untracked-name|ignored-name" "$T/out.txt"
  check "local file ($kind): no names or contents printed" 1 $?
done

for v in false unset; do
  new_home "flag-$v"
  remove "$v"
  kept && [ ! -s "$T/out.txt" ]
  check "defaults $v: does nothing" 0 $?
done

new_home other
git -C "$H/.local/share/brain" remote set-url origin "$T/remotes/someone/else.git"
remove true
kept
check "a different remote is left alone" 0 $?

new_home alias
mv "$H/.local/share/brain" "$H/.local/share/obsidian"
git -C "$H/.local/share/obsidian" remote set-url origin git@github.com:thatguyinabeanie/obsidian-vault.git
remove true
[ ! -e "$H/.local/share/obsidian" ]
check "the obsidian folder with an SSH remote moves too" 0 $?

# --- brain-backup never touches the vault, still commits and pushes the work brain ----------------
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

# --- dependents tolerate a missing personal brain -------------------------------------------------
rm -rf "$H/.local/share/brain"
health() { env HOME="$H" WORK_ENVIRONMENT="$1" "$PY" "$SRC/dot_local/bin/executable_brain-health" "$2" 2>&1; }
health true --json > "$T/health.json"
"$PY" -m json.tool "$T/health.json" > /dev/null
check "brain-health on work: runs and prints JSON" 0 $?
grep -qE '"(name|brain)": "obsidian"|Todo.md", "not found|path not found' "$T/health.json"
check "brain-health on work: no personal brain warnings" 1 $?
health true --plain | grep -q 'no personal brain on work Macs'
check "brain-health on work: says why it skips" 0 $?
health false --plain | grep -q 'personal  path not found'
check "brain-health on home: still reports the personal brain" 0 $?
env HOME="$H" bash "$SRC/dot_local/bin/executable_self-reflect" daily > "$T/reflect.txt" 2>&1
check "self-reflect without a vault exits 0" 0 $?
grep -q "skip: no brain" "$T/reflect.txt" && [ ! -e "$H/.local/share/brain" ]
check "self-reflect does not recreate the vault" 0 $?
printf '#!/bin/sh\nfor f; do :; done\necho captured >> "$f"\n' > "$T/stubs/editor" && chmod 755 "$T/stubs/editor"
env HOME="$H" EDITOR="$T/stubs/editor" bash "$SRC/dot_local/bin/executable_note-capture" > /dev/null 2>&1
ls "$H"/work-brain/00-inbox/*.md > /dev/null 2>&1 && [ ! -e "$H/.local/share/brain" ]
check "note-capture writes to the work brain, not the vault" 0 $?

echo "passed $pass, failed $fail"
[ "$fail" -eq 0 ]

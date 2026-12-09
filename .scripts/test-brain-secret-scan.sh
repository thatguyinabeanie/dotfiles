#!/usr/bin/env bash
# shellcheck disable=SC2319  # "check <name> 0 $?" after a [ test ] is the point: $? is that test
# Test suite for dot_local/bin/executable_brain-secret-scan and the brain hook installer
# (.chezmoiscripts/run_after_947-install-brain-gate-hook.sh). Runbook: brain runbooks/Secret Scanning.md.
# Run: bash .scripts/test-brain-secret-scan.sh. It touches only a temp directory it creates with mktemp (scratch
# repos and a bare remote), never a real brain. Fake secrets are built at runtime, so no secret-shaped
# literal sits in this file for the repo's own gitleaks scan to flag.
set -u
SRC="$HOME/.local/share/chezmoi"
T="$(mktemp -d)"
rm -rf "$T"
mkdir -p "$T/bin" "$T/state"
cp "$SRC/dot_local/bin/executable_brain-gate" "$T/bin/brain-gate"
cp "$SRC/dot_local/bin/executable_brain-secret-scan" "$T/bin/brain-secret-scan"
chmod 755 "$T/bin/"*
ln -s "$SRC/dot_local/lib" "$T/lib"

export BRAIN_GATE_BIN="$T/bin/brain-gate"
export BRAIN_SECRET_SCAN_BIN="$T/bin/brain-secret-scan"
export BRAIN_SECRET_SCAN_CONFIG="$SRC/dot_config/gitleaks/brain.toml"
export BRAIN_SECRET_SCAN_IGNORE="$T/none.gitleaksignore"
export BRAIN_SECRET_SCAN_STATE="$T/state"
export BRAIN_SECRET_SCAN_NOTIFY=off
export BRAINS_CONF="$T/none.conf"
export PYTHONDONTWRITEBYTECODE=1 # brain-gate imports from the chezmoi source; keep __pycache__ out of it
G=(git -c commit.gpgsign=false -c user.name=t -c user.email=t@example.invalid)

r() { LC_ALL=C tr -dc "$1" < /dev/urandom | head -c "$2"; }
fake() { printf 'gh%s_%s' p "$(r 'A-Za-z0-9' 36)"; } # a GitHub PAT shape

pass=0 fail=0
check() { # check <name> <expected rc> <actual rc>
  if [ "$2" = "$3" ]; then echo "PASS $1 (rc=$3)"; pass=$((pass + 1)); else echo "FAIL $1 (want $2, got $3)"; fail=$((fail + 1)); fi
}
nz() { [ "$1" -ne 0 ] && echo 1 || echo 0; }

git init -q --bare "$T/remote.git"
"${G[@]}" init -q -b main "$T/brain"
cd "$T/brain" || exit 2
git remote add origin "$T/remote.git"

# --- installer: fresh install, idempotent rerun, refuses a foreign hook, upgrades a v1 hook --------------
out=$(BRAIN_GATE_DIR="$T/brain" bash "$SRC/.chezmoiscripts/run_after_947-install-brain-gate-hook.sh" 2>&1)
printf '%s\n' "$out" | while IFS= read -r l; do echo "  installer: $l"; done
[ -x .git/hooks/pre-commit ] && [ -x .git/hooks/pre-push ]; check "installer writes both hooks" 0 $?
out=$(BRAIN_GATE_DIR="$T/brain" bash "$SRC/.chezmoiscripts/run_after_947-install-brain-gate-hook.sh" 2>&1)
echo "$out" | grep -c "already up to date" | grep -qx 2; check "installer rerun is a no-op" 0 $?

"${G[@]}" init -q -b main "$T/foreign"
printf '#!/bin/sh\necho mine\n' > "$T/foreign/.git/hooks/pre-push"
BRAIN_GATE_DIR="$T/foreign" bash "$SRC/.chezmoiscripts/run_after_947-install-brain-gate-hook.sh" > /dev/null 2>&1
grep -q "echo mine" "$T/foreign/.git/hooks/pre-push"; check "installer leaves a foreign pre-push alone" 0 $?
printf '#!/bin/sh\n# brain-gate-hook v1 (managed by chezmoi: x)\nexit 0\n' > "$T/foreign/.git/hooks/pre-commit"
BRAIN_GATE_DIR="$T/foreign" bash "$SRC/.chezmoiscripts/run_after_947-install-brain-gate-hook.sh" > /dev/null 2>&1
grep -q "brain-gate-hook v3" "$T/foreign/.git/hooks/pre-commit"; check "installer upgrades its own v1 pre-commit" 0 $?

# --- work-Mac read-only guard ---------------------------------------------------------------------------
# Both hooks read /usr/bin/defaults by absolute path (no env override to bypass it), so each case rewrites
# that path in a copy of the installed hooks to a fake that answers "true" (work) or "false" (home).
cp .git/hooks/pre-push "$T/pre-push.real"
cp .git/hooks/pre-commit "$T/pre-commit.real"
for v in true false; do printf '#!/bin/sh\necho %s\n' "$v" > "$T/defaults-$v"; chmod 755 "$T/defaults-$v"; done
use_defaults() {
  sed "s#/usr/bin/defaults#$T/defaults-$1#" "$T/pre-push.real" > .git/hooks/pre-push
  sed "s#/usr/bin/defaults#$T/defaults-$1#" "$T/pre-commit.real" > .git/hooks/pre-commit
}
"${G[@]}" init -q --bare "$T/guard.git"
use_defaults true
"${G[@]}" commit -q --allow-empty -m guard > "$T/guard-commit.out" 2>&1; check "guard: work Mac commit is refused" 1 "$(nz $?)"
grep -q "Work Macs treat the personal brain as read-only" "$T/guard-commit.out"; check "guard: commit refusal says why" 0 $?
"${G[@]}" commit -q --allow-empty --no-verify -m guard
"${G[@]}" push -q "$T/guard.git" main > "$T/guard.out" 2>&1; check "guard: work Mac push is refused" 1 "$(nz $?)"
grep -q "Work Macs treat the personal brain as read-only" "$T/guard.out"; check "guard: push refusal says why" 0 $?
[ -z "$(git ls-remote "$T/guard.git")" ]; check "guard: nothing reached the remote" 0 $?
use_defaults false
"${G[@]}" push -q "$T/guard.git" main > /dev/null 2>&1; check "guard: home Mac push is allowed" 0 $?
cp "$T/pre-push.real" .git/hooks/pre-push
cp "$T/pre-commit.real" .git/hooks/pre-commit
git reset -q --soft HEAD~1 2> /dev/null || git update-ref -d HEAD
printf '#!/bin/sh\n# brain-secret-scan-hook v1 (managed by chezmoi: x)\nexit 0\n' > "$T/foreign/.git/hooks/pre-push"
BRAIN_GATE_DIR="$T/foreign" bash "$SRC/.chezmoiscripts/run_after_947-install-brain-gate-hook.sh" > /dev/null 2>&1
grep -q "brain-secret-scan-hook v3" "$T/foreign/.git/hooks/pre-push"; check "installer upgrades its own v1 pre-push" 0 $?

# --- pre-commit ---------------------------------------------------------------------------------------
echo "a clean note" > clean.md
git add clean.md
"${G[@]}" commit -qm "clean" > /dev/null 2>&1; check "pre-commit: clean commit passes" 0 $?
"${G[@]}" push -q origin main > /dev/null 2>&1; check "pre-push: clean first push passes (new branch)" 0 $?

echo "token $(fake)" > leak.md
git add leak.md
"${G[@]}" commit -qm "leak" > "$T/pc.out" 2>&1; check "pre-commit: staged fake secret blocks" 1 "$(nz $?)"
grep -q "github-pat in leak.md:1" "$T/pc.out"; check "pre-commit: message names rule and file" 0 $?
git reset -q leak.md && rm leak.md

# --- pre-push -----------------------------------------------------------------------------------------
echo "token $(fake)" > leak2.md
git add leak2.md
"${G[@]}" commit -q --no-verify -m "leak via no-verify" > /dev/null 2>&1; check "setup: --no-verify commit lands" 0 $?
"${G[@]}" push -q origin main > "$T/pp.out" 2>&1; check "pre-push: pushed fake secret blocks" 1 "$(nz $?)"
grep -q "github-pat in leak2.md:1 (commit" "$T/pp.out"; check "pre-push: message names rule, file, commit" 0 $?
"${G[@]}" push -q origin main:other > /dev/null 2>&1; check "pre-push: new remote branch with the leak blocks" 1 "$(nz $?)"
git reset -q --hard HEAD~1
echo "more clean" >> clean.md && git add clean.md && "${G[@]}" commit -qm "clean 2" > /dev/null 2>&1
"${G[@]}" push -q origin main > /dev/null 2>&1; check "pre-push: clean incremental push passes" 0 $?
"${G[@]}" push -q origin main > /dev/null 2>&1; check "pre-push: up-to-date push passes" 0 $?
"${G[@]}" push -q origin main:feature > /dev/null 2>&1; check "pre-push: clean new branch passes" 0 $?
"${G[@]}" push -q origin :feature > /dev/null 2>&1; check "pre-push: branch delete passes" 0 $?

# stdin edge cases straight into the hook
Z=0000000000000000000000000000000000000000
H=$(git rev-parse HEAD)
printf 'refs/heads/main %s refs/heads/main %s\n' "$H" "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef" | "$BRAIN_SECRET_SCAN_BIN" hook pre-push origin x > /dev/null 2>&1
check "pre-push: unknown remote sha falls back and passes clean" 0 $?
printf 'refs/heads/main %s refs/heads/main %s\n' "1111111111111111111111111111111111111111" "$Z" | "$BRAIN_SECRET_SCAN_BIN" hook pre-push origin x > /dev/null 2>&1
check "pre-push: unresolvable local sha fails closed" 2 $?
"$BRAIN_SECRET_SCAN_BIN" hook pre-push origin x < /dev/null > /dev/null 2>&1; check "pre-push: empty stdin passes" 0 $?

# gitleaks:allow inline must not bypass
echo "token $(fake) # gitleaks:allow" > allow.md
git add allow.md
"${G[@]}" commit -qm "allow" > /dev/null 2>&1; check "pre-commit: inline gitleaks:allow does not bypass" 1 "$(nz $?)"
git reset -q allow.md && rm allow.md

# gitleaks broken -> fail closed
echo "fine" > f.md && git add f.md
BRAIN_SECRET_SCAN_GITLEAKS="gitleaks@0.0.0-nope" "${G[@]}" commit -qm "broken scanner" > /dev/null 2>&1
check "pre-commit: broken gitleaks fails closed" 1 "$(nz $?)"
git reset -q f.md && rm f.md

# --- bare GUI PATH (Obsidian Git runs hooks with /usr/bin:/bin:/usr/sbin:/sbin) ---------------------------
E=(env -i HOME="$HOME" PATH=/usr/bin:/bin:/usr/sbin:/sbin BRAIN_GATE_BIN="$BRAIN_GATE_BIN"
  BRAIN_SECRET_SCAN_BIN="$BRAIN_SECRET_SCAN_BIN" BRAIN_SECRET_SCAN_CONFIG="$BRAIN_SECRET_SCAN_CONFIG"
  BRAIN_SECRET_SCAN_IGNORE="$BRAIN_SECRET_SCAN_IGNORE" BRAINS_CONF="$BRAINS_CONF" PYTHONDONTWRITEBYTECODE=1)
echo "bare path note" > bp.md && git add bp.md
"${E[@]}" "${G[@]}" commit -qm "bare PATH" > /dev/null 2>&1; check "bare PATH: clean commit passes" 0 $?
"${E[@]}" "${G[@]}" push -q origin main > /dev/null 2>&1; check "bare PATH: clean push passes" 0 $?
echo "token $(fake)" > bp2.md && git add bp2.md
"${E[@]}" "${G[@]}" commit -qm "bare PATH leak" > /dev/null 2>&1; check "bare PATH: staged fake secret blocks" 1 "$(nz $?)"
git reset -q bp2.md && rm bp2.md

# --- weekly scan --------------------------------------------------------------------------------------
BRAIN_SECRET_SCAN_DIRS="$T/brain" "$BRAIN_SECRET_SCAN_BIN" scan > /dev/null 2>&1; check "scan: clean repo exits 0" 0 $?
[ ! -e "$T/state/alert" ]; check "scan: clean run leaves no alert" 0 $?
F=$(fake)
echo "old token $F" > planted.md && git add planted.md && "${G[@]}" commit -q --no-verify -m planted > /dev/null 2>&1
git rm -q planted.md && "${G[@]}" commit -qm "remove planted" > /dev/null 2>&1 # only in history now
BRAIN_SECRET_SCAN_DIRS="$T/brain" "$BRAIN_SECRET_SCAN_BIN" scan > /dev/null 2>&1; check "scan: planted secret in history exits 1" 1 $?
grep -q "github-pat in planted.md:1 (commit" "$T/state/report.md"; check "scan: report names rule, file, commit" 0 $?
grep -qF "$F" "$T/state/report.md"; check "scan: report does not contain the value" 1 $?
grep -rqF "$F" "$T/state"; check "scan: no state file contains the value" 1 $?
[ -s "$T/state/alert" ] && [ -s "$T/state/notified" ]; check "scan: alert and banner stamp written" 0 $?
[ "$(stat -f %Lp "$T/state/report.md")" = 600 ]; check "scan: report is 0600" 0 $?
echo "untracked $(fake)" > untracked.md
BRAIN_SECRET_SCAN_DIRS="$T/brain" "$BRAIN_SECRET_SCAN_BIN" scan > /dev/null 2>&1
grep -q "untracked.md:1" "$T/state/report.md"; check "scan: finds an untracked note in the working tree" 0 $?
rm untracked.md
BRAIN_SECRET_SCAN_DIRS="$T/brain" BRAIN_SECRET_SCAN_GITLEAKS="gitleaks@0.0.0-nope" "$BRAIN_SECRET_SCAN_BIN" scan > /dev/null 2>&1
check "scan: broken gitleaks exits 2" 2 $?
# home machine picks only the vault; a work machine with no WORK_BRAIN_DIR scans nothing
WORK_ENVIRONMENT=true BRAINS_CONF="$T/none.conf" BRAIN_SECRET_SCAN_STATE="$T/state2" "$BRAIN_SECRET_SCAN_BIN" scan > /dev/null 2>&1
check "scan: work machine without WORK_BRAIN_DIR scans nothing, exits 0" 0 $?
grep -q "local/share/brain" "$T/state2/report.md"; check "scan: work machine never lists the vault" 1 $?
printf 'WORK_BRAIN_DIR=%s\n' "$T/brain" > "$T/work.conf"
WORK_ENVIRONMENT=true BRAINS_CONF="$T/work.conf" BRAIN_SECRET_SCAN_STATE="$T/state3" "$BRAIN_SECRET_SCAN_BIN" scan > /dev/null 2>&1
check "scan: work machine scans WORK_BRAIN_DIR (planted -> 1)" 1 $?
WORK_ENVIRONMENT=false HOME="$T/fakehome" BRAIN_SECRET_SCAN_STATE="$T/state4" "$BRAIN_SECRET_SCAN_BIN" scan > /dev/null 2>&1
grep -q "/.local/share/brain: skipped" "$T/state4/report.md"
check "scan: home machine targets the vault path" 0 $?

# --- files inside the brain must not exempt findings -----------------------------------------------------
echo "token $(fake)" > sup.md && git add sup.md
fp=$("$BRAIN_SECRET_SCAN_BIN" hook pre-commit 2>&1 | sed -n 's/.* fingerprint //p' | head -1)
printf '%s\n' "$fp" > .gitleaksignore
printf '[extend]\nuseDefault = true\n[[allowlists]]\npaths = [".*"]\n' > .gitleaks.toml
"$BRAIN_SECRET_SCAN_BIN" hook pre-commit > /dev/null 2>&1; check "repo-root .gitleaksignore and .gitleaks.toml do not suppress (staged)" 1 "$(nz $?)"
(cd / && BRAIN_SECRET_SCAN_DIRS="$T/brain" BRAIN_SECRET_SCAN_STATE="$T/state5" "$BRAIN_SECRET_SCAN_BIN" scan > /dev/null 2>&1)
check "repo-root .gitleaksignore and .gitleaks.toml do not suppress (weekly)" 1 $?
BRAIN_SECRET_SCAN_CONFIG="$T/missing.toml" "$BRAIN_SECRET_SCAN_BIN" hook pre-commit > /dev/null 2>&1
check "missing brain.toml falls back to defaults, not the repo's .gitleaks.toml" 1 "$(nz $?)"
git reset -q sup.md && rm -f sup.md .gitleaksignore .gitleaks.toml

echo "TOTAL pass=$pass fail=$fail"
[ "$fail" -eq 0 ]

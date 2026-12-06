#!/bin/bash
# check-environments: render the repo as a work machine and as a home machine, then check both.
#
# Why: this repo is public and serves two machines. A work-only change that is not gated leaks to the
# home machine (and to the public). This script catches that before a push:
#   1. Target diff (warn only): each render's target list is compared with the committed expected
#      lists in .scripts/expected-targets/. A difference prints a warning, it does not fail.
#   2. Leak scan (fails closed): the HOME render, the resolved sources of its symlinks and its target
#      paths are grepped for the patterns in the private denylist. Any hit exits 1.
#      Symlinks matter: `chezmoi dump` of a symlink holds only the link path, so a plain grep of the
#      render would miss a file such as GLOBAL_AGENT_CONTEXT.md. Each symlink that points into this
#      repo is therefore resolved and its source file is scanned too.
#      The work render is NOT scanned: it legitimately contains work references.
#
# Safety: read-only on the real machine. Temp configs, a temp destination and a temp persistent state
# are used, so the real chezmoi config and state are never touched. Never run `chezmoi apply` or
# `chezmoi init` here. Rendered content is never printed: only paths, counts and pattern numbers.
#
# The denylist is local only (one extended regex per line, # comments allowed):
#   ${PUSH_DENYLIST:-$HOME/.config/assistant/push-denylist.txt}
# If it is missing the leak scan warns and passes (same as pre-push-denylist.sh). A broken pattern
# fails closed.
#
# Usage:
#   check-environments.sh                    run both checks
#   check-environments.sh --update-expected  rewrite the expected target lists from the current render
#
# Environment:
#   PUSH_DENYLIST          path of the denylist file
#   CHEZMOI_REAL_CONFIG    chezmoi config to copy (default: ~/.config/chezmoi/chezmoi.toml)
#
# Exit: 0 pass, 1 leak found, 2 the check itself could not run (also fails the push).
set -Eeuo pipefail

REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
EXPECTED_DIR="$REPO/.scripts/expected-targets"
DENYLIST="${PUSH_DENYLIST:-$HOME/.config/assistant/push-denylist.txt}"
REAL_CONFIG="${CHEZMOI_REAL_CONFIG:-$HOME/.config/chezmoi/chezmoi.toml}"
INCLUDE=files,symlinks,scripts,externals

die() {
  echo "check-environments: ERROR: $*" >&2
  exit 2
}

UPDATE=0
case "${1:-}" in
  '') ;;
  --update-expected) UPDATE=1 ;;
  *) die "unknown argument: $1" ;;
esac

for tool in chezmoi jq git tar; do
  command -v "$tool" >/dev/null 2>&1 || die "$tool is not installed"
done
[ -f "$REAL_CONFIG" ] || die "chezmoi config not found at $REAL_CONFIG (cannot render)"

umask 077
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
export LC_ALL=C

# Render from a snapshot of the working tree: tracked files plus untracked files that are not
# ignored, with their current contents. Files git ignores (a local-only note that chezmoi still
# manages on this machine, for example) never ship, so they must not take part in the check. This
# also keeps the result the same on every machine and in CI. Edits not yet committed are included,
# so the check can run before a commit.
SRC="$TMP/src"
mkdir -p "$SRC"
(
  cd "$REPO"
  git -c core.quotepath=false ls-files --deleted >"$TMP/deleted.txt"
  git -c core.quotepath=false ls-files --cached --others --exclude-standard \
    | grep -vxFf "$TMP/deleted.txt" >"$TMP/snapshot-files.txt" || true
  tar -cf - -T "$TMP/snapshot-files.txt" | tar -xf - -C "$SRC"
) || die "could not snapshot the working tree of $REPO"

# make_config <true|false>: copy the real config with the work/home switch forced.
# Both keys must exist in the copy, otherwise the render would not be what we think it is.
make_config() {
  local work=$1 personal=true
  [ "$work" = true ] && personal=false
  sed -E \
    -e "s/^([[:space:]]*WORK_ENVIRONMENT[[:space:]]*=).*/\1 $work/" \
    -e "s/^([[:space:]]*PERSONAL_ENVIRONMENT[[:space:]]*=).*/\1 $personal/" \
    "$REAL_CONFIG" >"$TMP/$work.toml"
  grep -qE "^[[:space:]]*WORK_ENVIRONMENT[[:space:]]*= $work\$" "$TMP/$work.toml" \
    || die "WORK_ENVIRONMENT not found in $REAL_CONFIG; cannot force the $work render"
  grep -qE "^[[:space:]]*PERSONAL_ENVIRONMENT[[:space:]]*= $personal\$" "$TMP/$work.toml" \
    || die "PERSONAL_ENVIRONMENT not found in $REAL_CONFIG; cannot force the $work render"
  mkdir -p "$TMP/dest-$work" "$TMP/state-$work"
}

# cz <true|false> <chezmoi args...>: run chezmoi against one of the temp environments.
cz() {
  local work=$1
  shift
  chezmoi --config "$TMP/$work.toml" --persistent-state "$TMP/state-$work/state.boltdb" \
    --destination "$TMP/dest-$work" --source "$SRC" "$@"
}

# cz_run <true|false> <outfile> <chezmoi args...>: like cz, but stdout goes to a file and a failure
# prints only the exit code and the first stderr line (never rendered content).
cz_run() {
  local work=$1 out=$2 rc=0
  shift 2
  cz "$work" "$@" >"$out" 2>"$TMP/err-$work" || rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "check-environments: chezmoi $1 failed for WORK_ENVIRONMENT=$work (exit $rc): $(head -n 1 "$TMP/err-$work" | cut -c1-200)" >&2
    exit 2
  fi
}

for env in true false; do
  make_config "$env"
  cz_run "$env" "$TMP/$env.raw" managed --include="$INCLUDE"
  sort -u "$TMP/$env.raw" >"$TMP/targets-$env.txt"
done
work_n=$(wc -l <"$TMP/targets-true.txt" | tr -d ' ')
home_n=$(wc -l <"$TMP/targets-false.txt" | tr -d ' ')
[ "$home_n" -gt 0 ] && [ "$work_n" -gt 0 ] || die "a render produced no targets (home $home_n, work $work_n)"

comm -13 "$TMP/targets-false.txt" "$TMP/targets-true.txt" >"$TMP/work-only.txt"
comm -23 "$TMP/targets-false.txt" "$TMP/targets-true.txt" >"$TMP/home-only.txt"
echo "check-environments: home render $home_n targets, work render $work_n targets, $(wc -l <"$TMP/work-only.txt" | tr -d ' ') work-only"

if [ "$UPDATE" -eq 1 ]; then
  [ ! -s "$TMP/home-only.txt" ] || echo "check-environments: WARNING: $(wc -l <"$TMP/home-only.txt" | tr -d ' ') target(s) exist only in the home render (expected: none)" >&2
  mkdir -p "$EXPECTED_DIR"
  cp "$TMP/targets-false.txt" "$EXPECTED_DIR/home.txt"
  cp "$TMP/work-only.txt" "$EXPECTED_DIR/work-only.txt"
  echo "check-environments: wrote $EXPECTED_DIR/home.txt and work-only.txt"
  exit 0
fi

# --- 1. Target diff (warn only) -------------------------------------------------------------------
# diff_targets <label> <expected-file> <actual-file>: print +path (unexpected) and -path (missing).
warned=0
diff_targets() {
  local label=$1 expected=$2 actual=$3 extra missing
  extra=$(comm -13 "$expected" "$actual")
  missing=$(comm -23 "$expected" "$actual")
  [ -z "$extra$missing" ] && return 0
  warned=1
  echo "check-environments: WARNING: $label render differs from the expected target list:" >&2
  local path
  if [ -n "$extra" ]; then
    while IFS= read -r path; do echo "  + $path" >&2; done <<<"$extra"
  fi
  if [ -n "$missing" ]; then
    while IFS= read -r path; do echo "  - $path" >&2; done <<<"$missing"
  fi
  echo "  (+ new target, - missing target. If intended, run .scripts/check-environments.sh --update-expected)" >&2
}

if [ -f "$EXPECTED_DIR/home.txt" ] && [ -f "$EXPECTED_DIR/work-only.txt" ]; then
  sort -u "$EXPECTED_DIR/home.txt" >"$TMP/exp-home.txt"
  sort -u "$EXPECTED_DIR/home.txt" "$EXPECTED_DIR/work-only.txt" >"$TMP/exp-work.txt"
  diff_targets home "$TMP/exp-home.txt" "$TMP/targets-false.txt"
  diff_targets work "$TMP/exp-work.txt" "$TMP/targets-true.txt"
else
  warned=1
  echo "check-environments: WARNING: $EXPECTED_DIR has no expected lists, skipping the target diff (create them with --update-expected)" >&2
fi
if [ -s "$TMP/home-only.txt" ]; then
  warned=1
  echo "check-environments: WARNING: targets that exist only in the home render:" >&2
  sed 's/^/  + /' "$TMP/home-only.txt" >&2
fi

# --- 1b. Skill consistency (fails) -----------------------------------------------------------------
# Every skill needs three things: a data entry (.chezmoidata/skills/<group>/<name>.yaml), a body
# folder (dot_config/assistant/skills/<name>/) and a Claude link (dot_claude/skills/symlink_<name>.tmpl).
# The data names come from chezmoi's own merged data (the same render both machines use).
cz_run true "$TMP/data.json" data --format=json
jq -r '.skills // {} | keys[]' "$TMP/data.json" | sort -u >"$TMP/skills-data.txt"
(cd "$SRC/dot_config/assistant/skills" && find . -mindepth 1 -maxdepth 1 -type d | sed 's|^\./||' | sort -u) >"$TMP/skills-dirs.txt"
(cd "$SRC/dot_claude/skills" && find . -mindepth 1 -maxdepth 1 -name 'symlink_*.tmpl' | sed -e 's|^\./symlink_||' -e 's|\.tmpl$||' | sort -u) >"$TMP/skills-links.txt"
skill_errors=0
skill_report() {
  local msg=$1 names=$2 name
  [ -z "$names" ] && return 0
  skill_errors=1
  while IFS= read -r name; do echo "check-environments: SKILL $msg: $name" >&2; done <<<"$names"
}
skill_report "has data but no folder in dot_config/assistant/skills" "$(comm -23 "$TMP/skills-data.txt" "$TMP/skills-dirs.txt")"
skill_report "has a folder but no data in .chezmoidata/skills" "$(comm -13 "$TMP/skills-data.txt" "$TMP/skills-dirs.txt")"
skill_report "has data but no dot_claude/skills/symlink_<name>.tmpl" "$(comm -23 "$TMP/skills-data.txt" "$TMP/skills-links.txt")"
if [ "$skill_errors" -ne 0 ]; then
  echo "check-environments: skill data, folders and Claude links are out of step (see the SKILL lines above)." >&2
  exit 1
fi

# --- 2. Leak scan (fails closed) -------------------------------------------------------------------
if [ ! -f "$DENYLIST" ]; then
  echo "check-environments: WARNING: $DENYLIST not found, skipping the leak scan" >&2
  exit 0
fi

cz_run false "$TMP/home.dump" dump --format=json --include=files,symlinks,scripts

# content.txt and where.txt are line-aligned: line N of where.txt says where line N of content.txt
# came from. File contents and symlink sources are decoded by jq, so patterns see real text.
: >"$TMP/content.txt"
: >"$TMP/where.txt"

# Rendered files and scripts. @@FILE lines mark where each target starts. Entries with a NUL byte
# are binary assets (fonts, images): text cannot hold a NUL, so they are skipped for speed. Their
# target paths are still scanned below.
jq -r 'to_entries[] | select(.value.type != "symlink") | select((.value.contents // "") | contains("\u0000") | not) | "@@FILE " + .key, (.value.contents // "")' "$TMP/home.dump" >"$TMP/files.stream"
files_n=$(grep -ac '^@@FILE ' "$TMP/files.stream" || true)
binary_n=$(jq -r '[to_entries[] | select(.value.type != "symlink") | select((.value.contents // "") | contains("\u0000"))] | length' "$TMP/home.dump")

# Symlinks: resolve each link into this repo and append the source file under the link's target name.
links_n=0 outside_n=0 missing_n=0
while IFS=$'\t' read -r target linkname; do
  case "$linkname" in
    "$SRC"/*)
      if [ -f "$linkname" ]; then
        {
          printf '@@FILE %s (symlink source %s)\n' "$target" "${linkname#"$SRC"/}"
          cat "$linkname"
          # Make sure the next marker starts on its own line.
          printf '\n'
        } >>"$TMP/files.stream"
        links_n=$((links_n + 1))
      else
        missing_n=$((missing_n + 1))
        echo "check-environments: WARNING: symlink $target points into the repo at a missing file: ${linkname#"$SRC"/}" >&2
      fi
      ;;
    *) outside_n=$((outside_n + 1)) ;; # points outside the repo snapshot, so it does not ship
  esac
done < <(jq -r 'to_entries[] | select(.value.type == "symlink") | [.key, .value.linkname] | @tsv' "$TMP/home.dump")

awk -v content="$TMP/content.txt" -v where="$TMP/where.txt" '
  /^@@FILE / { file = substr($0, 8); n = 0; next }
  { n++; print file ":" n > where; print $0 > content }
' "$TMP/files.stream"

# Target paths themselves (file names can leak too).
while IFS= read -r path; do
  printf '%s\n' "$path" >>"$TMP/content.txt"
  printf '%s:(target path)\n' "$path" >>"$TMP/where.txt"
done <"$TMP/targets-false.txt"

hits=0 patterns_n=0 pnum=0
while IFS= read -r pattern || [ -n "$pattern" ]; do
  pnum=$((pnum + 1))
  case "$pattern" in '' | '#'*) continue ;; esac
  patterns_n=$((patterns_n + 1))
  rc=0
  # grep's own stderr is dropped: a regex error message can quote the pattern.
  matches=$(grep -naE -e "$pattern" "$TMP/content.txt" 2>/dev/null | cut -d: -f1) || rc=$?
  if [ "$rc" -gt 1 ]; then
    # Fail closed: a broken pattern must not silently disable the check.
    die "invalid pattern (denylist line $pnum, grep exit $rc)"
  fi
  for n in $matches; do
    # Pattern number, never the pattern or the matched text: this output may end up in logs.
    echo "check-environments: LEAK $(sed -n "${n}p" "$TMP/where.txt")  matches the denylist pattern on line $pnum of the denylist file" >&2
    hits=$((hits + 1))
  done
done <"$DENYLIST"

echo "check-environments: leak scan covered $files_n rendered text files ($binary_n binary skipped), $links_n symlink sources, $home_n target paths with $patterns_n patterns ($outside_n symlinks point outside the repo, $missing_n missing sources)"
if [ "$hits" -gt 0 ]; then
  echo "check-environments: $hits leak hit(s) in the home render. Gate the work-specific text behind WORK_ENVIRONMENT or remove it, then push again." >&2
  exit 1
fi
[ "$warned" -eq 0 ] && echo "check-environments: OK"
exit 0

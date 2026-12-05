#!/bin/bash
# pre-push-denylist: block a push whose new commits add text matching a private denylist.
#
# This repo is public, so work-specific names must never reach origin. The patterns live OUTSIDE
# the repo, in a local file (one extended regex per line; blank lines and # comments are ignored):
#   ${PUSH_DENYLIST:-$HOME/.config/assistant/push-denylist.txt}
# This script holds no names itself. If the file is missing it warns and lets the push through.
#
# It scans, for the commits being pushed: added lines, new file paths, and commit messages.
# On a hit it prints the location and the PATTERN (never the matched text) and exits 1.
#
# Usage (lefthook runs it with use_stdin: true, git feeds it the refs being pushed):
#   pre-push-denylist.sh <remote> <url>        # refs on stdin, as git pre-push hooks receive them
#   pre-push-denylist.sh --range <rev-range>   # manual check, e.g. origin/main..HEAD or --all
set -Eeuo pipefail

DENYLIST="${PUSH_DENYLIST:-$HOME/.config/assistant/push-denylist.txt}"
ZERO=0000000000000000000000000000000000000000

if [ ! -f "$DENYLIST" ]; then
  echo "pre-push-denylist: WARNING: $DENYLIST not found, skipping the work-name check" >&2
  exit 0
fi

# Collect the rev-list arguments to scan, one per line: either a range or "<oid> --not <exclusions>".
RANGES=()
if [ "${1:-}" = "--range" ]; then
  RANGES+=("${2:?usage: pre-push-denylist.sh --range <rev-range>}")
else
  remote="${1:-origin}"
  while read -r _ local_oid _ remote_oid; do
    [ -z "${local_oid:-}" ] && continue
    # Deleting a remote branch pushes no commits.
    [ "$local_oid" = "$ZERO" ] && continue
    if [ "$remote_oid" = "$ZERO" ]; then
      # New branch: scan only commits no remote-tracking branch already has.
      RANGES+=("$local_oid --not --remotes=$remote")
    else
      RANGES+=("$remote_oid..$local_oid")
    fi
  done
fi
[ ${#RANGES[@]} -eq 0 ] && exit 0

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
# content.txt and where.txt are line-aligned: line N of where.txt says where line N of content.txt came from.
: > "$TMP/content.txt"
: > "$TMP/where.txt"

for range in "${RANGES[@]}"; do
  # shellcheck disable=SC2086  # the range string is intentionally split into rev-list arguments
  git log -p -U0 --no-color --no-ext-diff --format='@@COMMIT %h%n%B@@END' $range \
    | awk -v content="$TMP/content.txt" -v where="$TMP/where.txt" '
      /^@@COMMIT / { commit = $2; mode = "msg"; next }
      /^@@END$/    { mode = "diff"; next }
      mode == "msg" { print "commit " commit " message" > where; print $0 > content; next }
      /^\+\+\+ b\// { file = substr($0, 7); print file ":(new path)" > where; print file > content; next }
      /^\+\+\+ /   { next }
      /^@@ /       { split($3, h, ","); lineno = substr(h[1], 2) + 0; next }
      /^\+/        { print file ":" lineno > where; print substr($0, 2) > content; lineno++ }
    '
done

hits=0
while IFS= read -r pattern || [ -n "$pattern" ]; do
  case "$pattern" in ''|'#'*) continue ;; esac
  rc=0
  matches=$(grep -nE -e "$pattern" "$TMP/content.txt" | cut -d: -f1) || rc=$?
  if [ "$rc" -gt 1 ]; then
    # Fail closed: a broken pattern must not silently disable the check.
    echo "pre-push-denylist: invalid pattern in $DENYLIST (grep exit $rc): $pattern" >&2
    exit 2
  fi
  for n in $matches; do
    echo "pre-push-denylist: BLOCKED $(sed -n "${n}p" "$TMP/where.txt")  matches denylist pattern: $pattern" >&2
    hits=$((hits + 1))
  done
done < "$DENYLIST"

if [ "$hits" -gt 0 ]; then
  echo "pre-push-denylist: $hits hit(s). Remove the work-specific text (rewrite the commits), then push again." >&2
  exit 1
fi

#!/usr/bin/env bash
# claude-digest.sh: source it, do not run it (macOS only: BSD date and touch flags).
# Builds a redacted digest of the user's Claude Code messages. The logic is the same as
# build_digest in ~/.local/bin/self-reflect (as of 12/05/2026), parametrized so both jobs can
# share it. self-reflect still carries its own copy; moving it onto this file is a follow-up.
#
# Caller defines before calling build_digest:
#   JQ (jq or jaq), TMP (scratch dir), LAST_RUN (UTC ISO start of the window), DIGEST (output file),
#   MAX_CHARS (per-message cap), PROJECTS_DIR (~/.claude/projects), and a log() function.
# Optional: DIGEST_MARGIN, a BSD "date -v" adjustment for the file-mtime prefilter
#   (default -1d; message timestamps are still compared exactly).
# Sets N_MSGS, N_PROJECTS, N_REDACTED.

build_digest() {
  # Timestamps in transcripts are UTC ISO strings, so string comparison is correct.
  # Transcripts are modified only after their last message, so the mtime filter
  # (with a margin for clock/rounding) never hides a newer message.
  local MTIME_REF="$TMP/mtime-ref" FILES="$TMP/files.txt" RAW="$TMP/digest-raw.txt" f proj ref_epoch
  # touch -t reads its stamp as LOCAL time, so render the reference epoch in local time. Rendering it
  # with date -u here shifted the cutoff by the UTC offset (6 hours in CST) and hid every transcript
  # written inside that gap (found 12/05/2026: brain-backup logged "no new messages" all day).
  ref_epoch=$(date -j -u -v"${DIGEST_MARGIN:--1d}" -f %Y-%m-%dT%H:%M:%SZ "$LAST_RUN" +%s)
  touch -t "$(date -j -r "$ref_epoch" +%Y%m%d%H%M.%S)" "$MTIME_REF"
  find "$PROJECTS_DIR" -mindepth 2 -maxdepth 2 -name '*.jsonl' -type f -newer "$MTIME_REF" > "$FILES"

  : > "$RAW"
  while IFS= read -r f; do
    proj=$(basename "$(dirname "$f")")
    # Human text only: string content, or text blocks. Tool results, sidechains,
    # meta entries, and harness-injected tags (<system-reminder>, <command-...>, hook output) are dropped.
    # shellcheck disable=SC2016  # jq program, not shell
    "$JQ" -r --arg proj "$proj" --arg last "$LAST_RUN" --argjson max "$MAX_CHARS" '
      select(.type == "user" and (.isSidechain | not) and (.isMeta | not) and (.timestamp > $last))
      | (.message.content
          | if type == "string" then .
            elif type == "array" then [.[] | select(.type == "text") | .text] | join("\n")
            else "" end) as $raw
      | ($raw
          | gsub("(?s)<system-reminder>.*?</system-reminder>"; "")
          | gsub("(?s)<[a-z-]+-hook>.*?</[a-z-]+-hook>"; "")
          | gsub("\\s+"; " ")
          | sub("^ "; "") | sub(" $"; "")) as $t
      | select(($t | length) > 0)
      | select($t | test("^<(command-|local-command|task-notification|bash-|user-prompt-submit)") | not)
      | select($t | test("^\\[Request interrupted") | not)
      | "[\($proj) | \(.timestamp)] \($t | .[0:$max])"
    ' "$f" >> "$RAW" 2>/dev/null || log "warn: could not parse $(basename "$f")"
  done < "$FILES"

  # Redact before any AI sees the text.
  local REDACT_COUNT_FILE="$TMP/redactions"
  perl -e '
    my $n = 0;
    sub r { $n++; return "[REDACTED]"; }
    sub blob { my $t = shift; my $sl = () = $t =~ m{/}g; return $t if $sl > 2 || $t !~ /[A-Z]/ || $t !~ /[a-z]/ || $t !~ /[0-9]/; return r(); }
    while (<STDIN>) {
      # Leave the "[project | timestamp] " prefix alone; only the message text is redacted.
      my $prefix = s/^(\[[^\]]*\] )// ? $1 : "";
      s/-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(-----END [A-Z ]*PRIVATE KEY-----|$)/r()/ge;
      s/\bAKIA[0-9A-Z]{16}\b/r()/ge;
      s/\bsk-(?:ant-)?[A-Za-z0-9_\-]{16,}/r()/ge;
      s/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/r()/ge;
      s/\bgithub_pat_[A-Za-z0-9_]{20,}/r()/ge;
      s/\bxox[abprs]-[A-Za-z0-9-]{10,}/r()/ge;
      s/\beyJ[A-Za-z0-9_\-]{8,}(?:\.[A-Za-z0-9_\-]*)*/r()/ge;
      s/\b((?:password|passwd|pwd|token|secret|api[_-]?key|apikey)\s*[=:]\s*)(?!\[REDACTED\])[^\s"\x27,;]+/$1 . r()/gie;
      s/\b[A-Fa-f0-9]{32,}\b/r()/ge;
      # Long base64-like blobs; skip file paths and plain words (need upper, lower, and a digit, under 3 slashes).
      s/(?<![A-Za-z0-9+\/=_\-.~])([A-Za-z0-9+\/_\-]{32,}={0,2})(?![A-Za-z0-9+\/=_\-])/blob($1)/ge;
      print $prefix, $_;
    }
    print STDERR $n;
  ' < "$RAW" > "$DIGEST" 2> "$REDACT_COUNT_FILE"

  N_MSGS=$(wc -l < "$DIGEST" | tr -d ' ')
  N_PROJECTS=$(sed -E 's/^\[([^ ]+) \| .*/\1/' "$DIGEST" | sort -u | grep -c . || true)
  N_REDACTED=$(cat "$REDACT_COUNT_FILE")
  log "digest: ${N_MSGS} messages, ${N_PROJECTS} projects, ${N_REDACTED} redactions"
}

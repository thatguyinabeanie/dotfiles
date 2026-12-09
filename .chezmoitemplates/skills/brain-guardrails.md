## Guardrails

- **Re-read before editing:** Other sessions edit these files concurrently. Always re-read the target file right
  before making a small, targeted edit. Never rewrite the whole file.
- **No secrets:** Never write API keys, tokens, passwords, or pasted credentials into any brain note.
  The brain's pre-commit and pre-push hooks run a gitleaks secret scan (`brain-secret-scan`). If it
  refuses, treat the finding as real: never print, paste or quote the matched value, never
  `--no-verify`, remove the value from the note, and tell the user. If a real secret was already
  pushed, it must be rotated first. Runbook: `assistant/runbooks/Secret Scanning.md`.
- **Brains live in their remotes:** Commit and push brain changes soon after writing them, in logically grouped
  commits with explicit paths and clear messages. Run `git pull --rebase` before every push. Never force push, and
  never use `--no-verify` (the `brain-gate` pre-commit hook must pass). The work brain is pushed only from work Macs;
  the personal brain from the home Mac only, and it is read-only on a work Mac (no edits, commits, pushes or
  regenerated files). At session end, commit leftover changes (even other sessions') in logical groups.
{{- if eq .WORK_ENVIRONMENT true }}
- **Work brain only:** The personal brain (`~/.local/share/brain`) is on this Mac as a read-only clone: never edit,
  commit, push or regenerate anything in it. Write to the work brain (`WORK_BRAIN_DIR` in
  `~/.config/assistant/brains.conf`).
{{- else }}
- **Home Mac only:** This is the personal home Mac. Never write or copy work content here.
{{- end }}
- **Formatting:** Use US dates (`MM/DD/YYYY`), plain language, and avoid em-dashes. Update the `updated:` frontmatter
  date (`YYYY-MM-DD`) when modifying a note.

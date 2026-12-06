## Guardrails

- **Re-read before editing:** Other sessions and Obsidian Git edit these files concurrently. Always re-read the target file right before making a small, targeted edit. Never rewrite the whole file.
- **No secrets:** Never write API keys, tokens, passwords, or pasted credentials into any brain note.
- **Brains live in their remotes:** Commit and push brain changes soon after writing them, in logically grouped commits with explicit paths and clear messages. Run `git pull --rebase` before every push. Never force push, and never use `--no-verify` (the `brain-gate` pre-commit hook must pass). Only the home Mac pushes the personal brain; only a work Mac pushes the work brain. At session end, commit leftover changes (even other sessions') in logical groups.
{{- if eq .WORK_ENVIRONMENT true }}
- **Work vs. personal boundary:** Never write work content into `~/.local/share/brain`. Work content stays in the work brain (`WORK_BRAIN_DIR` in `~/.config/assistant/brains.conf`).
{{- else }}
- **Home Mac only:** This is the personal home Mac. Never write or copy work content here.
{{- end }}
- **Formatting:** Use US dates (`MM/DD/YYYY`), plain language, and avoid em-dashes. Update the `updated:` frontmatter date (`YYYY-MM-DD`) when modifying a note.

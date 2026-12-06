## Guardrails

- **Re-read before editing:** Other sessions and Obsidian Git edit these files concurrently. Always re-read the target file right before making a small, targeted edit. Never rewrite the whole file.
- **No secrets:** Never write API keys, tokens, passwords, or pasted credentials into any brain note.
- **Never run git in `~/.local/share/brain`:** Obsidian Git syncs the personal brain automatically.
{{- if eq .WORK_ENVIRONMENT true }}
- **Work vs. personal boundary:** Never write work content into `~/.local/share/brain`. Work content stays in the work brain (`WORK_BRAIN_DIR` in `~/.config/assistant/brains.conf`).
{{- else }}
- **Home Mac only:** This is the personal home Mac. Never write or copy work content here.
{{- end }}
- **Formatting:** Use US dates (`MM/DD/YYYY`), plain language, and avoid em-dashes. Update the `updated:` frontmatter date (`YYYY-MM-DD`) when modifying a note.

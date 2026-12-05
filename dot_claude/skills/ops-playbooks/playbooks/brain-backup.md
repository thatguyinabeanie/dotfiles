### Brain backup

**You own dumping this conversation into the brains and committing and pushing both brains through `brain-backup now`.
The procedure itself lives in `~/.claude/skills/brain-sync/SKILL.md`, so do not duplicate it.**

1. Confirm this is a work laptop, since `brain-backup now` only works there and skips with a message elsewhere. Keep
   work facts out of the vault, which syncs across machines, and route them to the work brain only.
2. Run the `brain-dump` skill for this conversation. Its routing rules live in that skill.
3. Run `brain-backup now` (installed at `~/.local/bin/brain-backup`). Never run git by hand in
   `~/.local/share/obsidian`, because it collides with obsidian-git auto-commits.
4. Read the result lines with `tail -8 ~/.local/state/assistant/brain-backup.log`. If the log shows a conflict, a lock
   skip, or a blocked secret scan, say so and stop. If gitleaks prints
   `mise ERROR No version is set for shim: gitleaks`, confirm with `gitleaks version` before relying on the secret scan.
5. Proof. The log shows, for each repo, both a commit and a push, with lines like
   `brain-backup: git[work]: committed <sha> (N paths)`, `brain-backup: git[work]: pushed <sha> to origin`,
   `brain-backup: git[vault]: gitleaks clean`, `brain-backup: git[vault]: committed <sha> (N paths)`, and
   `brain-backup: git[vault]: pushed <sha> to origin`. Check with `tail -8 ~/.local/state/assistant/brain-backup.log`.
   Do not call it done without both pushed lines.

**Reply:** the two pushed SHAs (personal work brain and vault), or the exact log line for any conflict, lock skip, or blocked
secret scan.

Source runbook: /Users/gmendoza/.local/share/obsidian/03-areas/assistant/runbooks/Brain Backup.md
(as of December 5, 2026)

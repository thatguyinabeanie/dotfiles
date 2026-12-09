### Brain backup

**You own dumping this conversation into the work brain and committing and pushing it through `brain-backup now`.
On a work Mac the personal brain is read-only, and brain-backup touches only the work brain.
The procedure itself lives in `~/.claude/skills/brain-sync/SKILL.md`, so do not duplicate it.**

1. Confirm this is a work laptop, since `brain-backup now` only works there and skips with a message elsewhere.
2. Run the `brain-dump` skill for this conversation. Its routing rules live in that skill.
3. Run `brain-backup now` (installed at `~/.local/bin/brain-backup`). It does the git, so do not hand-run git in the
   brains for this step. Obsidian Git auto-commit is off.
4. Read the result lines with `tail -8 ~/.local/state/assistant/brain-backup.log`. If the log shows a conflict, a lock
   skip, or a blocked secret scan, say so and stop. If gitleaks prints
   `mise ERROR No version is set for shim: gitleaks`, confirm with `gitleaks version` before relying on the secret scan.
5. Proof. The log shows `brain-backup: git[work]: committed <sha> (N paths)` and
   `brain-backup: git[work]: pushed <sha> to origin` (or `git[work]: no changes, nothing to commit or push`).
   Check with `tail -8 ~/.local/state/assistant/brain-backup.log`.

**Reply:** the work brain SHA pushed, or the exact log line for any conflict, lock skip, or blocked secret scan.

Source runbook: ~/.local/share/brain/assistant/runbooks/Brain Backup.md
(as of December 5, 2026)

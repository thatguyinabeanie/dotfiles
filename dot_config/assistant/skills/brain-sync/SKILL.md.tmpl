---
name: brain-sync
description: Use when the user types /brain-sync or asks to dump everything to the brain, commit, and push. Runs the brain-dump skill for this conversation, then `brain-backup now`, which harvests recent Claude messages and commits and pushes both brains (the personal work brain and the personal vault).
---

# Brain sync

The fast "save everything now" path. Two steps, in order:

1. **Dump this conversation.** Invoke the `brain-dump` skill for the current conversation and
   follow its routing rules. Work items go to the work brain only; the personal vault must not
   receive work content, because it syncs across machines.
2. **Sync both brains.** Run `brain-backup now` (installed at `~/.local/bin/brain-backup`).
   It skips the time and vacation guards, harvests recent messages, then commits and pushes
   the personal work brain and the vault. It does the vault's git itself: never run git in
   `~/.local/share/obsidian` by hand.

Then report in a few lines: what step 1 wrote, and the result lines of step 2 from
`~/.local/state/assistant/brain-backup.log` (commit hashes pushed, or the error). If step 2
reports a conflict, a lock skip, or a blocked secret scan, say so plainly and stop; do not retry
with git commands.

`brain-backup now` only works on the work laptop. On any other machine it prints a skip message
and exits; say that and stop.

### Ingest a worker report

**You own reading a finished worker's report and routing what it learned into the right brain files,
before its terminal is
reaped.**

On a work Mac the personal brain is read-only. Use the work brain (`WORK_BRAIN_DIR` in
`~/.config/assistant/brains.conf`)
wherever this playbook says `~/.local/share/brain`.

1. Read the report from the worker's `hc send` message (it names a report path) with `head -60
   <report>`. Keep the result
   line and anything marked `needs you`. Destinations are `~/.local/share/brain/Todo.md`,
   `~/.local/share/brain/assistant/Orchestrator Handoff.md`, the memory folder
   `~/.claude/projects/-Users-gmendoza-source/memory/`, and today's daily note
   `~/.local/share/brain/daily/<date>.md`.
2. Todo. Re-read `Todo.md` right before editing, make a targeted edit (a small Python `re.sub` with `count=1`, or the
   Edit tool), and move the item to Done or add the follow-up. Never rewrite the file whole, since other sessions edit
   it too. Record `grep -c '^- \[ \]' Todo.md` before and after.
3. Handoff. Add a dated line to `Orchestrator Handoff.md` only if a decision or open question changed. skip: no decision
   or open question changed.
4. Memory. Save only non-obvious facts or user guidance: write the memory file, then append one pointer line to
   `MEMORY.md` with `>>`. `MEMORY.md` is append-only. Memory holds decisions and pointers, not pasted service output.
   skip: the report holds no non-obvious fact or user guidance.
5. Daily note. Append with `cat >> ~/.local/share/brain/daily/<date>.md <<'EOF'` and cite the report path and an
   as-of date.
6. Keep work content in the work brain only. The personal vault syncs between machines. Never copy pasted keys or
   secrets from transcripts into notes. If you use `sed -i`, note that `sed` is GNU here, so write
   `sed -i 's#a#b#g' file` or call `/usr/bin/sed -i '' ...` for BSD sed.
7. Run the Reap Finished Workers playbook (`playbooks/reap-finished-workers.md`) for the terminal.
   Reaping removes a terminal, so
   confirm with the user first if that has not already been approved.
8. Proof. Run each check and state the result. (a) For each destination edited,
   `grep -n '<unique phrase you added>' <file>` returns the new line. (b) For Todo, the count of open items from
   `grep -c '^- \[ \]' Todo.md` changed as expected versus the count taken before. (c) For memory, `tail -1 MEMORY.md`
   shows the new pointer and the memory file exists with frontmatter. (d) Every added fact carries a source path and an
   `as of MM/DD/YYYY` date (the `worker` hc template, `~/.config/herdr-core/templates/worker.md`).

**Reply:** the report's result line, each destination edited with the line added, the open-item counts before and after,
and anything marked `needs you`.

Source runbook: ~/.local/share/brain/assistant/runbooks/Ingest Worker Report.md
(as of December 5, 2026)

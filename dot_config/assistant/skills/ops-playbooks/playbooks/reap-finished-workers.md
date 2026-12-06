### Reap finished workers

**You own closing the panes of workers that reported done, and re-tiling, without touching the orchestrator pane or any
working pane.**

1. Collect the inputs: the worker's pane ID `%NNN` printed by `claude-worker`, and its report path
   `<work notes dir>/.reports/<date>-<name>.md` (the directory is `WORK_BRAIN_DIR` in
   `~/.config/assistant/brains.conf`). Confirm the report is non-empty with `wc -c <report>`. Always
   target panes by ID, never by position, because other sessions add and remove panes.
2. Preview with `claude-reap --dry-run`, which prints `would close ...` or `kept ... (why)` and closes nothing. It only
   closes panes titled exactly `<name> · ✅ done` whose report exists and is not empty, and it never closes the caller's
   own pane. skip: you are sure which panes are done and have no doubt.
3. Close with `claude-reap`, which needs `$TMUX_PANE` so it can spare your own pane. Add `--date 2026-12-05` when the
   worker ran on an earlier day. skip: the worker ran today, so no `--date` flag. It re-tiles with `main-vertical` only
   if it closed something and the window still has other panes.
4. Proof. Run each check and state the result. (a) `tmux display -p -t %NNN '#{pane_title}'` now fails with
   `can't find pane`. (b) The line `closed <name>` was printed, and
   `tmux list-panes -a -F '#{pane_id} #{pane_title}' | grep ' · '` no longer lists it. (c) The orchestrator pane is
   alive: `tmux display -p -t "$TMUX_PANE" '#{pane_id}'` prints its ID. (d) The report file is non-empty:
   `wc -c <report>` is above 0. If a pane ID is stale (moved with `join-pane` or killed), test existence first with
   `tmux display -p -t <id> '#{pane_title}'`. Use `/bin/ls -t` rather than `ls -t` to find the newest report, since `ls`
   is an alias for eza here.

**Reply:** the `closed <name>` lines, any `kept ...` lines with their reasons, and the four Proof results including the
orchestrator pane ID.

Source runbook: /Users/gmendoza/.local/share/obsidian/03-areas/assistant/runbooks/Reap Finished Workers.md
(as of December 5, 2026)

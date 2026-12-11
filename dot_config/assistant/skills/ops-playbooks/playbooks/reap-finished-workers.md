### Reap finished workers

**You own removing the terminals of workers that reported done, without touching your own terminal, a working
terminal, or one you did not start.**

1. Collect the inputs: the worker's name or address from `hc ls --table`, and its report path (the path the worker sent
   with `hc send`, or `<work notes dir>/.reports/<date>-<name>.md` where the directory is `WORK_BRAIN_DIR` in
   `~/.config/assistant/brains.conf`). Confirm the report is non-empty with `wc -c <report>`. Only reap terminals you
   started. Target them by name or ID, never by position.
2. Check each one with `hc get <name>`. It must show `done` (or an exited program), and you must have read its result
   with `hc read <name> --lines 60`. skip: you just read it and have no doubt.
3. Close with `hc kill <name>; hc rm <name>` for each terminal. Never run `hc server stop`.
4. Proof. Run each check and state the result. (a) `hc get <name>` now fails with a not-found error, and `hc ls --table`
   no longer lists it. (b) Your own terminal is alive: `hc get "$HC_TERMINAL_ID"` prints its status. (c) Every other
   terminal you did not reap is still listed. (d) The report file is non-empty: `wc -c <report>` is above 0. Use
   `/bin/ls -t` rather than `ls -t` to find the newest report, since `ls` is an alias for eza here.

**Reply:** each terminal removed, any left running with the reason, and the Proof results including your own terminal's
status.

Source: `hc --skill` (as of December 10, 2026). The brain runbook for the old tmux flow no longer
applies, and no replacement
runbook exists yet.

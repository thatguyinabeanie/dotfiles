### Steer a running worker

**You own getting a new user rule or scope to a running worker without restarting it, and making sure later workers get
it from the start.**

1. Collect the worker's session name (`<verb-topic>`, the name given to `claude-worker`) and the user's exact words,
   quoted, with the date. Use `ListAgents` to see exact names, and never address your own session name.
2. Load the tool once with `ToolSearch` using `select:SendMessage`.
3. Send one message that says who said it, quotes the words, and states what changes:
   `SendMessage(to="<verb-topic>", message='New requirement from the user (MM/DD/YYYY): "<quote>". Please <what to change>.')`.
   Quote the user, never paraphrase. This message goes to a session the user runs, so confirm with the user first if
   they did not ask for the rule to be sent.
4. skip: the rule applies to only the one named worker. Otherwise send the same text to each running worker.
5. Fold the rule into `~/.claude/worker-brief.md` so later workers get it from the start, then run
   `chezmoi apply ~/.claude/worker-brief.md`. Do this right away, since a rule that lives only in chat gets lost.
6. Proof. Run each check and state the result. (a) The tool result confirms delivery to the named session. (b) The
   worker's pane shows it acknowledged: `tmux capture-pane -p -t %NNN | tail -15`. (c) The worker's final report
   mentions the new rule (read it during the Ingest Worker Report playbook). (d) For the template change,
   `grep -n '<phrase>' ~/.claude/worker-brief.md` finds it.

**Reply:** each worker messaged with the delivery result, the pane acknowledgment text, the `grep -n` line from the
brief, and a note that check (c) is pending until the final report arrives.

Source runbook: /Users/gmendoza/.local/share/obsidian/03-areas/assistant/runbooks/Steer a Running Worker.md
(as of December 5, 2026)

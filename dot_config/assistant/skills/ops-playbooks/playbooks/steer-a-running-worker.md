### Steer a running worker

**You own getting a new user rule or scope to a running worker without restarting it.**

1. Collect the worker's name or address (`hc ls --table` lists live terminals) and the user's exact words, quoted, with
   the date. Never address your own terminal.
2. Send one message that says who said it, quotes the words, and states what changes:
   `hc send <name> 'New requirement from the user (MM/DD/YYYY): "<quote>". Please <what to change>.'`
   Quote the user, never paraphrase. This message goes to an agent the user may be watching, so confirm with the user
   first if they did not ask for the rule to be sent.
3. skip: the rule applies to only the one named worker. Otherwise send the same text to each running worker.
4. If the worker is going the wrong way and must stop its current turn, run `hc interrupt <name>` first. It stops the
   turn, not the process. Then send the message.
5. Put a rule that every later worker needs into the matching `~/.config/herdr-core/templates/<name>.md`
   file's body (list templates with `hc templates`), then tell the user. Do this right away, since a rule that lives
   only in chat gets lost.
6. Proof. Run each check and state the result. (a) `hc send` reported delivery. (b) `hc read <name> --lines 40` shows
   the worker acknowledged the rule. (c) The worker's final report mentions the new rule (read it during the Ingest
   Worker Report playbook). (d) For a template change, `grep -n '<phrase>' ~/.config/herdr-core/templates/<name>.md`
   finds it.

**Reply:** each worker messaged with the delivery result, the acknowledgment text from `hc read`, the `grep -n` line
from the template, and a note that check (c) is pending until the final report arrives.

Source: `hc --skill` (as of December 10, 2026). The brain runbook for the old tmux flow no longer
applies, and no replacement
runbook exists yet.

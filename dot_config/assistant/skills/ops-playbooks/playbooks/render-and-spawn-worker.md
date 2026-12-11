### Spawn a worker

**You own delegating one task to an agent in a Herdr terminal, from a template and a task to an agent that is visibly
acting on it.**

1. Gather the inputs. A short lowercase name `<verb>-<topic>` using only `[a-z0-9-]`, the working directory, and the
   exact task with its scope, sources, expected output, and guardrails. Run `hc templates` and pick one that fits
   (`worker` for implementation on Sonnet, `reviewer` for zero-context code review, `explorer` for lookups on Haiku).
   Pick the template per `~/.claude/rules/subagent-models.md`. Check `test -n "$HC_TERMINAL_ID"` first, because the
   worker reports back to that address. Source: `hc --skill`.
2. skip: a template fits. Otherwise start an interactive agent directly with `hc run --bg --name <name> --cwd <dir>
   claude "<task>"`. Never use a one-shot print mode.
3. Spawn with the task in the same call, because a send to a booting agent can be dropped:
   `hc run --bg --name <verb-topic> --cwd <dir> <template> "<task>. Report with hc send
   $HC_TERMINAL_ID when done or stuck."`
   Write the terminal address (`t7`) down, because later playbooks use it or the name.
4. Check `first_message.sent` in the launch output. If it is false, the task was not sent: run `hc read <name>`, resolve
   what blocks it (for example a trust dialog needs `hc keys <name> down enter`), then send the task. Do not resend
   blindly, because it may have arrived.
5. Proof. Run each check and state the result. (a) `hc run` exited 0 and printed the terminal address. (b)
   `hc get <name>` shows `status` `working`, or `blocked` with a reason you can name. (c) `hc read <name> --lines 40`
   shows the agent acting on the task with no trust prompt waiting. Do not call the spawn done until all three hold.
6. Then continue other work, and wait for results with one `hc wait --children all` per tool call. Never sleep or poll.

**Reply:** the worker name, template or model, terminal address, working directory, and the output of Proof checks (b)
and (c).

Source: `hc --skill` (as of December 10, 2026). The brain runbook for the old tmux flow no longer
applies, and no replacement
runbook exists yet.

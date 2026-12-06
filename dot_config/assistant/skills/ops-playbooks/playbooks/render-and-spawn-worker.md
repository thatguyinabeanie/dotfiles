### Render and spawn a worker

**You own delegating one task to a Claude worker in a tmux pane, from a rendered brief to a worker that is visibly
acting on it.**

1. Gather the inputs. A short lowercase name `<verb>-<topic>` using only `[a-z0-9-]` (enforced at
   `~/.local/bin/claude-worker:24`), the template fields `NAME`, `ORCHESTRATOR`, `GOAL`, `CONTEXT`, `SOURCES`, `OUTPUT`,
   `GUARDRAILS`, `REPORT` (`~/.claude/worker-brief.md:3-52`), a model from `haiku | sonnet | opus` picked per
   `~/.claude/rules/subagent-models.md`, and the orchestrator's current session ref. Look the ref up every time with the
   `ListAgents` tool, because it changed three times on December 5, 2026 and a stale ref sends the report to the wrong
   place.
2. Render the brief with
   `brief-render <verb-topic> --orchestrator "<orchestrator session name [ref]>" --goal "..."
   --context @ctx.md --sources @src.md --output "..."`.
   Required flags are `--goal`, `--context`, `--sources`, `--output` (exit 2 if missing). Values are text, `@FILE`, or
   `@-`, and a value that must start with a literal `@` is written `@@...`. Long values go in files. It fills
   `~/.claude/worker-brief.md` and prints the brief path alone on stdout. Do not `grep` the output for `{{`, since
   values may legitimately contain double-brace text.
3. skip: GUARDRAILS is empty. Otherwise add `--guardrails "..."` to the render command.
4. Spawn in the same call by adding `--spawn ~/source <haiku|sonnet|opus>`, so the command prints the brief path and
   then the new pane ID as its second line. Write the pane ID down, because later playbooks address the pane by ID.
5. Proof. Run each check and state the result. (a) `brief-render` exited 0 and printed the brief path. (b)
   `claude-worker` printed a pane ID `%NNN`, and `tmux display -p -t %NNN '#{pane_title}'` shows `<name> · ...`. (c)
   Look at the real screen with `tmux capture-pane -p -t %NNN | grep -v '^\s*$' | tail -15`, which must show the worker
   acting on the brief with no trust prompt waiting and no `--add-dir` error. If a trust prompt is waiting, answer it in
   the pane. This check catches the swallowed-brief bug, where `--add-dir` takes several values and the brief became
   another directory (fixed by `--` before the brief, `~/.local/bin/claude-worker:44-46`). (d) The title moves past
   `🏃 starting` to a status the worker set itself. Do not call the spawn done until all four hold.

**Reply:** the worker name, model, pane ID, brief path, expected report path (`.reports/<date>-<name>.md`), and the
output of Proof checks (b) to (d), including the pane title now showing.

Source runbook: /Users/gmendoza/.local/share/obsidian/03-areas/assistant/runbooks/Render and Spawn Worker.md
(as of December 5, 2026)

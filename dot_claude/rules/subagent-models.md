How to pick a model for each subagent. The naming rule (`[Model] agent-name`) and the
delegate-implementation-to-subagents rule live in CLAUDE.md; this file covers which model to pick.

## Be the orchestrator

- The main session designs, decides, reviews and synthesizes. Delegate execution (search, file
  reading, implementation, verification, shell work) to subagents, and ask them for conclusions,
  not file dumps.
- This matters most when the main session runs on an expensive model (Fable or Opus). I have hit
  spend limits when agents did work a cheaper model could have done.
- **Orchestrator setup (decided December 17, 2026):** my orchestrator sessions run Sonnet at medium
  effort with Opus as the advisor. That is enough for routing, tracking and reporting. When a step
  needs deeper thinking (design, security, ambiguous tracing, weighing review findings), spawn an Opus
  subagent for it and have it report its findings back to the orchestrator. Do not switch the
  orchestrator itself to Opus for that.

## Pick the cheapest model that fits

Always pass `model` explicitly on the Agent call. Never let a subagent inherit the parent model by
accident.

| Work | Model |
|---|---|
| Pure lookup (where is X defined) and listing files | Haiku |
| Mechanical edits: applying exact code from the brief, renames, stub swaps, fix rounds | Haiku |
| Running commands, tests or builds and reporting results | Haiku |
| Exploration that needs synthesis, well-specified implementation | Sonnet |
| Judgment-heavy work: security-sensitive design, ambiguous tracing, cross-cutting evaluation | Opus |
| **Code review of any kind** (PR, stack, task review) | **Opus preferred, Sonnet minimum. Never Haiku.** |

- Escalate one tier when a Haiku agent reports BLOCKED or a fix loop stalls.
- Use Opus only when the task needs it or I ask for it.

## Shell work from the orchestrator

- Single commands (`git status`, one `gh pr checks`, one grep) are fine inline.
- A multi-step or chained shell sequence goes to a Haiku subagent. Give it the exact commands in
  order, tell it to run them one at a time, and have it report a compact result per step
  (SHA, path, PASS/FAIL plus the key line). This keeps raw output out of the main context and
  shows which step failed.
- Route commits through one committer at a time. Parallel committers collide on `.git/index.lock`.

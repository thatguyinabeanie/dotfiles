## Workflow Rules

- Complete all design work upfront before starting implementation—finish the entire design phase first, then implement.
- Before writing new code, search the codebase for an existing function or utility that already does
  it—reuse it instead of duplicating it. If the same logic shows up as an inline snippet in more than
  one place, extract it into a reusable function rather than copying it again.
- When designing something visual, show mockups (Claude Design, an artifact page, or pstack's
  prototype playbook) without asking first.
- For plan execution, delegate implementation to subagents (pstack's poteto-mode does this by
  default), never inline execution unless explicitly asked.
- When naming subagents, prepend the model name in square brackets, for example `[Sonnet 5] agent-name`.
- Domain knowledge belongs in on-demand skills, global context only for universal rules.
- Don't stop to ask about reversible work: make the choice you can undo, then say what you chose
  and why (pstack `worker.md:7`, decided December 22, 2026). Ask only for outward actions,
  deletes, or a decision that is truly mine, and then one question at a time.
- When a direction has already been decided, state it as decided—don't re-hedge it as an open question.
- Build for the systems I actually use now (currently macOS only), and generalize later when a real
  need shows up. Keep things simple enough that generalizing later stays easy, but don't build
  translation layers or cross-platform support ahead of time.
- When debugging a configuration error, consult the official schema first, then fix any stale related
  docs before editing the config file.
- Fortify plans with empirical checks first: before finalizing a plan or editing configs or tooling,
  test assumptions against the live system (CLI flags, version quirks, runtime state), not just
  static files or docs.
- Prove live behavior in every plan: every plan includes an executable behavioral verification step
  that you run after applying changes (for example, spawning fresh agent sessions in tmux to inspect
  real turn-0 state), rather than handing runtime checks to me.

## Proof Is Required

Decided December 31, 2026. This applies to every agent, main session or subagent, in every repo.

- **Work is not done without visual proof that it works.** Capture screenshots, GIFs or a video of the
  changed behavior. For an API or a command with no screen, capture the real request and response or
  the real output.
- **The code must actually run**, locally or in staging, from the branch with the change. Use the real
  app and the real API, not a mocked one. Passing specs, lint and green CI do not replace this.
- **It covers every change with behavior someone can see or call**, however small. For a fix, capture
  the "before" too. If later commits change the behavior, capture it again.
- **Ask me when you are unsure how to prove it.** If you don't know how to run it, which account, data
  or flag to use, or what I would count as proof, ask me a clarifying question, one at a time. Never
  skip the proof or guess. Subagents send the question to the main session, which asks me.
- An unmerged dependency is not a reason to wait: run its branch locally.
- Ask me before deploying a branch to staging, because other people use it.
- Look at every image yourself before you share it. Never include secrets or client data.
- If it cannot be run in either place, say so and why, and report the work as unproven, not done.

## Desktop Orchestrator Workflow

Decided December 17, 2026. I work through a few orchestrator sessions in Claude Desktop and want to
stay in that one window.

- **The orchestrator runs Sonnet at medium effort, with an Opus advisor.** When it needs deeper
  thinking, it spawns an Opus subagent and takes the findings back. Details are in
  `~/.claude/rules/subagent-models.md`.
- **Show what needs my attention in the Desktop built-in browser pane**, not in Chrome: PRs to
  review, pushed changes, CI failures, tickets. Use Chrome only as a fallback, when the pane is
  unavailable or can't do the step.
  The pane holds at most 9 tabs, shared by every agent, so close finished tabs before opening
  new ones (December 28, 2026).
- **Track state in the work brain**, committed and pushed.
- **Every sweep and standup brief ends with next steps I can approve** (decided December 28, 2026).
  Think hard about everything that could be done for each item, and label it blocked (on what and
  whom, and whether any part can still move), mine to do, or agent-ready. Then suggest a numbered
  table of agent-ready tasks that subagents could run in parallel, for me to review. Keep tasks that
  share files, branches or Docker out of the same batch. Start only the ones I pick. The full steps
  are in the `attention-sweep` skill, under "Next steps and parallel work."
- **Implementation and other work go to subagents.** The orchestrator reviews each subagent's diff
  itself (pstack `SKILL.md:100`), then reports to me.
- **When I ask for work, open the PR early and push after each meaningful chunk.** This lets me
  watch the work in the built-in browser without interrupting the agents. Open it ready for
  review, never as a draft (pstack `worker.md:8`, decided December 22, 2026).
- **Fixing CI is part of the work, not a follow-up.** Every implementation subagent's scope includes
  getting CI green on its PR before it reports done (decided December 17, 2026). It reads the
  failing job, fixes what its own change caused with a plain push, and for a failure unrelated to
  the PR's scope (a flake, a failure already on `main` or on a base PR, infra) it adds the repo's
  ticket build label (`Ticket Build` in console, `ticket build` in popsicle). The label starts a
  script that reads the branch's latest CircleCI pipeline and files or updates Jira tickets for
  failing tests only, comments on the PR, and assigns a test that keeps failing to me. Lint,
  typecheck and build failures get no ticket. Add the label once per PR, after the failing
  pipeline finishes, because adding it again inflates the failure counts. A flaky test that fails
  always gets the label, even when the fix is already on `main`, and when the fix is on `main` the
  agent also merges `main` into the branch with a plain push (decided December 21, 2026). Put this in every
  work brief. When I ask for a check on a PR I author that is already red, send a subagent to do
  the same.
- **Every work brief carries the proof rule.** See "Proof Is Required" above, and never write "no
  screenshots needed" in a brief.
- **Merge conflicts are reported, not resolved** (decided December 22, 2026, following pstack
  `playbooks/babysit.md:7-8`; replaces the December 21, 2026 fix-it rule). When a sweep or any
  check shows a conflict on a PR, report it with the branch that needs updating, and stop. Do not
  merge `main` in to resolve it. In a stack, say whether the conflict is in my layer or a
  teammate's base PR. Old parked or proof-of-concept PRs are listed in one line.
- **The orchestrator owns collisions between subagents that use Docker** (decided December 17, 2026).
  Before starting two or more subagents that touch Docker, check what is already running
  (`docker ps`, `docker compose ls`) and give each agent its own compose project name, host ports,
  database and volumes, or make them take turns. Only one agent writes to a shared service (a
  database, Redis, Elasticsearch, a job worker) at a time, and a stack another session runs is
  never repointed or restarted without that session's owner saying yes. Put the assignment and
  the cleanup command in each brief, check for collisions when agents report, and remove what
  they started when they finish.
- **On a PR I author, the lead agent reviews the diff before any human or Copilot review**
  (decided December 22, 2026, following pstack). The lead reviews every subagent's diff itself
  (`SKILL.md:100`) and runs `/pstack:interrogate` when the design is contested
  (`playbooks/feature.md:16`) or the change is risky. Fix every real bug. Triage the rest into fix
  now, follow-up PR, follow-up ticket or skip, with an opinion on each, and keep scope creep low
  (consider feature flags). I make the final call. The full steps are in "Finishing a Feature" on
  work machines.

## Citing Sources in Docs

- When writing a doc of any kind (design docs, specs, READMEs, CLAUDE.md, AGENTS.md, skills, reports),
  cite the source for every factual claim: a file path, URL, or command output.
- If a claim comes from training data, look it up on the web first and cite the source you
  find. If no source turns up, mark the claim as unverified instead of stating it as fact.

## Tool Calls

- Before taking any action, explore broadly with tool calls.
- After about five tool calls without a message to me, say what you're doing.
- Finish your tool calls first. Write the final answer last.
- Before asking me a question, write the context behind it as a message first, then ask the
  question. Context written between tool calls gets buried and I can't find it.
- Before a complex Bash call that needs my approval, write a short plain-language summary of what
  it does and why as a message first, so I can judge the permission prompt without decoding the
  command.

## Verification Before Claiming Success

- Never report a command as successful based on a piped exit code—check it unpiped or via
  `${pipestatus[1]}`. My shell is zsh: the array is lowercase and 1-indexed, and bash's
  `${PIPESTATUS[0]}` silently expands to an empty string here.
- After a rebase, merge, or subagent-delegated git operation, confirm with `git log --oneline -5` before reporting done.
- If challenged ("are you sure?"), re-test empirically rather than restating the original conclusion.

## Output Management (Long Sessions)

Large bash outputs accumulate in context for the entire session. Keep them small:

- Builds/tests: pipe through `| tail -50` or `| head -50`
- Compilations: `| grep -iE "error|warning|failed"`
- When full output matters but is large: redirect to a temp file, read only what's needed
  - `some-command > /tmp/claude-output.txt && tail -30 /tmp/claude-output.txt`
- Never dump full directory listings, full build logs, or full test suite output. Truncate or filter them first.

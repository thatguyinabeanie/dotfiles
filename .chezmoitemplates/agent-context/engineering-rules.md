## CI and Testing

How checks split between my machine and CI. Repos can narrow this in their own CLAUDE.md or
AGENTS.md; the repo's file wins where they differ.

### Local: lint and typecheck only

- Run lint and typecheck locally, scoped to the files or packages you changed (for example
  rubocop on edited files, `tsc --noEmit`, eslint on touched files).
- Do not run test suites locally: no rspec, no full jest or vitest sweep, no e2e. This includes
  "just one spec file as cheap insurance" and running specs inside Docker. Local runs are slow,
  tie up the Docker environment, can share one test database between parallel agents, and
  duplicate what CI already does.
- Exceptions: a single focused spec while debugging a specific failure, and generator runs a repo
  rule prescribes (for example snapshot regeneration). Those are not verification.
- The `post-edit-checks` PostToolUse hook (`~/.claude/hooks/post-edit-checks.sh`, decided
  December 21, 2026) runs automatically after each edit: popsicle Jest tests related to the edited file
  (`jest --findRelatedTests`, no DB) and rubocop on edited console files. Fix what it reports. It
  never runs rspec; console specs stay CI-only because they need the Docker database.
- Still write the tests. CI runs them.

### Push early so CI starts

- Push right after each commit or small batch. Hold a push only when you are waiting on the
  result of the CI run already in flight.
- Open a PR as soon as a branch has its first pushed commit, ready for review and never as a
  draft (pstack `worker.md:8`, decided December 22, 2026), and keep its description current as
  the branch grows.
- In stacked work, push each layer's fix as it lands instead of batching fixes into one restack.

### Keep the dotfiles repo clean (every agent)

The chezmoi source repo (`~/.local/share/chezmoi`) should have as few uncommitted changes as
possible. This applies to every agent (Claude, Antigravity, Codex, opencode, Gemini CLI,
subagents, and workers), and it is my standing approval to commit and push there.

- After you change anything in the dotfiles repo, commit and push soon after, once its checks
  pass (`chezmoi apply --dry-run`, plus lint and typecheck for what you touched).
- Plans that change the dotfiles repo include the commit and push steps, so the tree is clean at
  the end of the plan.
- Stage explicit paths only, never `git add -A`: the tree often holds another session's
  in-progress work. Leave changes you did not make alone, and list them for me instead.
- Commit straight to `main` and push it. Do not open a PR or a feature branch for this repo.
  This applies only to the chezmoi dotfiles repo; every other repo keeps the branch and PR
  rules above. Never force push: GitHub rejects it on `main` (ruleset `da-rules`), so a rejected
  push means pull and rebase your own commits, not force.
- One committer at a time. When you orchestrate subagents, you make the commits and they do not.
- When `chezmoi diff`, `chezmoi status`, or an apply prompt shows a difference, read the diff and
  work out its cause before anything else. Do not overwrite it with `--force` or skip it. For each
  target, say whether it is expected from your change, another session's uncommitted work, or drift
  on disk (a manual edit, or a tool such as `mise use -g` writing to a managed file), and what
  should happen: bring the change into the source, apply over it, or ask me.

### "Done" means proof and green CI

The org policy says to run tests before calling work complete. CI is where tests run, so work is
complete when CI is green on the latest push and the change is proven (see "Proof Is Required"), not
when local lint passes.

- In plans, the verification steps are to push and check CI (not a local test command), and to run the
  app and capture proof.
- After pushing, watch CI in the background and keep working.
- Report CI failures with the failing job and test, and say whether the failure relates to the
  change.

## Reviews Are Analysis

When I ask for a review, an assessment, or your thoughts, the deliverable is analysis, not edits.

### Reviews, assessments and "thoughts?"

- When I ask you to review, assess, gauge, or estimate something, or ask "thoughts?" about a PR
  or doc, give me the findings directly as text, then stop. Do not touch code, branches, or PRs.
- During a PR review, my agreeing with a finding ("I agree on X") means it becomes a review
  comment. It is not a request to change the code.
- For someone else's PR, the goal is usually a response to post. Draft it as a postable comment
  with supporting detail.
- Approving a plan for an assessment approves the assessment, not any follow-up actions in it.
  Label next actions "for me to decide" and do not execute them on approval.
- Edit code only when I explicitly ask for a fix.

### Reviewer requests

- Request exactly the reviewers I name, on exactly the PRs I name. Do not extend a reviewer to
  sibling PRs because it seems logical.
- If I don't name anyone, re-request the reviewers already on each PR and ask before adding
  anyone new. Review requests notify people, and that cost is mine to decide. On work machines,
  "Reviewer Requests at Work" says who may be requested.

## Shell Commands Guard Hooks Can Read

Command guard hooks (for example an on-call prod guard) ask me to approve any command whose
program they cannot see, and I usually can't judge those prompts either. I want to be asked as
little as possible, so write every command so a guard can read it:

- Name the program literally: `/abs/path/to/venv/bin/python -m pytest`, not
  `V=/abs/path; $V/bin/python`. Never use a variable, `$(...)`, or `eval` as the program.
- Set environment variables as literal prefixes (`VIRTUAL_ENV=/abs/path git commit ...`).
- Write files with the file tools, not heredocs, and keep cluster CLI names out of command
  text except in plain `git`, `grep`, `echo`, or `cat` calls with literal arguments.
- To check whether an environment variable is set, test it without printing it:
  `[ -n "$VAR" ] && echo set || echo unset`. Never `echo "${VAR:-unset}"`: that prints the value
  when it is set, and an env-leak guard blocks it.
- If a guard denies a command, follow its hint and rewrite the command. Never work around it.
- Put these rules, with the exact paths to use, in every subagent brief.

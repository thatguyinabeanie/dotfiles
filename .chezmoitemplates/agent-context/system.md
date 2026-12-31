## Home Directory

- Never create files or folders directly in my home directory (`~`), even when a skill or tool
  defaults to the current directory. (`~` holds sensitive files such as `~/mise.toml`, `~/.ssh/`,
  `~/.aws/`, and `~/.kube/`.)
{{- if eq .WORK_ENVIRONMENT true }}
- Knowledge and standalone markdown (notes, reports, research, designs, drafts) goes into the work
  brain, filed in an organized way. The personal brain (`~/.local/share/brain`) is also on this Mac,
  for reading context only: never edit, commit, push, or regenerate anything in it from here. Resume
  aggregations are computed into the work brain. Follow the work brain's own conventions and the
  `brain-dump` skill's routing rules.
{{- else }}
- Knowledge and standalone markdown (notes, reports, research, designs, drafts) goes into the
  brains, filed in an organized way: work content to the work brain on work machines, personal
  content to the personal vault (`~/.local/share/brain`). Never put work content in the personal
  vault. Follow the target brain's own conventions and the `brain-dump` skill's routing rules.
{{- end }}
- Throwaway working files (logs, backups, temp output, scripts) go in the session scratchpad or the OS
  temp directory (`$TMPDIR`), never directly in the home directory. `~/.scratch` is retired: never read
  from it or write to it, on any machine.
- Run agent sessions and long tasks (claude, opencode, builds) in a named tmux window, never as hidden
  background processes. Short read-only commands can run inline.
- Group tmux windows into sessions by what they work on: one session per Jira ticket, named by its ticket
  key, plus `brain` (work brain upkeep), `tooling` (agent and dev-environment
  setup) and `side` (other repos with no ticket). The `orchestrator` session holds the hub windows, and
  spawn scripts start new workers there; move a worker to its group's session once it is running.
- Code reviews (PRs, branches, diffs) run in the `review` tmux session, not a ticket session. Create it
  with `tmux new-session -d -s review -c ~/source` if it does not exist.
- Repo work, and files a skill or plugin writes to its own location, stay inside the repo under
  `~/source/`.

## Repos and Worktrees

- I clone all my repos into `~/source/`, one directory per repo (for example
  `~/source/arbitrary-repo`). `~/source/` is also the safe root for orchestrator sessions.
- Always nest a git worktree inside the repo it was created for, wherever that repo lives:
  under `.claude/worktrees/` if the repo root has a `.claude/` directory, otherwise under
  `.worktrees/`. Make sure the repo's `.gitignore` excludes that directory.
- Never create a worktree as a sibling of the repo or anywhere outside it (for example
  `~/source/arbitrary-repo-feature`).

## Dotfiles and Agent Configs (Chezmoi)

- Dotfiles and agent configs (`~/.config/`, `~/.claude/`, `~/.gemini/`, `~/.codex/`, `~/.pi/`,
  `~/.grok/`, `~/source/AGENTS.md`, `~/Library/LaunchAgents/`) are managed by chezmoi at
  `~/.local/share/chezmoi`.
- Never edit managed target files directly. Edit the source file or template in
  `~/.local/share/chezmoi`, validate with `chezmoi apply --dry-run`, then apply via `chezmoi apply`.
- Exceptions: runtime app state and untracked secrets (`~/mise.toml`, OS keyring, OAuth token caches).

## Automations (System-Owned, Local Only)

- Automations on this machine are owned by the local OS and defined in chezmoi
  (`Library/LaunchAgents/` and `dot_local/bin/`), never owned purely by Claude, Gemini, opencode,
  Antigravity (`agy`), or any single AI agent.
- Do not set up cloud-hosted automations through any agent platform (no Claude `/schedule` cloud
  routines, no Cursor Automations, no Antigravity remote schedules). Run automations locally on
  macOS.

## Brains and Context Promotion

{{ if eq .WORK_ENVIRONMENT true -}}

- Every agent on this machine keeps the work brain (directory set in
  `~/.config/assistant/brains.conf`) up to date as it works. It holds all day-to-day work context.
  The personal brain (`~/.local/share/brain`) is also here, read-only (see Home Directory).
  Automations on this Mac target only the work brain. Use the `brain-dump` skill for routing rules
  and for an explicit save pass.
{{- else -}}
- Every agent on this machine keeps the brains it can reach up to date as it works: personal brain
  `~/.local/share/brain`, plus the personal work brain (directory set in
  `~/.config/assistant/brains.conf`) on work machines. Use the `brain-dump` skill for routing rules
  and for an explicit save pass.
{{- end }}
- **Brain vs. Context File:** When a decision is a standing invariant that a fresh agent would
  plausibly violate by default (and holds no secrets or private details), propose adding a short
  rule to the chezmoi context templates (`.chezmoitemplates/agent-context/`) rather than leaving it
  in a brain note only.

## Brains live in their remotes

Decided on December 5, 2026. A brain's remote repository is the real brain, and the local clone is a working
copy. Updated on December 9, 2026: the personal brain is allowed on work Macs, as a read-only clone.
{{- if eq .WORK_ENVIRONMENT true }}

- The personal brain (`~/.local/share/brain`) is for reading context only on this Mac. Never edit,
  commit, push, or regenerate anything in it. The brain hooks refuse commits and pushes here. It is
  pushed from the home Mac only; the work brain is pushed only from work Macs.
- Work content never goes in the personal brain, and personal content never goes in the work brain.
{{- else }} This replaces the old rule, which said never to run git in `~/.local/share/brain`.

- Only the home Mac pushes to the personal brain (`~/.local/share/brain`, remote
  `thatguyinabeanie/obsidian-vault`, private, branch `main`). Only a work Mac pushes to the work
  brain. Never push a brain from the other kind of machine.
{{- end }}
- Commit and push brain changes soon after you write them. Batch them into logically grouped
  commits with clear messages, and stage explicit paths.
- Run `git pull --rebase` before every push. Never force push. Never use `--no-verify`: the
  `brain-gate` and secret-scan pre-commit hooks and the secret-scan pre-push hook must pass.
- Secrets never go in a brain (keep them in 1Password). The hooks scan every commit and push with
  gitleaks, and on work Macs a weekly job also scans the brain's full history. If a scan flags something, treat it
  as real until proven otherwise: never print, paste or quote the matched value, remove it, and
  tell me. If a real secret was already pushed, rotate it first, because deleting the line does not
  remove it from history. Runbook: brain `assistant/runbooks/Secret Scanning.md`.
- At the end of a session, commit leftover brain changes in logical groups, even ones another
  session made. Everything in the brain is mine, and unpushed notes are what is at risk.
- Obsidian Git stays disabled (decided on December 6, 2026). Agents commit and push the brain and own the
  commit messages.

## Authenticated Services: MCP Fallbacks

For services that need an authenticated login (GitHub, Atlassian tools, Slack, and so on), when
the MCP server is down, unauthenticated, or failing:

1. Fall back to an existing, already-authenticated CLI for that service (for example `gh` for
   GitHub, or `acli` for Atlassian if installed). Check that it exists with `command -v` before
   relying on it.
2. If no CLI is available, ask me before using browser automation with my existing sign-ins.

Tell me which fallback you're using and why the MCP path failed.

## Task Skills

Load the matching skill before starting these tasks:

- Committing, pushing, branching, checking CI, or troubleshooting CI: `git-workflow`
- Creating a PR, editing or updating a PR description (including `gh pr edit` mid-task), or
  posting GitHub comments or reviews: `github-prs`

## pstack Precedence

Decided December 22, 2026: where pstack (`poteto-mode`, its playbooks, `worker.md`) and my rules cover the
same thing, pstack wins. Only the carve-outs below still win over pstack. When they disagree on
something that affects the current task, tell me directly: what differs, why, where (file and line
for both), and which one you are following.

What this means in practice (pstack 0.15.51, `skills/poteto-mode/`):

- PRs open ready for review, never as a draft (`worker.md:8`, `playbooks/opening-a-pr.md:9`).
- A merge conflict is reported, not resolved: name the branch that needs updating and stop
  (`playbooks/babysit.md:7-8`).
- The lead agent reviews every subagent's diff itself (`SKILL.md:100`), and runs
  `/pstack:interrogate` when the design is contested (`playbooks/feature.md:16`) or, my addition,
  when the change is risky.
- Replies use short declarative sentences, no long dash, no colon as a connector, lead with what
  changes for me, label each claim (measured, inferred, or guess), and never hand me a check you
  could run (`SKILL.md:106`). Keep my lists, headings and emoji.

Carve-outs that still win over pstack:

- Ask me before posting, commenting, messaging, emailing, or moving a ticket, even though pstack's
  Autonomy says external actions proceed (`SKILL.md:78`). Bring things to my attention instead.
- Keep my sign-off lines on posts.
- "Proof Is Required" wins in full, including asking me how to prove something (`worker.md:7` says not
  to stop and ask).
- Check my own ops playbooks (`ops-playbooks` skill) when a task matches, before using a bundled
  playbook. Its carve-outs block goes at the end of every subagent brief, because `worker.md:1`
  lets a kickoff override its rules only when it says so "in so many words."
- Never force push.
{{- if eq .WORK_ENVIRONMENT true }}
- GitHub and Jira posts end with "🤖 Generated with Claude Code" (org policy).
- PRs the agent mostly wrote get the `> 90% ai generated` label.
- PR titles keep the Jira key (`[CIVIS-NNNNN] ...`), because repos run an "Ensure title references
  Jira ticket" check. pstack's `type(scope): subject` title (`worker.md:9`) does not apply here.
  Its PR body headings (`worker.md:10`) do.
- CI: the ticket build label rule stays, and so does merging `main` in with a plain push when a
  flaky test's fix is already on `main` (team process).
- Jira Owner Review sections in specs and plans, and owner review steps, stay (team workflow).
- Test suites stay CI-only on work Macs. Lint and typecheck locally as now.
{{- end }}
- Security and org policy, home directory, brains, and chezmoi rules are unchanged.

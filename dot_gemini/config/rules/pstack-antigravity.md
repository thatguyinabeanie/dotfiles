---
trigger: model_decision
description: "Apply whenever running /pstack:poteto-mode, any pstack:* skill, a pstack playbook, or
spawning poteto-agent. Maps Cursor tool, model, and path names in pstack to Antigravity CLI
equivalents."
---

# pstack in Antigravity

pstack skills use Cursor names (and reference `docs/harness/claude-code.md` for Claude Code). In
Antigravity, map each Cursor name in a pstack skill with the tables below. `<pstack>` means
`~/.gemini/config/plugins/pstack`. If a Cursor field has no row, drop it and say so. Never pass a
field or value the tool schema rejects.

Where pstack and the user's rules overlap, pstack wins, except the carve-outs listed in
`~/source/AGENTS.md` (`# pstack Precedence`, decided December 22, 2026) and `~/.gemini/AGENTS.md`.
Check `~/.gemini/config/skills/ops-playbooks/SKILL.md` before using a bundled playbook when a task
matches.

## Tools

| Cursor / pstack | Antigravity |
| --- | --- |
| `Task` | `invoke_subagent` |
| `AskQuestion` | `ask_question` (use plain text for trivial yes/no questions) |
| Open a todolist, or copy steps into the todolist tool | `update_steps` |
| Run another pstack skill (`/name` or "the **name** skill") | `read_file` on `~/.gemini/config/plugins/pstack/skills/<name>/SKILL.md` and follow it. When telling the user to type it, write `/pstack:<name>`. |
| `Grep`, `Glob` | `run_command` with `rg` / `find`, or `read_file` for known paths |
| `Read`, `Edit`, `Write`, `Bash`, `WebSearch` | `read_file`, `edit_file`, `write_file`, `run_command`, `search_web` |
| Fan-out across many independent files/targets | `invoke_subagent` in parallel, `run_workflow`, or `/swarm` when appropriate |

## Subagent fields

| Cursor / pstack | Antigravity (`invoke_subagent`) |
| --- | --- |
| `subagent_type: generalPurpose` | `TypeName: "self"` |
| `poteto-agent` | `TypeName: "poteto-agent"` (global custom agent at `~/.gemini/config/agents/poteto-agent.md`) |
| `comment-sicko` | `TypeName: "comment-sicko"` (from the `pstack` plugin; check `/agents` if namespaced) |
| `readonly: true` | `TypeName: "research"` |
| `readonly: false` | `TypeName: "self"` or `TypeName: "poteto-agent"` |
| `environment: "cloud"` | `Workspace: "branch"` (or `"share"`). Name the branch or commit in `Prompt`. |
| `environment: "local"` | `Workspace: "inherit"` (default) |
| `cloud_base_branch: <b>` | Tell the subagent in `Prompt` to check out `<b>` first. |
| `run_in_background: true` | Omit. `invoke_subagent` always runs in the background and notifies you via message when done. |
| `resume` | Use `send_message` with the subagent's `conversationId`, or spawn a fresh subagent with prior context per poteto-mode's fresh-subagents default. |
| `file_attachments` | List the file paths in `Prompt`. |

## Models

Antigravity's `invoke_subagent` accepts only `inherit`, `flash_lite`, `flash`, or `pro`. Never pass
raw Cursor slugs (`claude-*`, `gemini-4-*`).

| Cursor / pstack slug or role | Antigravity `Model` |
| --- | --- |
| `claude-opus-5-5-xhigh-fast`, `claude-fable-5-2-high`, `gemini-4-neon-xhigh`, code review, complex design | `pro` (or `inherit` when already on a top-tier model) |
| `claude-opus-5-5-high-fast`, standard implementation or exploration | `flash` or `inherit` |
| Mechanical edits, pure lookups, running commands | `flash_lite` or `flash` |
| `auto` or `inherit-parent` | `inherit` |

## setup-pstack

Antigravity's per-role pstack model configuration lives at
`~/.gemini/config/rules/pstack-models.md`, managed by chezmoi at
`~/.local/share/chezmoi/dot_gemini/config/rules/pstack-models.md`.

- **Detect:** Available `invoke_subagent` `Model` tiers are `inherit`, `flash_lite`, `flash`, and
  `pro` (no separate effort parameter; the tier itself is the budget lever).
- **Read:** Read `~/.gemini/config/rules/pstack-models.md` before running `/pstack:poteto-mode`,
  `arena`, `swarm`, or `interrogate` so its per-role lines override the skill defaults.
- **Write via chezmoi:** Never edit `~/.gemini/config/rules/pstack-models.md` directly. Edit
  `~/.local/share/chezmoi/dot_gemini/config/rules/pstack-models.md` (preserving YAML frontmatter
  with a valid `trigger`), validate with `chezmoi apply --dry-run`, and deploy via `chezmoi apply
  ~/.gemini/config/rules/pstack-models.md`.

## Paths

| Cursor / pstack | Antigravity |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `.agents/skills/`, `~/.gemini/config/skills/` |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `~/.gemini/config/plugins/pstack`, `plugin.json` |
| `.cursor/rules/*.mdc`, always-applied rules | `.agents/rules/*.md`, `~/.gemini/config/rules/*.md` (YAML frontmatter required), or `AGENTS.md` |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | `~/.gemini/config/plugins/pstack/<path>` when it exists locally; read the local file instead of fetching. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | `~/.gemini/antigravity-cli/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` |

## Cursor-only features

Antigravity has no Cursor Automations, Bugbot automation, Cursor cloud agent dashboard, or built-in
PR tool. When a step needs one, note `Skipped in Antigravity: <step>. <reason>.` and continue to the
next step. For GitHub PRs, use `gh` CLI as usual (not a skip).

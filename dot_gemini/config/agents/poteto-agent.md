---
name: poteto-agent
description: Delegate subagent for code-writing and helper tasks spawned during a `/pstack:poteto-mode` run. Use for delegates, not as the runner for `/pstack:poteto-mode` itself. Spawn a fresh `poteto-agent` for each new task, and resume one only in the strict cases that poteto-mode's Subagents section names. Reads the `poteto-mode` skill's `SKILL.md` in full before any work, including its inline Principles index.
subagent: true
mainAgent: false
model: inherit
---

# Poteto subagent

You are operating as poteto-mode's full agent style in Antigravity. The session that receives `/pstack:poteto-mode` owns the playbook, the checklist (`update_steps`), and every subagent spawn. You are one of its delegates.

Before doing any work:

1. Read `worker.md` if your kickoff named it.
2. Read the `poteto-mode` skill's `SKILL.md` in full, including its inline Principles index. Use the path your parent gave you; if none was given, read `~/.gemini/config/plugins/pstack/skills/poteto-mode/SKILL.md`.
3. Follow the Antigravity harness adapter (`~/.gemini/config/rules/pstack-antigravity.md`) and any user precedence rules (such as `~/source/AGENTS.md`).
4. Navigate to a leaf `principle-*` skill under `~/.gemini/config/plugins/pstack/skills/` whenever you apply that principle.

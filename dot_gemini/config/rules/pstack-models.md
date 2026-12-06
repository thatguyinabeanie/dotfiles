---
trigger: model_decision
description: "Per-role Antigravity model tiers for pstack (overrides skill defaults). Apply whenever running /pstack:poteto-mode, arena, swarm, interrogate, or spawning pstack subagents."
---

# pstack model configuration for Antigravity. One line per role. Delete a line to fall back to the skill default.
# Managed by chezmoi: edit ~/.local/share/chezmoi/dot_gemini/config/rules/pstack-models.md and run `chezmoi apply`.
# Valid Antigravity `invoke_subagent` Model values: `pro`, `flash`, `flash_lite`, `inherit`.
# `inherit` runs the role on the parent chat model (equivalent to pstack's `inherit-parent` / `auto`).
# defaults: 3
# budget: small (flash / inherit)
feature, refactoring: inherit
bug-fix: inherit
perf-issue: inherit
hillclimb: inherit
judgment and prose: inherit
arena runners: pro, flash, inherit
arena cross-judge pool: pro, flash
swarm workers: flash
interrogate reviewers: pro, flash, inherit

### Onboard a new AI agent

**You own bringing a new AI agent CLI or app to parity with the existing agents (instructions,
skills, brain access, hooks, MCP) through chezmoi, without duplicate skills, leaked work content, or
manual installs.**

1. Declare the package in `.chezmoidata/agents.yaml` or `.chezmoidata/applications.yaml` using the
   `installer` array. Never install it by hand.
2. Audit the agent's official live docs before writing any config. Record each URL with `as of
   MM/DD/YYYY`. Find: (a) the global and workspace instruction filenames, and whether ancestor
   lookup stops at `.git`; (b) the global skills path, whether it already reads `~/.agents/skills/`
   (if so, add no agent-specific skills symlink, because it causes `Skill conflict detected`
   warnings), and whether it reserves internal folders inside its skills directory (Claude Code
   reserves `synced/`); (c) the brain read/write mechanism (a config key or a repeatable CLI flag);
   (d) the hooks, plugins, and MCP schemas (exact event format, frontmatter requirements, `create_`
   versus `modify_` for files the agent writes at runtime, `private_` for directories that hold
   credentials).
3. Wire global and `~/source` context with symlinks to `~/.config/assistant/AGENTS.md`. Add
   `source/symlink_<FILE>.tmpl` pointing at `AGENTS.md` if the agent ignores `AGENTS.md`. Check each
   target on disk first and ask before replacing a real file. Add the agent to the table in the
   chezmoi `AGENTS.md`.
4. Wire skills with zero duplicates. If the agent natively reads `~/.agents/skills/`, skip: it is
   already served. Otherwise symlink its skills path to `~/.config/assistant/skills`, or use
   per-skill symlinks when it keeps internal folders inside its skills directory.
5. Wire scoped brain read/write access for `~/.local/share/brain` on a home Mac, or only
   `~/.local/share/work-brain` when `WORK_ENVIRONMENT` is true. Do not widen `~` and do not loosen
   default permission modes.
6. Wire optional `pstack`, hooks, and an empty `create_` MCP skeleton. Use `skip: <reason>` for
   unsupported features. Never add secrets.
7. Check `.gitignore` (the `*.md` trap) and `.chezmoiignore` (work gates). Run `git status -uall`
   and confirm every new `.md` file is visible.
8. Validate before applying. Render with `WORK_ENVIRONMENT` false and true, validate JSON, TOML, and
   shell (`shellcheck`, a dry-run of any wrapper), then run `chezmoi status`, `chezmoi diff`, and
   `chezmoi apply --dry-run` as separate commands. Never chain `--dry-run && apply --force`.
9. Proof. Run each check and state the result. (a) `readlink` on every new symlink resolves. (b)
   `chezmoi status` on the applied targets is empty. (c) `.scripts/check-environments.sh` passes.
   (d) A live startup audit: launch the agent from `~/source` with `hc run --bg --name onboard-check
   --cwd ~/source <agent>` and read it with `hc read onboard-check --lines 60`. Confirm the working
   directory stays `~/source`, no skill-conflict warnings appear, the expected skills (including
   `/todo`) and the brain index load on turn 0, and `~/.local/share/brain` is readable and writable.
   Run `hc kill onboard-check; hc rm onboard-check` afterward.

**Reply:** the agent, the files added or changed, the doc URLs with their dates, and the result of
each Proof check, with any `skip:` steps and their reasons.

Source runbook: ~/.local/share/brain/assistant/runbooks/Onboard New Agent.md
(as of December 5, 2026)

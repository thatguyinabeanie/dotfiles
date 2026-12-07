# Dotfiles

Personal macOS dotfiles managed with [chezmoi](https://www.chezmoi.io/). The shell is zsh, the editor is
Neovim, and the theme is Catppuccin. Every package is declared in `.chezmoidata/*.yaml` and installed by
`dots-install`, never by hand.

## Set up a fresh Mac

Run one command. It installs chezmoi into `~/.local/bin`, clones this repo, and applies it.

```bash
sh -c "$(curl -fsLS get.chezmoi.io)" -- -b ~/.local/bin init --apply thatguyinabeanie
```

`chezmoi init` asks one question: whether this is a work machine. To skip the prompt, set
`WORK_ENVIRONMENT=true` (or `false`) before the command. The answer is saved in the macOS `defaults`
domain `com.chezmoi.config`, so re-running `chezmoi init` later asks nothing.

Apply then runs the `run_once_` and `run_onchange_` scripts in `.chezmoiscripts/`. They set the machine
hostname and configure the machine, and they install mise, rustup, and Claude Code. Everything else,
including Homebrew itself, comes from the `▶ dots-install <groups>` line that apply prints at the end
(for example `dots-install brew` and `dots-install casks`).

Work tokens are not part of this repo. Add them by hand to `~/mise.toml` (see "Work secrets" in
`AGENTS.md`).

## Daily commands

Always preview before applying.

```bash
chezmoi apply --dry-run   # alias: czdr
chezmoi diff              # alias: czd
chezmoi apply             # alias: cza
chezmoi edit <file>       # alias: cze
chezmoi cd                # alias: czcd
chezmoi update            # alias: czu, pulls the repo and applies
chezmoi status            # alias: czs
dots-install              # install what apply says is missing
```

`chezmoi apply` does not install packages. It ends with a `▶ dots-install <groups>` line when
something is missing, and you run `dots-install` to install it. It asks for your password once, for
casks. Groups install in parallel lanes. Set `DOTS_SERIAL=1` to run them one at a time.
To see what is pending without installing, run `dots-install --check`.

Edit the chezmoi source (`dot_config/...`, `.chezmoidata/*.yaml`), not the files in `~/.config/`.
To add or remove a package, edit the matching YAML file in `.chezmoidata/`. To uninstall, set
`install: false` on the entry and keep it.

## Checks

Git hooks are managed by [lefthook](https://lefthook.dev/). Install them once after cloning, and run
all checks on demand.

```bash
lefthook install
lefthook run pre-commit --all-files   # same as: mise run lint
```

The hooks run Vale, markdownlint, markdown link check, shellcheck, stylua, luacheck, yamllint,
gitleaks, and a spell-list sorter. They are defined in `.lefthook.yml`.

Before every push, a pre-push hook (`.scripts/hooks/pre-push-denylist.sh`) blocks work-specific
names, because this repo is public. The patterns are one regex per line in the local, uncommitted
file `~/.config/assistant/push-denylist.txt`. If that file is missing, the hook warns and passes.

## Agent tooling

A few switches and checks exist for the AI agents that work in this repo.

`autonomy on|off|status` (`dot_local/bin/executable_autonomy`) controls a flag file at
`~/.local/state/assistant/autonomy-off`. `off` creates the file, so every step becomes ask-first and
the normal green, yellow, and red tiers all count as red. `on` removes the file and the normal tiers
apply again. `status` prints the current state. Agents check the flag before acting.

`brain-backup claude-pause on|off|status` (`dot_local/bin/executable_brain-backup`) controls a flag
file at `~/.local/state/assistant/claude-paused`. While the file exists, the harvest (the only step
that calls Claude) is skipped and logged. The git backups still run under their usual guards. Unlike
`vacation`, it pauses no git backup.

`.scripts/check-environments.sh` renders the repo once as a work machine and once as a home machine.
It compares each render's target list with the expected lists in `.scripts/expected-targets/`; a
difference only warns. It then scans the home render, the sources of its symlinks, and its target
paths for the denylist patterns. Any hit exits 1, and a check that cannot run exits 2, which also
fails the push. The work render is not scanned, because it may hold work references. It is read-only
on the real machine and runs as a pre-push step.

The pre-push step in `.lefthook.yml` runs `.scripts/hooks/pre-push-denylist.sh`, which blocks a push
whose new commits add text matching a private denylist. It reads a local-only pattern file, one
extended regex per line, with blank lines and `#` comments ignored. The file lives outside the repo,
and the script holds no names. It scans added lines, new file paths, and commit messages. On a hit it
prints the location and the pattern, never the matched text. If the file is missing, it warns and
lets the push through.

## Where things are

| Path                   | What it holds                                       |
| ---------------------- | --------------------------------------------------- |
| `.chezmoidata/`        | Package lists, aliases, and shared settings (YAML)  |
| `.chezmoitemplates/`   | Shared template code that reads that data           |
| `.chezmoiscripts/`     | Scripts that run during `chezmoi apply`             |
| `dot_local/share/dots/`| Source for `dots-install` (package installs)        |
| `dot_config/`          | Source for `~/.config/` (nvim, tmux, ghostty, etc.) |
| `docs/cheatsheets/`    | Keybinding and alias quick references               |

`AGENTS.md` has the working rules for this repo (it is also loaded as `CLAUDE.md`). Per-tool notes
live in `dot_config/<tool>/AGENTS.md`, and `docs/ONEPASSWORD_SETUP.md` covers 1Password.

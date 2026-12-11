<!-- Managed by chezmoi. Edit `dot_config/herdr-app/AGENTS.local.md` in the chezmoi source, not this file. -->

# My Herdr setup

## Spaces

- One space per Jira ticket, named by its key (for example `ABC-123`).
- Extra spaces: `review`, `tooling`, `brain`, `side`.

## Agents

- Templates in `~/.config/herdr-core/templates/` (check with `hc templates`):
  `worker` (Sonnet), `reviewer` (Opus), `explorer` (Haiku).
- Default: use in-session subagents first. Start an hc terminal only when I ask
  (`hc run --bg --name <n> <template> "<task>"`, per `hc --skill`).

## Config is managed by chezmoi

- `dot_config/herdr-app/`: settings (seeded once by `create_settings.json.tmpl`), `themes/`,
  `keys.json`, the `reviews` mod, and a custom layout (another agent is adding the last two).
- `dot_config/herdr-core/`: `config.toml.tmpl` and `templates/`.
- Edit the chezmoi source (`~/.local/share/chezmoi`), then run `chezmoi apply`. Do not
  edit the files under `~/.config/` directly.

## Theme

- The Catppuccin themes in `themes/` match the Ghostty theme data in the chezmoi repo.

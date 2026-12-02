# Zed Agent Guide

> **Scope:** Zed editor configuration only. For package management, chezmoi workflow, and
> project-wide rules, see the root `AGENTS.md`.

## Layout

- `symlink_settings.json.tmpl` and `symlink_keymap.json.tmpl` make `~/.config/zed/settings.json`
  and `keymap.json` symlinks into this directory. The targets are the dot-prefixed files
  `.settings.json` and `.keymap.json`, which chezmoi ignores as targets.
- The dot-prefixed targets are ignored by chezmoi because source files starting with `.` are
  ignored (<https://www.chezmoi.io/reference/source-state-attributes/>).
- Edit `.settings.json` and `.keymap.json` directly, or change settings in Zed's UI. Whether UI
  edits write through the symlink into git is unverified (zed#48729,
  <https://github.com/zed-industries/zed/issues/48729>). Neither file can be a template, so
  theme and font are literal.
- Zed settings and keymap files accept JSONC (comments, trailing commas)
  (<https://zed.dev/docs/configuring-zed>). Confirmed only by the chezmoi `fromJsonc` parse here,
  not by a running Zed.
- Pane navigation: `ctrl-h/j/k/l` in `Editor && VimControl && vim_mode == normal` (a bare
  `Workspace` context loses to the editor's own bindings). Leaving docks needs no custom binding:
  Zed's default vim keymap already binds `ctrl-w h/j/k/l` to `workspace::ActivatePane*` in the
  context `VimControl && !menu || !Editor && !Terminal`, which covers the project and agent panels
  and leaves out the terminal, so ctrl-w there still deletes a word in the shell
  (<https://github.com/zed-industries/zed/blob/v1.29.2/assets/keymaps/vim.json>, lines 931-946). A
  custom `Dock` block was removed because it made ctrl-w a chord prefix inside the terminal. That
  reading of the keymap is not confirmed by pressing keys.
- Zed's global debug file is `~/Library/Application Support/Zed/debug.json`, not `~/.config/zed`
  (<https://zed.dev/docs/debugger>).

## Decisions

- Vim mode on, with LazyVim-style space-leader keys in `.keymap.json`.
- Ruby: format on save is off, RuboCop owns diagnostics (`ruby-lsp` diagnostics disabled).
  Format on demand with `space c f`.
- JS, TS, TSX: `format_on_save` is set to `"on"` in each language block, because Zed's default
  is `"off"` and `code_actions_on_format` runs only when a format runs
  (<https://raw.githubusercontent.com/zed-industries/zed/v1.29.2/assets/settings/default.json>,
  <https://zed.dev/docs/languages/javascript>). A save then runs ESLint `source.fixAll.eslint`,
  then the default Prettier, which reads each repo's `.prettierrc`.
- Biome: `lsp.biome.settings.require_config_file` is `true`, so Biome runs only in projects with a
  `biome.json`. The Biome docs give the default as `false`
  (<https://biomejs.dev/reference/zed/>), while Zed's page says the file is required in the
  workspace root (<https://zed.dev/docs/languages/biome>). Setting it explicitly settles it.
- Manual step, your decision: Zed has no global "Prettier only when the repo has a config" switch.
  The `prettier` setting has only `allowed`, `plugins`, and `parser`
  (<https://zed.dev/docs/reference/all-settings>), and `formatter` cannot branch on config files.
  In a Biome repo such as pointing-poker, which sets `lineWidth: 100`, Prettier would reformat on
  save at its default width of 80. To avoid that, create a local
  `~/source/pointing-poker/.zed/settings.json` (project settings merge over user settings,
  <https://biomejs.dev/reference/zed/>) and keep it out of the team repo by adding `.zed/` to that
  clone's `.git/info/exclude`:

  ```jsonc
  {
    "languages": {
      "TypeScript": {
        "formatter": { "language_server": { "name": "biome" } },
        "code_actions_on_format": {
          "source.fixAll.eslint": false,
          "source.fixAll.biome": true,
          "source.organizeImports.biome": true
        }
      }
      // repeat the same block for "TSX", "JavaScript", and "JSON"
    }
  }
  ```

  `source.fixAll.eslint: false` is there because pointing-poker has no ESLint config. This repo
  cannot manage files inside `~/source/pointing-poker`, so nothing here creates the file.
- Claude runs through ACP (`agent_servers.claude-acp`). The Claude Code CLI `/ide` does not
  support Zed (<https://zed.dev/docs/ai/external-agents>).

## Verification

- Action names were checked with `strings /Applications/Zed.app/Contents/MacOS/zed | grep -F`,
  which shows the name is in the binary, not that it is a registered action.
- Extension IDs were checked against `https://api.zed.dev/extensions?filter=<name>`.
- Unverified, needs a running Zed: that each key fires its action, that the Catppuccin theme
  names match the installed extension, and that edits through the symlink are not replaced
  (zed#48729 may need a reload after edits to a symlinked settings file).
- Check parse errors with `tail -50 ~/Library/Logs/Zed/Zed.log`.

## Tasks and debugging

- `tasks.json` (a plain managed file at `~/.config/zed/tasks.json`) and `debug.json` (source
  `Library/Application Support/Zed/debug.json`, applied to `~/Library/Application Support/Zed/`) are
  not symlinks, because Zed does not rewrite them. Global debug file location:
  <https://zed.dev/docs/debugger>.
- Both files hold comments, which Zed accepts as JSONC. Confirmed only by the chezmoi `fromJsonc`
  parse, not by a running Zed.
- `space t t` runs `editor::SpawnNearestTask`; `space t f` opens `task::Spawn`. Only the Docker RSpec
  task carries the `ruby-test` tag, so `space t t` picks it. Which task the nearest-task action
  picks is unverified at runtime. The host RSpec task runs from the task picker (`space t f`).
- Docker tasks use the compose service `console`, written literally. Zed documents `${VAR:default}`
  for task variables, not `${VAR:-default}` or arbitrary env vars (<https://zed.dev/docs/tasks>), so
  to use another service, edit the word `console`.
- Docker tasks run `docker compose exec` without `-T`. `docker compose exec` allocates a TTY by
  default, and `-T` disables it
  (<https://docs.docker.com/reference/cli/docker/compose/exec/>), so `binding.pry` should work.
  They set `use_new_terminal: true`, `reveal: always`, `hide: never`, so the terminal stays
  open. Unverified at runtime.
- RSpec in Docker works because `/src` is the repo root in the container, so
  `$ZED_RELATIVE_FILE` (relative to the worktree root) maps directly.
- `Attach to console container` runs `docker compose attach --sig-proxy=false console`.
  `--sig-proxy` proxies received signals to the process and defaults to true
  (<https://docs.docker.com/reference/cli/docker/compose/attach/>), so setting it to false should
  stop ctrl-c from reaching the process. Detaching on ctrl-c is unverified.
  Typing into pry over attach needs `stdin_open: true` and `tty: true` on the console service.
  That is a change in the console repo, not made here, and unverified at runtime. Without it,
  attach shows output but may not accept input.
- Jest and Vitest tasks (`-t "$ZED_SYMBOL"`) are unverified: `$ZED_SYMBOL` is the last breadcrumb
  symbol, which may not equal the full test name.
- `debug.json` has Ruby (`rdbg`, `script`), Node, and Chrome entries. Field names come from
  <https://zed.dev/docs/languages/ruby> and <https://zed.dev/docs/languages/javascript>. The Chrome
  entry uses `url`, which those pages do not show (they use `file`). The field is listed in the
  JS debug schema inside the Zed binary; its runtime behavior is unverified.
- Ruby attach (rdbg to `localhost:12345`) is intentionally not included. Zed's debugger page says
  attach is supported for Node only, and no Ruby attach fields are documented. Revisit once the
  console repo exposes rdbg (the `debug` gem is not in console's Gemfile; it uses pry-byebug), and
  verify the schema then.

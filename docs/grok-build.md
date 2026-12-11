# Grok Build (formerly Cursor) setup

Grok Build is a VS Code fork. Its CLI is `cursor` (`/opt/homebrew/bin/cursor`) and its user data
still lives in `~/Library/Application Support/Cursor/User` (source:
`/Applications/Grok Build.app/Contents/Resources/app/product.json`). The app is installed through
`.chezmoidata/applications.yaml`.

## Symlinked files

Both files are symlinks into this repo, so edits made in the app land in git.

| Live path (under `~/Library/Application Support/Cursor/User/`) | Source in repo |
|---|---|
| `settings.json` | `Library/Application Support/private_Cursor/User/.settings.json` |
| `keybindings.json` | `Library/Application Support/private_Cursor/User/.keybindings.json` |

- Each link is produced by a `symlink_<name>.json.tmpl` in the same directory. Its whole content is
  one line, `{{ .chezmoi.sourceDir }}/.../.<name>`. chezmoi ignores dot-prefixed source files as
  targets (<https://www.chezmoi.io/reference/source-state-attributes/>, from the `dot_` and
  ignored-file rules; unverified beyond that page).
- Symlinked files cannot be templates, so the theme (Catppuccin Latte and Mocha) and font (Dank Mono) are
  written literally.
- `.settings.json` is strict JSON on purpose (check with `python3 -m json.tool`), although VS Code
  accepts JSONC.
- Unverified: that the app writes through the symlink instead of replacing it on save. Change a setting
  in the UI and check `git diff`. If the link is replaced, switch to the `modify_` pattern
  (a chezmoi `modify_` script that merges only the managed keys into the live file).

## Languages

- Ruby: `[ruby]` has `editor.formatOnSave: false`, with `Shopify.ruby-lsp` as the formatter, so
  formatting is on demand. RuboCop diagnostics stay on.
- JS and TS: `source.fixAll.eslint` runs on save, and Prettier formats js, jsx, ts, tsx, and scss on save.
- Prettier: `prettier.requireConfig` is `true`, so Prettier formats only repos that have a Prettier config
  (<https://github.com/prettier/prettier-vscode#prettierrequireconfig>). Biome-only repos such as
  pointing-poker are left alone. Such a repo can set `biomejs.biome` as its formatter in its own
  `.vscode/settings.json`.
- Jest: `jest.runMode` is `on-demand`.
- These extensions are installed by a later step (the extension installer), not by this file. Settings for
  them are inert until then.

## Launch configs and console

User settings can hold a top-level `launch` block, which applies to every workspace
(<https://code.visualstudio.com/docs/debugtest/debugging-configuration>). Three configs are defined:

| Name | What it does |
|---|---|
| Attach rdbg (console in Docker) | `rdbg` attach to `localhost:12345`, with `localfsMap` of `/src:${workspaceFolder}` |
| Debug Jest (current file) | Node launch of `node_modules/.bin/jest --runInBand ${relativeFile}` |
| Attach Chrome (port 9222) | Chrome attach on port 9222 |

The console app runs in docker compose service `console` with the repo mounted at `/src`, and exposes
ports 3000 and 9222 (`~/source/console/docker-compose.yml:131-175`). `localfsMap` translates container
paths under `/src` to the host checkout, so breakpoints set on host files match the running code. The
`rdbg` attach fields come from <https://github.com/ruby/vscode-rdbg>.

`rdbg.useBundler` is `false` (its default is true; <https://github.com/ruby/vscode-rdbg>), because
console's gems are not on the host. Attach then needs the `debug` gem installed for the host Ruby,
which is not done here (unverified).

Unverified at runtime: the attach and launch configs have not been run. The rdbg attach also needs the
console setup below, because console uses `pry-byebug` and has no `debug` gem today
(`~/source/console/Gemfile:196`).

## Claude Code

The official Claude Code extension (`anthropic.claude-code`) is installed, so `/ide` in the Claude Code CLI
connects to this editor (<https://code.claude.com/docs/en/vs-code>). The `claudeCode.*` settings
keep the panel location, start in plan mode, and hide onboarding and the login prompt.

## Rails visual debugging (console repo, optional)

This is documentation only. It needs changes in `~/source/console`, a separate team repo, and nothing
there has been changed. Whether to do it is the owner's call.

1. Add the `debug` gem to the dev group in the Gemfile.
2. Add a compose override that runs
   `rdbg --open --host 0.0.0.0 --port 12345 --nonstop -c -- bin/rails server -b 0.0.0.0`
   and maps the port to `127.0.0.1:12345`.
3. Optionally add a `.devcontainer` so ruby-lsp and RuboCop run where the gems are. Console's gems are not
   installed on the host (`bundle check` fails), so host-side ruby-lsp and RuboCop do not work for console
   until the gems exist on the host or in a Dev Container.

`pry-byebug` and `debug` can coexist, but not in the same breakpoint.

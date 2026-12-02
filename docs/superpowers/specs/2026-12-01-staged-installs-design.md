# Design: `chezmoi apply` stages, `dots-install` installs

## Context (the why)

Today `chezmoi apply` installs and uninstalls software through 17 scripts in
`.chezmoiscripts/`. Two problems (stated by the user):

- **Apply is sometimes slow.**
- **Password prompts get in the way.** On the work laptop, sudo must be requested first
  (granted immediately, but it is a separate step). Apply hitting a sudo prompt before
  that request makes the process cumbersome. Example from December 1, 2026: the
  `grok-build-app` cask needed `sudo cp` into `/Applications` and failed inside apply
  (`~/.local/log/chezmoi-install.log`).

A third, found during research: `run_onchange_` scripts are marked done even when an
install fails (the cask script exits 0 after logging the failure), so failures are
never retried without `chezmoi state delete`.

**Outcome:** apply stays fast, never prompts for a password, validates the package data,
and ends by printing one command to finish the job.

## Goals / non-goals / anti-goals

- **Goals**
  - Apply writes files and validates; it does not install or uninstall the moved groups.
  - Apply ends with one ready-to-run command listing only the groups that have work:
    `▶ dots-install casks mise npm`, with a 🔑 note on groups that may need sudo.
  - The reminder reappears on every apply until the work is done (no "once per change").
  - Validation catches problems before install: unresolvable names, renamed packages,
    tombstones that resolve to an active package, duplicate entries.
- **Non-goals (this round)**
  - brew services, Raycast, machine setup, rustup, Claude Code install, shell-init cache
    stay in apply as they are.
  - No change to the `.chezmoidata/*.yaml` schema.
- **Anti-goals (a failure even if it "works")**
  - Apply gets noticeably slower because of the new checks.
  - The user has to remember function names or the install order.
  - Apply still uninstalls anything in a moved group.

## Approaches considered

1. **One function, groups as arguments; each group owns its list/check/install (picked).**
   `dots-install [group...]`. Each group is a private helper set with its package list
   baked in at render time. Apply's final script asks each group "anything to do?" and
   prints the command. One name, correct order always, each group's logic in one place.
2. **One function per group** (`dots-brew`, `dots-mise`, ...). Rejected by the user in
   favor of one entry point with group arguments.
3. **Package lists as separate state files + a status script.** Rejected: one group's
   logic ends up split across a data file, a check script, and a function.
4. **Keep `run_onchange_` scripts but only print.** Rejected: they print once per change,
   so a skipped reminder never comes back.

## Decided design

### Groups moved out of apply (order is fixed by the function)

| Order | Group | Replaces script | sudo note |
| --- | --- | --- | --- |
| 1 | `brew` (formulae) | `macos/run_onchange_before-01-install-brew-formulae.sh.tmpl` | no |
| 2 | `casks` | `macos/run_onchange_before-02-install-brew-casks.sh.tmpl` | 🔑 yes |
| 3 | `mise` | `mise/run_onchange_after_100-mise-install-packages.sh.tmpl` | no |
| 4 | `cargo`, `npm`, `pip`, `go`, `gem`, `bun` | `mise/run_onchange_after_110..160-*.sh.tmpl` | no |

Language groups need mise runtimes, so they run after `mise`.

### The user-facing function

- **File:** `dot_config/zsh/functions/dots-install.zsh.tmpl` (new topic file, per the
  repo's one-topic-per-file rule). Rendered by chezmoi so package lists come from the
  existing query templates (`.chezmoitemplates/queries/packages.tmpl`,
  `brew-formulae.tmpl`, `brew-casks.tmpl`, `removed-packages.tmpl`).
- `dots-install` with no args = every group with work. `dots-install casks npm` = just
  those, always run in the table's order.
- Per group: remove `install: false` entries, then install missing ones. Reuse the
  existing install/removal logic from each script (move it, don't rewrite it),
  including `uninstall_packages` from `.chezmoitemplates/utilities/uninstall.sh.tmpl`.
- Private helpers per group, prefixed `_dots_` (repo convention): `_dots_<group>_check`
  (exit 0 = nothing to do; prints a one-line summary otherwise) and
  `_dots_<group>_install`.
- `dots-install --check` prints what each group would do and installs nothing.
- **Sudo pause (for the work laptop):** before the first group that may need sudo, if
  `sudo -n true` fails, print "🔑 casks may need sudo. Request it now, then press Enter
  (s to skip casks)", then run `sudo -v` once so the whole run uses a single prompt. No
  restart needed after requesting privileges.
- **After installing anything, it re-runs `chezmoi apply`.** Reason: `dot_zshrc.tmpl`
  uses `lookPath` (zoxide, starship, fzf, mise, carapace...) at render time, so a tool
  installed after apply isn't wired into the shell until the next apply. Apply is fast
  now, so this is cheap, and it hides the second step.

### What apply does instead

- The moved scripts are deleted.
- New `run_after_990-dots-status.sh.tmpl` (plain `run_after_`, so it runs every apply):
  1. **Cheap validation** (no network, every apply): duplicate entries; a tombstone whose
     name is active for the same manager. Prints ⚠️ lines.
  2. **Per-group check**: calls the same `_dots_<group>_check` logic and collects groups
     with work. To share code with the function, the check/install helpers live in one
     rendered library file that both the zsh function and this bash script source
     (helpers must be bash- and zsh-compatible; builder decides the exact location under
     `~/.local/share/` or `~/.config/zsh/lib/`).
  3. **Prints the finish line** when any group has work, for example:

     ```text
     📦 Not installed yet: casks 🔑, mise, npm
        ▶ dots-install casks mise npm
     ```

     Prints `✅ All packages installed` otherwise.
- **Network validation** (does each name resolve; is it a renamed cask like
  `cursor` → `grok-build-app`; does a tombstone resolve to an active package's name)
  runs only for entries whose YAML changed since the last successful check, using a
  small cache of checked entries under `~/.local/state/dots/`. It runs inside
  `dots-install --check` and in the status script.

### Fresh Mac

`chezmoi init --apply` → status prints `dots-install` (all groups). The function exists
once the shell reloads, so the status line says `exec zsh` first when the function isn't
loaded in the current shell yet (the status script can't detect the parent shell; the
builder picks the wording, for example "open a new shell, then run ...").

## Calls made after review (Claude's calls; the user can override)

1. **Homebrew bootstrap and taps move into the `brew` group**, which runs first.
   Installing brew on a fresh Mac can need sudo, so it can't stay in apply. Taps install
   before formulae and casks. `brew` gets the 🔑 note only when brew itself is missing.
2. **Pending removals count as work.** Otherwise tombstones would never be applied.
   **Checks stay cheap:** one listing call per manager (`brew list --formula -1`,
   `brew list --cask -1`, `mise ls --missing`, `ls "$(npm root -g)"`, and so on),
   compared in-process against the lists rendered into the library. No per-package calls
   and no `brew bundle check` on apply. If a manager isn't installed yet, its group counts
   as having work.
3. **Scripts that stay in apply skip quietly** when a tool they need is missing (brew
   services, Raycast, shell-init cache entries). The shell-init cache may be stale until
   the re-apply that `dots-install` triggers. That's fine.
4. **The re-apply in `dots-install`** runs plain `chezmoi apply` only when something was
   installed or removed. It can't loop, because the status script never installs. It
   can't prompt, because apply no longer runs anything that needs sudo. If any group
   failed, the re-apply still runs for the groups that succeeded, `dots-install` exits
   non-zero, and the status line keeps listing the failed group.
5. **Errors are collected, not fatal.** One failed package doesn't abort its group, and a
   failed or skipped group (for example skipping casks at the sudo pause) doesn't stop
   the others. Skipped and failed groups stay in the status line on the next apply.
6. **Validation is rendered from Go templates at render time**, reusing the logic in
   `queries/removed-packages.tmpl` (name aliases `mise_name`, `install_command`,
   `mason_name`, and the rule that a tombstone may share a name with an active entry
   when their `installer` lists differ). No YAML parsing in bash.

## Left to the builder

- Exact library file location and how both shells source it.
- How the "changed since last check" cache is keyed (per-entry hash is fine).
- Output formatting details, reusing `.chezmoitemplates/utilities/logging.sh.tmpl`.

## Docs to update

- `AGENTS.md`: the summary list at the top, Package Installation Workflow, Package Uninstall Workflow (removal
  now happens in `dots-install`, not apply), Success Criteria, and the "failed removal is
  not retried" note (no longer true for moved groups).
- `README.md` daily commands, `docs/cheatsheets/shell-aliases.md`.

## Try it (what the user does after it's built)

1. Add a cask to `applications.yaml`, run `chezmoi apply` → nothing installs, no password
   prompt, last line is `▶ dots-install casks` with 🔑.
2. Request sudo, run `dots-install casks` → installs; next `chezmoi apply` prints ✅.
3. Add a `cursor` `install: false` tombstone next to active `grok-build-app` → apply
   warns about the clash.

## Verification

- `chezmoi apply --dry-run`, `lefthook run pre-commit`, shellcheck on rendered scripts.
- Time `chezmoi apply` before/after with no package changes (should drop).
- Run each "Try it" step above; run `dots-install --check`; run `dots-install npm`
  with node missing (should fail clearly, not silently).
- Confirm `chezmoi apply` never prompts for a password.

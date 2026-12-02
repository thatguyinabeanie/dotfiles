# Staged Installs (`dots-install`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** `chezmoi apply` stops installing brew, casks, mise, and language packages. It
validates the package data and ends by printing one `dots-install <groups>` command that
does the installs.

**Architecture:** A rendered bash program at `~/.local/share/dots/` holds one file per
group (package lists baked in at render time from `.chezmoitemplates/queries/*`). Each
group exposes `_dots_<group>_pending` and `_dots_<group>_install`. A thin zsh function
`dots-install` calls the program, and a `run_after_` script calls its `status` mode on
every apply. Logic is bash so the existing script code moves over unchanged, and it
doesn't need to be zsh-compatible.

**Tech Stack:** bash 3.2+ (macOS `/bin/bash`), zsh, chezmoi Go templates, Homebrew, mise.

**Spec:** `docs/superpowers/specs/2026-12-01-staged-installs-design.md`

## Global Constraints

- Apply never installs, uninstalls, or prompts for a password for the moved groups.
- Group order is fixed: `brew casks mise cargo npm pip go gem bun`.
- Status line format: `📦 Not installed yet: casks 🔑, mise, npm` then
  `▶ dots-install casks mise npm`; otherwise `✅ All packages installed`.
- 🔑 marks `casks` always, and `brew` only when `brew` itself is missing.
- Checks on apply: one listing call per manager. No per-package calls, no
  `brew bundle check`.
- Private helpers are prefixed `_dots_`. One topic per file (repo rule).
- Reuse the existing helpers: `.chezmoitemplates/utilities/logging.sh.tmpl`,
  `.chezmoitemplates/utilities/uninstall.sh.tmpl` (`uninstall_packages CHECK_FN REMOVE_FN NAME...`),
  `.chezmoitemplates/queries/{packages,brew-formulae,brew-casks,removed-packages}.tmpl`,
  `.chezmoitemplates/brew/ensure-brew.sh.tmpl`.
- **No commits without the user's explicit go-ahead** (repo `AGENTS.md`: "You MUST NOT
  commit changes on my behalf unless I explicitly tell you to"). Each task's last step
  stages its files and reports. The controller asks the user before committing.
- Test fixtures and source-dir copies go under `$TMPDIR`, never inside the chezmoi source
  tree: a nested `.chezmoidata` / `.chezmoitemplates` anywhere in the tree shadows the real
  ones.
- Before reporting a task done: `chezmoi apply --dry-run` succeeds and
  `lefthook run pre-commit` passes on the staged files.

## Review Focus

1. **A group's manager is not installed** (fresh Mac: no `brew`, no `node` for npm).
   Expected: `pending` reports work ("brew not installed") and never errors, and status still
   prints. Test: `test_pending_when_manager_missing` in Task 1 (generic) plus one case per
   group in Tasks 2–5.
2. **A name collision between a tombstone and an active entry** (the `cursor` →
   `grok-build-app` case). Expected: a ⚠️ warning on apply, no uninstall. Test:
   `test_tombstone_alias_warns` in Task 6.
3. **The user skips casks at the sudo pause.** Expected: other groups still run, the exit
   code is non-zero, and the next status still lists casks. Test: `test_skip_casks_continues`
   in Task 3.
4. **One package fails to install.** Expected: the rest of that group installs, the
   failure is reported by name, and the exit code is non-zero. Test:
   `test_partial_failure_reported` in Task 2.
5. **An unknown group name is passed** (`dots-install caskz`). Expected: an error that
   lists the valid groups, and nothing runs. Test: `test_unknown_group_rejected` in Task 1.

---

## File Structure

| Path (chezmoi source) | Renders to | Responsibility |
| --- | --- | --- |
| `dot_local/share/dots/executable_dots.sh.tmpl` | `~/.local/share/dots/dots.sh` | CLI: `install [groups]`, `check`, `status`. Group order, sudo pause, re-apply, exit codes |
| `dot_local/share/dots/common.sh.tmpl` | `…/common.sh` | Inlines logging and uninstall templates; `_dots_missing`, `_dots_have` helpers |
| `dot_local/share/dots/groups/brew.sh.tmpl` | `…/groups/brew.sh` | brew bootstrap, taps, formulae, removals, autoupdate |
| `dot_local/share/dots/groups/casks.sh.tmpl` | `…/groups/casks.sh` | casks + removals |
| `dot_local/share/dots/groups/mise.sh.tmpl` | `…/groups/mise.sh` | mise tools + removals |
| `dot_local/share/dots/groups/{cargo,npm,pip,go,gem,bun}.sh.tmpl` | `…/groups/<g>.sh` | one language manager each |
| `dot_local/share/dots/validate.sh.tmpl` | `…/validate.sh` | render-time warnings + cached network name checks |
| `dot_config/zsh/functions/dots-install.zsh` | `~/.config/zsh/functions/dots-install.zsh` | `dots-install() { bash "$HOME/.local/share/dots/dots.sh" install "$@"; }` |
| `.chezmoiscripts/run_after_990-dots-status.sh.tmpl` | (script) | `bash "$HOME/.local/share/dots/dots.sh" status` (exit 0 always) |
| `.scripts/tests/dots/` | not deployed (dot-dir) | test harness + tests |

Deleted: `.chezmoiscripts/macos/run_onchange_before-0{1,2}-*`,
`.chezmoiscripts/mise/run_onchange_after_1{00,10,20,30,40,50,60}-*`. Kept:
`mise/run_once_before-20-install-mise.sh.tmpl` (installs mise itself without sudo).

---

### Task 1: Skeleton, caller, and test harness (all groups stubbed)

Caller first: after this task, `chezmoi apply` prints the status line and `dots-install`
runs. Every group is a stub that reports "nothing to do."

**Files:**

- Create: `dot_local/share/dots/executable_dots.sh.tmpl`, `dot_local/share/dots/common.sh.tmpl`,
  `dot_local/share/dots/groups/<g>.sh.tmpl` for all 9 groups (stubs),
  `dot_config/zsh/functions/dots-install.zsh`, `.chezmoiscripts/run_after_990-dots-status.sh.tmpl`
- Create tests: `.scripts/tests/dots/run.zsh`, `.scripts/tests/dots/helpers.zsh`,
  `.scripts/tests/dots/test_cli.zsh`

**Interfaces:**

- Produces, per group file `groups/<g>.sh` (contract every later task fills in):
  - `_dots_<g>_pending` → prints one summary line (for example `3 to install, 1 to remove`) and
    returns 0 when there is work. Returns 1 and prints nothing when there isn't. Never
    exits the shell.
  - `_dots_<g>_install` → does removals and then installs. Returns 0 when everything
    succeeded and 1 otherwise. Sets `DOTS_CHANGED=1` when it installed or removed anything.
  - `_dots_<g>_needs_sudo` → returns 0 if the group may need sudo right now.
- Produces in `common.sh`: `_dots_missing WANTED_NAMES... -- INSTALLED_NAMES...` (prints
  the wanted names not installed, one per line), `_dots_have CMD` (wraps `command -v`),
  `DOTS_GROUPS=(brew casks mise cargo npm pip go gem bun)`.
- Produces in `dots.sh`:
  - `dots.sh install [group...]` → runs the named groups in `DOTS_GROUPS` order. With
    no names, it runs every group whose `pending` returns 0, and skips the rest.
    If `DOTS_CHANGED=1`, re-runs `chezmoi apply` at the end.
    Exit code 1 if any group failed or was skipped.
  - `dots.sh check` → prints each group's pending line and installs nothing.
  - `dots.sh status` → prints the Global Constraints status format and always exits 0.
- Test harness, `helpers.zsh`:
  - `dots_render` renders `dot_local/share/dots/**/*.tmpl` into `$TEST_HOME/.local/share/dots/`
    using `chezmoi execute-template < file`.
  - `fake_bin NAME 'BODY'` writes an executable shim to `$TEST_BIN`. Each test runs with
    `PATH=$TEST_BIN:/usr/bin:/bin` and `HOME=$TEST_HOME`, so no real package manager is touched.
  - `assert_contains HAYSTACK NEEDLE`, `assert_status EXPECTED`.
  - `run.zsh` runs every `test_*.zsh` file and exits non-zero on any failure.

- [ ] **Step 1: Write the failing tests** in `test_cli.zsh`
  - `test_status_all_clean`: with every group stubbed to clean, `dots.sh status` prints
    `✅ All packages installed` and exits 0.
  - `test_status_lists_pending_in_order`: override `_dots_npm_pending` and
    `_dots_casks_pending` to return 0 (via a `DOTS_TEST_OVERRIDES` file that `dots.sh`
    sources last when set). Output contains `📦 Not installed yet: casks 🔑, npm` and
    `▶ dots-install casks npm`.
  - `test_unknown_group_rejected`: `dots.sh install caskz` exits 2 and prints
    `Unknown group: caskz` plus `Valid groups: brew casks mise cargo npm pip go gem bun`.
  - `test_install_orders_groups`: the stubs echo their group name. `dots.sh install npm brew`
    prints `brew` before `npm`.
  - `test_install_no_args_only_pending`: only the npm stub is pending. `dots.sh install`
    runs npm and no other group.
  - `test_reapply_only_when_changed`: put a fake `chezmoi` on PATH that touches a marker file.
    With no change, no marker. With a stub that sets `DOTS_CHANGED=1`, the marker exists.
  - `test_pending_when_manager_missing`: the generic stub contract. `pending` never exits
    the calling shell (call it in a subshell and check that the next line still runs).
- [ ] **Step 2: Run** `zsh .scripts/tests/dots/run.zsh`. Expected: FAIL (files missing).
- [ ] **Step 3: Implement** the files above. The status script is
  `bash "$HOME/.local/share/dots/dots.sh" status || true`. When `_dots_brew_needs_sudo`
  is true because brew is missing (a fresh Mac), status adds the line
  `(new machine? open a new shell first so dots-install is defined)`.
- [ ] **Step 4: Run** the tests. Expected: PASS. Then `chezmoi apply --dry-run`. Expected: exit 0.
- [ ] **Step 5: Stage** the files and report to the controller (no commit; see Global Constraints).

### Task 2: `brew` group (bootstrap, taps, formulae)

**Files:**

- Modify: `dot_local/share/dots/groups/brew.sh.tmpl`
- Delete: `.chezmoiscripts/macos/run_onchange_before-01-install-brew-formulae.sh.tmpl`
- Test: `.scripts/tests/dots/test_brew.zsh`

**Interfaces:**

- Consumes: the group contract and `common.sh` helpers from Task 1.
- Move as-is from the deleted script: `install_brew_packages` (rename it to
  `_dots_brew_bundle`), the taps Brewfile built from `.homebrew_taps`, the formulae
  Brewfile built from `queries/brew-formulae.tmpl` data, the removal block, and the
  `brew autoupdate` block (including the `--sudo` flag when not `.WORK_ENVIRONMENT`).
  Wrap it all in `{{ if eq .chezmoi.os "darwin" }}`.
- `_dots_brew_pending`: if there's no `brew`, prints `brew not installed` and returns 0.
  Otherwise one `brew list --formula -1` call and one `brew tap` call, compared with
  `_dots_missing`, plus tombstones from `removed-packages.tmpl` (`brew`) that are still
  installed.
- `_dots_brew_needs_sudo`: true only when `brew` is missing.
- `_dots_brew_install`: runs `ensure-brew.sh.tmpl` when brew is missing, then taps, then
  removals, then formulae.

- [ ] **Step 1: Write the failing tests**
  - `test_brew_pending_counts`: a fake `brew` lists one of the rendered formulae as
    installed. The summary reports `N to install` where N = total − 1.
  - `test_brew_missing_needs_sudo`: no `brew` on PATH. `pending` prints `brew not installed`
    and `needs_sudo` returns 0.
  - `test_partial_failure_reported`: a fake `brew bundle install` exits 1 and fake `brew list X`
    succeeds for every formula but one. `install` returns 1 and the output names the
    failing formula with the `log_install_result fail` marker.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement**, then delete the old script.
- [ ] **Step 4: Run** the tests (PASS), then `chezmoi apply --dry-run` (exit 0) and
  `chezmoi apply`. Confirm on the real machine: no brew output during apply, and the
  status line shows the true state.
- [ ] **Step 5: Stage** and report.

### Task 3: `casks` group and the sudo pause

**Files:**

- Modify: `dot_local/share/dots/groups/casks.sh.tmpl`, `dot_local/share/dots/executable_dots.sh.tmpl`
- Delete: `.chezmoiscripts/macos/run_onchange_before-02-install-brew-casks.sh.tmpl`
- Test: `.scripts/tests/dots/test_casks.zsh`

**Interfaces:**

- Move as-is from the deleted script: the removal block, the Brewfile built for
  dev_tools, agents, and applications shared/personal/work (keep the
  `is_personal_environment` / `is_work_environment` gating from `env-helpers.sh.tmpl`),
  and the per-cask result loop.
- `_dots_casks_pending`: one `brew list --cask -1` call. If `brew` is missing, prints
  `brew not installed`.
- `_dots_casks_needs_sudo`: always 0.
- Sudo pause in `dots.sh install`, before the first selected group where `needs_sudo`
  is true and `sudo -n true` fails. Print exactly:
  `🔑 casks may need sudo. Request it now, then press Enter (s to skip casks)`
  (use the group name in place of `casks`). Read one line. `s` skips the group, marks it
  failed, and continues. Anything else runs `sudo -v` once. If `sudo -v` fails, the group
  is skipped and marked failed.
- Keep the sudo ticket alive while installs run: start a background `sudo -n -v`
  loop and kill it on exit (a `trap` in `dots.sh`).

- [ ] **Step 1: Write the failing tests**
  - `test_casks_pending_counts`: same shape as the brew test, using `--cask`.
  - `test_skip_casks_continues`: a fake `sudo` makes `-n true` fail. Feed `s` on stdin to
    `dots.sh install casks npm` (npm stub prints `npm ran`). Expected: output contains
    `npm ran`, the exit code is 1, and a following `dots.sh status` still lists `casks`.
  - `test_sudo_prompt_once`: a fake `sudo` logs each call. With `-n true` failing and Enter
    on stdin, `sudo -v` is called exactly once for `install brew casks` when both need sudo.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement**, then delete the old script.
- [ ] **Step 4: Run** the tests (PASS), then `chezmoi apply --dry-run` (exit 0).
- [ ] **Step 5: Stage** and report.

### Task 4: `mise` group

**Files:**

- Modify: `dot_local/share/dots/groups/mise.sh.tmpl`
- Delete: `.chezmoiscripts/mise/run_onchange_after_100-mise-install-packages.sh.tmpl`
- Test: `.scripts/tests/dots/test_mise.zsh`

**Interfaces:**

- Move as-is: the PATH fix for `~/.local/bin`, the removal block (`_mise_is_installed`,
  `_mise_remove`), and `mise install` plus the per-tool result loop.
- `_dots_mise_pending`: `mise ls --missing` (one call) plus tombstones from
  `removed-packages.tmpl` (`mise`) where `mise ls --installed NAME` is non-empty. Tombstones
  are few, so this is a bounded number of calls. If `mise` is missing, prints
  `mise not installed`.

- [ ] **Step 1: Write the failing tests**: `test_mise_pending_from_missing` (a fake
  `mise ls --missing` prints two tools, so the summary is `2 to install`) and
  `test_mise_missing_binary` (no mise, so `mise not installed`).
- [ ] **Step 2: Run**. Expected: FAIL. **Step 3: Implement**, then delete the old script.
- [ ] **Step 4: Run** the tests (PASS) and `chezmoi apply --dry-run`. **Step 5: Stage** and report.

### Task 5: Language groups (`cargo npm pip go gem bun`)

One pattern, six files. Each moves its old script's body as-is, including its
`_<m>_is_installed` / `_<m>_remove` helpers.

**Files:**

- Modify: `dot_local/share/dots/groups/{cargo,npm,pip,go,gem,bun}.sh.tmpl`
- Delete: `.chezmoiscripts/mise/run_onchange_after_1{10,20,30,40,50,60}-*.sh.tmpl`
- Test: `.scripts/tests/dots/test_lang.zsh`

**Interfaces:**

- Each `_dots_<m>_pending` makes one listing call. If the runtime is missing, it prints
  `<runtime> not installed (run after mise)` and returns 0:

  | Group | Runtime check | Listing call |
  | --- | --- | --- |
  | cargo | `cargo` | `cargo install --list` (lines not starting with a space) |
  | npm | `mise which node` | `ls "$(npm root -g)"` (scoped packages: `@scope/name`) |
  | pip | `mise which python` | `pip list --format=freeze` (names before `==`, lowercase) |
  | go | `go` | `ls "${GOBIN:-$(go env GOPATH)/bin}"`, compared to the binary name derived the way the old go script derives it |
  | gem | `gem` | `gem list --no-versions` |
  | bun | `bun` | `bun pm ls -g` |

- `_dots_<m>_install` is the old script's install body, returning 1 on any failed package.

- [ ] **Step 1: Write the failing tests**: one `test_<m>_pending_counts` per group (fake
  listing output with one package installed, then check the count) and
  `test_npm_waits_for_node` (no node, so `node not installed (run after mise)`).
- [ ] **Step 2: Run**. Expected: FAIL. **Step 3: Implement**, then delete the six old scripts.
- [ ] **Step 4: Run** the tests (PASS) and `chezmoi apply --dry-run`. **Step 5: Stage** and report.

### Task 6: Validation (render-time and cached network checks)

**Files:**

- Create: `dot_local/share/dots/validate.sh.tmpl`
- Modify: `dot_local/share/dots/executable_dots.sh.tmpl` (`status` and `check` call `_dots_validate`)
- Test: `.scripts/tests/dots/test_validate.zsh`

**Interfaces:**

- `_dots_validate_static`: its warning lines are computed **at render time** by Go
  templates and baked in as `echo` lines:
  - Duplicates: same `name` and an overlapping `installer` among active entries.
  - Tombstone clash: the same rule as `removed-packages.tmpl`'s loop guard, reported
    rather than silently dropped: `⚠️ <manager>: '<name>' is both install:false and active`.
- `_dots_validate_network`: for active and tombstoned names in `brew`, `brew_cask`, `npm`,
  and `mise` that are not in `~/.local/state/dots/resolved` (lines `<manager> <name>`):
  - brew/cask: `brew info --json=v2 [--cask] NAME`. Fails → `⚠️ <manager>: '<name>' not found`.
    If the returned token differs from NAME → `⚠️ cask '<name>' was renamed to '<token>'`.
    If NAME is a tombstone and the token is active → `⚠️ tombstone '<name>' resolves to
    active '<token>'; removing it would uninstall '<token>'`.
  - npm: `npm view NAME name`. mise: `mise registry NAME`.
  - Successful, warning-free names are appended to the cache. Warned names are not
    cached, so the warning repeats until it's fixed.
  - Skipped silently when the manager is not installed.
- Other managers (cargo, pip, go, gem, bun): no network check in this round (the spec
  scopes it to "entries that changed" and no cheap lookup exists for go module paths).

- [ ] **Step 1: Write the failing tests**
  - `test_tombstone_alias_warns`: a fake `brew info --json=v2 --cask cursor` returns token
    `grok-build-app`. With `cursor` rendered as a tombstone and `grok-build-app` active,
    the output contains `tombstone 'cursor' resolves to active 'grok-build-app'`.
  - `test_resolved_cache_skips_lookup`: pre-seed the cache with every rendered name. A
    fake `brew` that fails on `info` is never called (it logs its calls, so check the log
    is empty).
  - `test_static_duplicate_warns`: render with a temporary extra data file adding a
    duplicate active entry (use `chezmoi execute-template` against a copy of the source
    dir in `$TEST_HOME`). Expect the duplicate warning.
- [ ] **Step 2: Run**. Expected: FAIL. **Step 3: Implement**. **Step 4: Run** the tests (PASS).
- [ ] **Step 5: Stage** and report.

### Task 7: Scripts that stay in apply re-run after installs; docs

**Files:**

- Modify: `.chezmoiscripts/macos/run_onchange_after_920-configure-raycast.sh.tmpl` (add
  `# installed: {{ stat "/Applications/Raycast.app" | not | not }}` next to the hash, so
  the script re-runs once Raycast is installed)
- Modify: `.chezmoiscripts/macos/run_onchange_after_910-manage-brew-services.sh.tmpl` (add
  `# brew present: {{ lookPath "brew" | not | not }}` for the same reason; it already
  exits 0 without brew)
- Modify: `AGENTS.md` (summary item 2, Package Installation Workflow, Package Uninstall
  Workflow steps 5–6 and the "failed removal is not retried" note, Data Flow, Success
  Criteria), `README.md` daily commands, `docs/cheatsheets/shell-aliases.md` (add
  `dots-install`)

- [ ] **Step 1: Verify the re-run trigger**: `chezmoi execute-template '{{ stat "/nonexistent" | not | not }}'`
  prints `false`, and the same call with `/Applications` prints `true`. The rendered
  comment line, and therefore the script's hash, changes when the app appears.
- [ ] **Step 2: Update the docs.** In `AGENTS.md`, replace "Apply changes: `chezmoi apply`"
  with "apply, then run the `dots-install …` line it prints". Uninstall removal now happens
  in `dots-install`, and a failed removal is retried because status keeps listing the group.
- [ ] **Step 3:** `lefthook run pre-commit` (vale, markdownlint, shellcheck pass).
- [ ] **Step 4: End-to-end on the real machine** (the spec's "Try it"):
  1. `time chezmoi apply` with no package changes (record it, and compare with a run
     of `git stash`-ed old scripts if you want a baseline).
  2. Add a test cask, then `chezmoi apply` → no password prompt, last line
     `▶ dots-install casks` with 🔑.
  3. `dots-install casks` → sudo pause, install, re-apply prints ✅. Then set the test cask to
     `install: false` and confirm removal goes through `dots-install`.
  4. Temporarily add a `cursor` tombstone → apply warns. Revert.
- [ ] **Step 5: Stage** and report. The controller asks the user about committing.

### Task 8: Run groups in parallel

Groups run in two lanes at once. Homebrew holds a global lock, so `brew` and `casks`
stay sequential.

```text
Lane A:  brew -> casks
Lane B:  mise -> { cargo npm pip go gem bun } (concurrently)
```

**Files:**

- Modify: `dot_local/share/dots/executable_dots.sh.tmpl`
- Test: `.scripts/tests/dots/test_parallel.zsh`

**Interfaces:**

- `DOTS_LANE_A=(brew casks)`, `DOTS_LANE_B_FIRST=(mise)`, `DOTS_LANE_B_PARALLEL=(cargo npm pip go gem bun)`.
  The selected groups keep their lane positions, and unselected groups are skipped.
- **Sudo pause moves up front:** before any lane starts, prompt once for every
  selected group whose `needs_sudo` is true (same prompt text as Task 3, listing the
  groups). Skipped groups are removed from the run and marked failed.
- Each group runs in a background subshell with its stdout and stderr going to
  `~/.local/state/dots/logs/<group>.log`. As each group finishes, the parent prints
  `✓ <group>` or `✗ <group> (see ~/.local/state/dots/logs/<group>.log)`.
- `DOTS_CHANGED` can't cross subshells. Each group touches
  `~/.local/state/dots/changed/<group>` when it changes something, and the parent
  re-applies if any marker exists, then clears the markers.
- `dots.sh status` runs every group's `pending` concurrently (background jobs that write
  to temp files) and prints in `DOTS_GROUPS` order.
- `DOTS_SERIAL=1` forces the old sequential behavior (for debugging).

- [ ] **Step 1: Write the failing tests**
  - `test_lanes_run_concurrently`: the npm and casks stubs each `sleep 1` and then append
    their name to a file. `install casks npm` finishes in under 2 seconds wall-clock, and both
    names are present.
  - `test_lane_order_kept`: the brew and casks stubs append timestamps. brew finishes
    before casks starts. The mise stub finishes before any language stub starts.
  - `test_sudo_prompt_before_parallel`: the prompt text appears in output before any
    `✓` line.
  - `test_changed_marker_reapply`: an npm stub that touches the changed marker triggers the
    fake `chezmoi` (marker file present). With no markers, it doesn't.
  - `test_serial_mode`: with `DOTS_SERIAL=1`, `test_lanes_run_concurrently`'s timing is ≥ 2 seconds.
- [ ] **Step 2: Run**. Expected: FAIL. **Step 3: Implement** with bash `&` and `wait "$pid"`
  per group to collect exit codes. **Step 4: Run** all the tests (PASS), then time
  `chezmoi apply` against Task 7's recorded number.
- [ ] **Step 5: Stage** and report.

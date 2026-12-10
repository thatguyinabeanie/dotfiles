# Git Aliases

**Shell aliases for git**, defined in `.chezmoidata/aliases-git.yaml`.

## ⚡ Base

| Alias | Command |
|-------|---------|
| `g` | `git` |

## ➕ Add

| Alias | Command |
|-------|---------|
| `ga` | `git add` |
| `gaa` | `git add --all` |
| `gap` | `git add --patch` |
| `gau` | `git add --update` |

## 🌿 Branch

| Alias | Command |
|-------|---------|
| `gb` | `git branch` |
| `gba` | `git branch --all` |
| `gbd` | `git branch --delete` |
| `gbD` | `git branch --delete --force` |

## 💬 Commit

| Alias | Command |
|-------|---------|
| `gc` | `git commit` |
| `gcm` | `git commit --message` |
| `gca` | `git commit --amend` |
| `gcan` | `git commit --amend --no-edit` |
| `gcam` | `git commit -am` |
| `gcsm` | `git commit -S -m` (signed) |
| `gwip` | Stage all + commit `--wip--` (no verify) |

## 📦 Clone

| Alias | Command |
|-------|---------|
| `gcl` | `git clone` |
| `gclr` | `git clone --recurse-submodules` |

## 🔀 Checkout / Switch

| Alias | Command |
|-------|---------|
| `gco` | `git checkout` |
| `gcob` | `git checkout -b` |
| `gsw` | `git switch` |
| `gswc` | `git switch --create` |

## 🍒 Cherry-pick

| Alias | Command |
|-------|---------|
| `gcp` | `git cherry-pick` |
| `gcpa` | `git cherry-pick --abort` |
| `gcpc` | `git cherry-pick --continue` |

## 🔍 Diff

| Alias | Command |
|-------|---------|
| `gd` | `git diff` |
| `gds` | `git diff --staged` |
| `gdc` | `git diff --cached` |
| `gdw` | `git diff --word-diff` |

## 📡 Fetch

| Alias | Command |
|-------|---------|
| `gf` | `git fetch` |
| `gfa` | `git fetch --all --prune` |
| `gfo` | `git fetch origin` |

## 📜 Log

| Alias | Command |
|-------|---------|
| `gl` | `git log --oneline` |
| `gla` | `git log --oneline --all --graph` |
| `glog` | `git log --oneline --graph` |
| `gloga` | `git log --oneline --graph --all` |
| `glg` | Pretty graph log (hash · branch · message · time · author) |
| `glgp` | `git log --stat --patch` |

## 🔀 Merge

| Alias | Command |
|-------|---------|
| `gm` | `git merge` |
| `gma` | `git merge --abort` |
| `gmc` | `git merge --continue` |

## 🚀 Push

| Alias | Command |
|-------|---------|
| `gp` | `git push` |
| `gpf` | `git push --force-with-lease` |
| `gpff` | `git push --force` |
| `gpsup` | `git push --set-upstream origin HEAD` |

## ⬇️ Pull

| Alias | Command |
|-------|---------|
| `gpl` | `git pull` |
| `gplr` | `git pull --rebase` |
| `gplra` | `git pull --rebase --autostash` |

## 🌐 Remote

| Alias | Command |
|-------|---------|
| `gr` | `git remote` |
| `grv` | `git remote -v` |
| `gra` | `git remote add` |
| `grrm` | `git remote remove` |

## ♻️ Rebase

| Alias | Command |
|-------|---------|
| `grb` | `git rebase` |
| `grbc` | `git rebase --continue` |
| `grba` | `git rebase --abort` |
| `grbs` | `git rebase --skip` |
| `grbi` | `git rebase --interactive` |

## ↩️ Reset

| Alias | Command |
|-------|---------|
| `grs` | `git reset` |
| `grsh` | `git reset --hard` |
| `grss` | `git reset --soft` |
| `grhh` | `git reset HEAD --hard` |
| `groh` | `git reset origin/HEAD --hard` |

## 🔄 Restore

| Alias | Command |
|-------|---------|
| `grt` | `git restore` |
| `grts` | `git restore --staged` |

## ⏪ Revert

| Alias | Command |
|-------|---------|
| `grev` | `git revert` |
| `greva` | `git revert --abort` |
| `grevc` | `git revert --continue` |

## 🗄️ Stash

| Alias | Command |
|-------|---------|
| `gst` | `git stash` |
| `gsta` | `git stash push` |
| `gstaa` | `git stash apply` |
| `gstp` | `git stash pop` |
| `gstl` | `git stash list` |
| `gstd` | `git stash drop` |
| `gstc` | `git stash clear` |
| `gsts` | `git stash show --patch` |

## 📊 Status

| Alias | Command |
|-------|---------|
| `gs` | `git status` |
| `gss` | `git status --short` |
| `gsb` | `git status --short --branch` |

## 🔎 Show / Blame

| Alias | Command |
|-------|---------|
| `gsh` | `git show` |
| `gbl` | `git blame` |

## 🏷️ Tags

| Alias | Command |
|-------|---------|
| `gt` | `git tag` |
| `gta` | `git tag -a` |
| `gtd` | `git tag -d` |

## 🧹 Clean

| Alias | Command |
|-------|---------|
| `gclean` | `git clean -fd` |
| `gpristine` | Hard reset + `git clean -fdx` ⚠️ |

## 🧹 git-cleanup

Tidies up after PRs land: removes worktrees, prunes stale remote refs, deletes
branches whose remote branch is gone. Dry run unless you pass `-f`.

| Command | What it does |
|---------|--------------|
| `git-cleanup` | Show what would be removed. Deletes nothing |
| `git-cleanup -f` | Apply it |
| `git-cleanup -a` | Also branches merged by ancestry (true merges, not squashes) |
| `git-cleanup -w` | Also prune stale worktree metadata |
| `git-cleanup -W` | Also remove **all** linked worktrees. Implies `-w` |
| `git-cleanup -f -a -W` | Everything, for real. Flags combine |

Notes:

- Every run does a `git fetch --all --prune` first, because that is what makes a
  deleted upstream show up as gone. Even the dry run therefore refreshes your
  remote-tracking refs. No branch, worktree or commit is touched without `-f`.
- Worktrees are removed before branches, so a branch held by a worktree gets
  deleted in the same run.
- A worktree with uncommitted changes is reported `SKIPPED` and left alone. It
  tells you the `git worktree remove --force` command if you want it gone.
- The worktree you are standing in, and the main worktree, are never removed.
- Deleted a branch you wanted? `git reflog | grep <branch>` then
  `git branch <branch> <sha>`.

## 🌲 Worktree

| Alias | Command |
|-------|---------|
| `gwt` | `git worktree` |
| `gwtl` | `git worktree list` |
| `gwtlv` | `git worktree list --verbose` |
| `gwts` | `git worktree add` under `.claude/worktrees/` (or `.worktrees/` if no `.claude/` dir), auto-adds it to `.gitignore`, runs `mise trust` + symlinks `.env*` if present, then `cd`s in. Accepts real `git worktree add` flags (`-b`, `-B`, `-f`, `--detach`, etc.). Always anchored at the main checkout, even when run from inside another worktree. Fetches the branch from origin first, so remote-only branches work |
| `ccr <branch>` or `ccr <pr-url>` `[effort]` `[notes]` | Claude code review: open or create the PR branch's worktree (a GitHub PR URL works from any directory and clones the repo into `~/source/` if missing), run `/code-review` at effort low, medium, high, xhigh, or max (default medium), and post findings as one pending GitHub review you submit yourself in the browser. Notes are extra instructions added to the prompt |
| `cct <ticket-url\|key\|number>` `[notes]` | Claude ticket start: gather context on a Jira ticket (status, linked PRs and local branches, work-brain notes, summaries of past Claude sessions about it), then do your notes if given or wait for direction. A bare number needs `JIRA_DEFAULT_PROJECT` in `brains.conf`. Read-only: it does not change the ticket or post anything |
| `ccrt <ticket-url\|key\|number>` `[effort]` `[notes]` | Claude review triage: read a Jira ticket and GitHub, decide which of its open PRs need your review (you are a requested reviewer, or you reviewed before and there are newer commits), and start one `ccr` review per PR in its own window of the `review` tmux session. Effort low, medium, high, xhigh, or max (default medium). A bare number needs `JIRA_DEFAULT_PROJECT` in `brains.conf`. Notes are extra instructions for the triage only, not passed to the per-PR reviews. Read-only apart from starting reviews: it does not change the ticket or post anything |
| `gwtab` | `git worktree add -b BRANCH PATH` (create + checkout) |
| `gwtrm` | `git worktree remove PATH` |
| `gwtmv` | `git worktree move PATH NEW-PATH` |
| `gwtpr` | `git worktree prune` (clean up stale metadata) |

**Raycast: "Start Claude"** (`~/.local/share/raycast-scripts/start-claude.sh`)

- Give it a PR URL or a Jira ticket (URL, key, or a bare number when `JIRA_DEFAULT_PROJECT` is set in
  `~/.config/assistant/brains.conf`), optionally pick a mode, and optionally add notes for Claude.
  The notes go to the end of the prompt.
- Modes:

| Mode | PR URL | Jira ticket |
|------|--------|-------------|
| Auto (default) | Review at medium effort | Work |
| Work | Error: needs a ticket | `cct` in a tmux session named after the ticket key (for example `ABC-123`), created if missing |
| Review low, medium, high, xhigh, max | `ccr` in a window `<repo>-<n>` of the `review` tmux session | `ccrt` triage in a window named after the key in the `review` session; it starts one review window per PR that needs your review, without switching your screen |

- If the window is already open, Raycast switches to it. Work mode with no notes switches to the
  session's most recent `claude` window. Work mode with notes opens a new one (`claude-2`,
  `claude-3`, ...).
- Set `START_CLAUDE_NO_FOCUS=1` to report an open window instead of switching to it (the `ccrt`
  agent does this).
- One-time setup: Raycast → Settings → Extensions → Script Commands → Add Script Directory →
  `~/.local/share/raycast-scripts`.

## 🐙 GitHub CLI

| Alias | Command |
|-------|---------|
| `ghpr` | `gh pr list` |
| `ghprc` | `gh pr create` |
| `ghprv` | `gh pr view` |
| `ghprco` | `gh pr checkout` |
| `ghprm` | `gh pr merge` |
| `ghprd` | `gh pr diff` |
| `ghi` | `gh issue list` |
| `ghic` | `gh issue create` |
| `ghiv` | `gh issue view` |
| `ghr` | `gh repo view --web` |
| `ghrc` | `gh repo clone` |
| `ghrf` | `gh repo fork` |
| `ghs` | `gh status` |
| `ghw` | `gh workflow list` |
| `ghwr` | `gh workflow run` |
| `ghrl` | `gh release list` |

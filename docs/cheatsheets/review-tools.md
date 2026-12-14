# Review and Slack Helper Tools

**Quick reference** for the GitHub review helpers and the Slack self-DM tool. The scripts are in `dot_local/bin/`
and installed to `~/.local/bin/`. Each has full usage in its header comment. All GitHub calls are read-only.

## pr-inbox

| Command | What it shows |
|---------|---------------|
| `pr-inbox pending` | Your unsubmitted (pending) reviews |
| `pr-inbox mine` | Your open PRs: ready to merge, waiting on you, waiting on reviewers |
| `pr-inbox to-review` | Others' PRs that need your review (requested, or new commits since you reviewed) |
| `pr-inbox pending-watch add <url>` | Remember a PR so its pending review is found (`ccr` does this for you) |

Add `--json` for machine output. Set `PR_INBOX_OWNER` to limit the searches to one org or user.
GitHub search cannot see a pending review on someone else's PR, which is why the watch file exists.

## slack-self-dm

| Command | What it does |
|---------|--------------|
| `slack-self-dm "text"` | DM the text to yourself, once, through one small headless Claude call |
| `slack-self-dm --dry-run "text"` | Print the message and the command, call nothing |

Needs `MB_SLACK_USER_ID` in `~/.config/morning-brief/env`. A guard hook blocks any other Slack target.

## sweep-digest (work Mac)

| Command | What it does |
|---------|--------------|
| `sweep-digest --dry-run --now` | Gather the local data and print the prompt and claude command; no model call, nothing sent |
| `sweep-digest --dry-run --now --first-of-day` | Same, for the start-of-day edition (replaces the old morning brief) |
| `sweep-digest --send` | One guarded Haiku call that reads Slack and email and DMs you the sweep |
| `morning-brief --data-only` | Print the brief's local data blocks (sprint, availability, PR lists, yesterday); no model call |

launchd runs `sweep-digest --send` on weekdays at 08:00 through 17:00 (hourly). The first successful run of the day is the
start-of-day edition.

If GitHub rate-limits a run (decided December 14, 2026),
the DM still goes out with a warning line and the GitHub parts marked
unavailable. After the send, the run waits for the reset plus 30 seconds (never past the next :00 minus 4 minutes), re-checks
GitHub, and sends a second short DM with the PR updates. If the reset is too late or GitHub is still limited, the next hourly
DM says "GitHub is back" (state file: `~/.local/state/assistant/sweep-hourly/github-pending`).

Pause it with `~/.local/state/assistant/claude-paused`, `autonomy-off`, or `vacation`.

## tech-radar (work Mac)

| Command | What it does |
|---------|--------------|
| `/tech-radar` | In Claude Code: check every item on the radar note, then commit and push it |
| `/tech-radar <item>` | Check one item |
| `/tech-radar add <topic>` | Add an item (Claude asks what "ready" means) |
| `tech-radar run --dry-run` | Print the Claude command and git steps; with `TR_OUTPUT_FILE=<fake output>` also the parsed NEWS and DM |
| `tech-radar run` | One scheduled-style check now (headless Claude, commit, DM only on news) |

launchd runs `tech-radar run` Mondays at 08:30 through `job-catchup`. It DMs you only when something changed. The
note is `ai-agents/Tech Radar.md` in the work brain. Settings live under `tech_radar` in `.chezmoidata/automations.yaml`.

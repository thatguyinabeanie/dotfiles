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

## pending-review-watch (work Mac)

| Command | What it does |
|---------|--------------|
| `pending-review-watch status` | Window, last DM, ignored list, pending count |
| `pending-review-watch tick --dry-run` | Print the DM it would send now |
| `pending-review-watch ignore <url>` | Stop the nudges for one pending review |
| `pending-review-watch unignore <url>` | Resume them |

launchd runs `tick` every 5 minutes. Settings live under `pending_review_watch` in `.chezmoidata/automations.yaml`.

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

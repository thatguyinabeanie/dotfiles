### Digest PRs and Jira

**You own a read-only, sourced overview of the user's open pull requests, reviews, and tickets, written to a file in the
work brain.**

1. Confirm the scope: which repos, which Jira project or JQL, and whether to include things the user is reviewing. Pick
   an output file under the work brain, since work content must not go to the personal vault.
2. List PRs authored by the user:
   `gh search prs --author @me --state open --json repository,number,title,isDraft,updatedAt,url`. The flags were not
   re-run when the runbook was written, so confirm them with `gh search prs --help` before reuse.
3. List PRs awaiting the user's review:
   `gh search prs --review-requested @me --state open --json repository,number,title,updatedAt,url`. skip: the scope
   excludes things the user is reviewing.
4. For each PR, read it:
   `gh pr view <n> --repo <owner/repo> --json title,body,headRefName,statusCheckRollup,reviewDecision`.
5. Find the Jira key in this order: branch name, PR title, PR description. Then read the ticket with the Atlassian MCP
   (`getJiraIssue`). If the MCP is down, fall back to `acli` after `command -v acli`, then ask before using Chrome, and
   say which path you used and why. skip: no Jira key appears in the branch name, PR title, or PR description, and the
   row says so.
6. Write one row per item: status, next step, source link, and `as of MM/DD/YYYY`. Mark anything not confirmed as
   `(unverified)`.
7. For cross-repo behavior (a frontend call into a backend endpoint), read the other repo's code before stating it, and
   cite `repo/path:line`. skip: no row states cross-repo behavior.
8. Do not comment, review, or post anything from this playbook. It is read-only.
9. Proof. Run each check and state the result. (a) Every row has a URL or `repo/path:line` and an as-of date, and
   `grep -cE 'as of [0-9]{2}/[0-9]{2}/[0-9]{4}' <file>` is at least the row count. (b) The PR count matches the search:
   compare `gh search prs ... | jq length` with the rows written. (c) CI status in the digest was read from
   `statusCheckRollup` just now, not remembered. (d) Rows with no source are labeled `(unverified)`.

**Reply:** the output file path, row counts for authored and review-requested PRs against the `jq length` numbers, the
grep count of as-of dates, which Jira path was used, and every `(unverified)` row.

Source runbook: /Users/gmendoza/.local/share/obsidian/03-areas/assistant/runbooks/Digest PRs and Jira.md
(as of December 5, 2026)

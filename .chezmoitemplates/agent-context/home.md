## Home Machine Rules

- This is the personal home Mac (not a work machine). Never write or copy work content here.
- Automations run locally on this Mac via chezmoi-managed `launchd` jobs (this laptop stays on);
  do not use cloud agent schedulers.
- Personal reminders belong in Apple Reminders rather than work tools.
- Keep personal-repo PRs and reviews lightweight (no Jira tickets or org Owner Review steps).

## Home differences from "pstack Precedence" (home machines only)

Decided December 6, 2026, trimmed December 22, 2026: reply style and non-draft PRs are now the
general rule in the pstack Precedence section, so they left this list, and so did questions on
reversible work and code comments. In the two areas below, home differs from the general rules.
This section overrides the rules named in each item, including the same rules repeated in skills
or agent rule files. Everything else in "pstack Precedence" still applies.

1. **Tests** (overrides "Local: lint and typecheck only" and the local test wording in the "Done means CI is
   green" section): run your own tests locally on this Mac. That rule exists only because work
   test suites are slow.
2. **Posting and messaging** (overrides the "ask me before posting" carve-out in "pstack
   Precedence"): pstack-style "proceed" for routine project posting (for example PR descriptions
   and comments on my own repos). Messages, emails or posts to other people still get a
   confirmation first. The reminders and calendar rule also stays: ask first for calendar events,
   anything involving other people, and anything sensitive (brain
   `assistant/Reminders and Automation Design.md`).

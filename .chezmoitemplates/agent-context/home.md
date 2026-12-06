## Home Machine Rules

- This is the personal home Mac (not a work machine). Never write or copy work content here.
- Automations run locally on this Mac via chezmoi-managed `launchd` jobs (this laptop stays on);
  do not use cloud agent schedulers.
- Personal reminders belong in Apple Reminders rather than work tools.
- Keep personal-repo PRs and reviews lightweight (no Jira tickets or org Owner Review steps).

## pstack defaults win here (home machines only)

Decided 12/06/2026. In the six areas below, pstack (`poteto-mode`) wins. This section overrides the
older rules named in each item, including the same rules repeated in skills or agent rule files.
Everything else in "pstack Precedence" still applies.

1. **Questions** (overrides "pstack Precedence" on Autonomy and `worker.md` questions): do not stop
   to ask on reversible work. Irreversible or destructive actions still pause. The reminders and
   calendar rule stays: ask first for calendar events, anything involving other people, and anything
   sensitive (brain `03-areas/assistant/Reminders and Automation Design.md`).
2. **Reply and prose style** (overrides "pstack Precedence" on reply style): write short declarative
   sentences, with no long dashes and no colon as a connector. Keep my lists, headings and emoji.
3. **Pull requests** (overrides the draft PR bullet in "Push early so CI starts" and the "draft-PR
   rules" in the dotfiles section): never open a pull request as a draft.
4. **Tests** (overrides "Local: lint and typecheck only" and the local test wording in the "Done means CI is
   green" section): run your own tests locally on this Mac. That rule exists only because work
   test suites are slow.
5. **Code comments** (overrides the "Comment code" bullet in "Information Delivery"): when unsure
   about a comment, delete it.
6. **Posting and messaging** (overrides "Never post, message, comment" in "pstack Precedence"):
   pstack-style "proceed" for routine project posting (for example PR descriptions and comments on
   my own repos). Messages, emails or posts to other people still get a confirmation first.

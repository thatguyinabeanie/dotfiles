## Work Task Skills

- Drafting, creating, editing, commenting on, or transitioning a Jira ticket: `jira-tickets`
- Planning or restructuring a set of Jira tickets for a feature or epic: `jira-epic-breakdown`
- Checking or troubleshooting CircleCI builds: `git-workflow`

## Jira Tickets for Features

The goal: each ticket becomes one small, focused PR that a human reviewer can read, digest, and
understand in one pass.

- Before drafting a ticket for a feature, read all the code the feature touches and work out
  the full changeset it needs: every file, module, migration, config, test, and doc change.
- If that changeset would make a PR too large to review comfortably, propose splitting it into
  a series of smaller tickets instead of one big ticket. Each ticket covers one coherent set of
  changes, so its PR has a single clear purpose.
- Mark which tickets depend on others and which can be done in parallel, and order them so
  parallel work is easy to pick up.
- Show me the proposed breakdown before creating any tickets.

### Every completed ticket must be owner reviewable

**What owner review is.** Owner Review is a column in our Jira workflow. After a ticket's code
merges and deploys, the ticket moves there. Our product manager, or another teammate, then reviews
the work from a product ownership perspective, not a code perspective: they open the UI (or call
the API or MCP tool), check that the feature was built, and check that it behaves as expected.
They do not read the code or the tests. A ticket whose code is merged, deployed, and tested, but
that nothing a user can reach calls, cannot pass owner review.

When a ticket's last PR deploys, there must be something the reviewer can run. Individual PRs
within a ticket don't need to be owner reviewable on their own.

- **Build the caller first.** Order tickets outside-in: an early ticket adds the code path a user
  can trigger (endpoint, tool, UI action) that calls the new logic, with that logic stubbed (for
  example a check that always returns "allowed"). Later tickets fill in the real logic, and each
  one changes what a reviewer sees through that code path.
- Never plan a ticket whose new code only tests call once it's done. If logic must come before its
  caller, the same ticket wires in a minimal caller.
- For each ticket, write down how an owner reviewer exercises it after deploy: where to click or
  what to call, and what they should see. If you can't, reorder or regroup the tickets.
- If a feature flag gates the code path, say how the reviewer gets the flag turned on for
  themselves, so the flag doesn't block review.
- **Bake this into every spec and plan file**, whichever skill or playbook writes it (pstack's feature or
  multi-phase-plan playbook, stack-driven-dev, or by hand). This rule overrides those skills' templates:
  - **Spec:** an "Owner review" section. Open it with a short explanation of what owner review is
    (from the paragraph above), since spec readers may not know our Jira workflow. Then list each
    ticket, the user-facing code path it adds or changes, and what an owner reviewer does and
    sees after it deploys.
  - **Plan:** order the tasks caller-first. Each ticket's last task ends with an "Owner review"
    step (where to click or what to call, expected result, flag setup), and the plan's
    ticket and PR breakdown table has an "Owner review" column.
  - Before calling a spec or plan done, check every ticket against this rule. If a ticket fails,
    reorder or regroup the tickets before writing any code.

Why: on an earlier feature, a SQL checker shipped across three PRs with nothing calling it, so it
merged and deployed but could not be owner reviewed until a later ticket wired it in.

## Finishing a Feature

When you implemented a feature or any PR I author (not when reviewing someone else's work), it is
not complete until these steps are done, in order. Decided December 17, 2026; steps 2-3 changed
December 22, 2026 to follow pstack:

1. **Open a PR.** Push the branch and open a pull request with the changes, ready for review
   (load `git-workflow` and `github-prs`). This rule counts as my go-ahead to push and open the
   PR, unless the repo's own instructions forbid committing without asking; then ask me first.
2. **The lead reviews the diff.** The lead agent reviews every subagent's diff itself and writes
   its own summary (pstack `SKILL.md:100`), against the Jira ticket and the Code Review rules
   below, with file and line for each finding.
3. **Interrogate when contested or risky.** Run `/pstack:interrogate` when the design is contested
   (pstack `playbooks/feature.md:16`) or the change is risky (my addition: security, data, auth,
   migrations, wide blast radius). Its reviewers do not post anything.
4. **Triage the findings, with an opinion on each.** Sort every finding into one of these:
   - **Fix now:** every real bug, plus anything small that is in the ticket's scope. A fix
     subagent does it on the PR branch, and the lead reviews the fix diff.
   - **Follow-up PR:** in scope for the ticket but not needed for this PR to be correct.
   - **Follow-up Jira ticket:** its own separate scope. Draft the ticket; don't create it
     without my yes.
   - **Skip:** not worth doing, with a one-line reason.
   Keep scope creep to a minimum. Weigh whether the code is behind a feature flag (a flag-gated
   path that no user reaches yet can take a follow-up more easily than a live one). I make the
   final call, so surface the triage with your recommendation; fixing real bugs does not wait.
5. **Only then ask for review.** Never request a human or Copilot review on a PR I author until
   the lead review (and interrogate, when it ran) is done and its real bugs are fixed.
6. **Report back.** Give me the PR link, whether interrogate ran and why, what was fixed, and the
   triage table for the rest (finding, recommendation, why). Post findings to GitHub only if I
   ask; then batch them into one pending review per the `github-prs` skill.

## Reviewer Requests at Work

Decided December 23, 2026.

- Only ever request a review from the Team Onyx group (`civisanalytics/team-onyx-reviewers`) or
  from Copilot. Never request a specific person unless I name them.
- The group assigns people round-robin, so GitHub may show a person in place of the group.
- When I ask for a re-review, the people who already reviewed that PR count as named.

## Code Review

- These rules also apply to the lead review and any interrogate reviewers in Finishing a Feature.
- Before reviewing a PR, read its Jira ticket to learn what the change is meant to do. Look for
  the ticket key in this order, and check every place before deciding there is none:
  1. the branch name
  2. the PR title (`gh pr view --json title`)
  3. the PR description (`gh pr view --json body`)

  A branch without a key does not mean the PR has no ticket. Only when none of the three has a
  key, ask me for the intent instead of guessing it from the diff.
- Judge findings against that intent. Flag it when the PR misses part of the ticket or goes
  beyond its scope.
- Group findings into these categories, most important first. Skip empty categories:
  - 🎯 **Blocks the ticket's intent**: bugs or gaps that stop the PR from doing what the ticket asks
  - 🐛 **Other bugs or risks**: real problems not tied to the ticket (security, data loss, regressions)
  - ✨ **Nice to have**: improvements worth making, but not required to merge
  - 🧹 **Nitpicks**: style, naming, small readability tweaks
  - ❓ **Questions**: things I need to clarify with the author before judging

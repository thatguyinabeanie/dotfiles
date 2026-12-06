---
name: jira-epic-breakdown
description: Use when planning the set of Jira tickets for a feature or epic, splitting work into tickets or PRs, ordering tickets or their blocker links, or restructuring an existing epic's tickets (for example "optimize for parallel work," "these tickets are a chain," "regroup these tickets," or "what order should these go in").
---

# Jira Epic Breakdown

How to shape a set of tickets so several people can work at once, and every ticket ends with
something an owner reviewer can try. For writing each ticket's text, use `jira-tickets`.

## Owner review

Owner Review is a column in our Jira workflow. After a ticket's code merges and deploys, the
ticket moves there. The product manager, or another teammate, opens the UI (or calls the API or
MCP tool), checks that the feature was built, and checks that it behaves as expected. They don't
read code or tests. A ticket whose code is merged, deployed and tested, but that nothing a user can
reach calls, can't pass owner review.

Individual PRs inside a ticket don't need to be reviewable; the ticket's last PR does.

Why: in an earlier feature (PROJ-101), the SQL checker shipped across three PRs with
nothing calling it, so it merged and deployed but couldn't be owner reviewed until PROJ-102
wired it in.

## Step 1: Read before shaping

- Read every ticket in scope in full: description, acceptance criteria, comments, links, story
  points, sprint.
- Read all the code the feature touches on `origin/main`: every file, module, migration, config,
  test, and doc change it needs. Cite `path:line` and the SHA. Call out anything the work needs
  that doesn't exist yet (a "new mechanism"); those make a ticket bigger than its title suggests.
- If you can't read the code, say which pointers are unverified.

## Step 2: Shape the tickets

The goal is parallelism: as many teammates as possible working at once, as early as possible.
Judge every choice by how soon it lets more people start. The number of tickets doesn't matter.

The shape is: **one caller ticket first, then parallel lanes.**

1. **Find the bottleneck.** Trace the blocker graph and find the longest chain. Anything on it
   that other work only waits for because it defines a shape (a route, a response, a table name,
   a flag) is a contract, and contracts go first.
2. **Caller ticket.** The first ticket adds the code path a user can trigger (endpoint, MCP tool,
   UI action), with the logic behind it stubbed (empty response, a hardcoded sample, a check that
   always allows). It fixes the contract (routes, response shape, flag) that every later ticket
   builds on. Keep it small, since everyone waits on it.
3. **Lanes.** Every later ticket replaces a stub or adds to the contract, so each one changes what
   a reviewer sees through the caller. Group work into lanes that touch different files or repos,
   so teammates don't collide. Where two lanes must edit the same file, say so in both tickets.
4. **Unchain.** A ticket blocked only because it was written after another, not because it needs
   that ticket's code, loses the link. A ticket whose code only tests would call (a model, a
   table, a checker) moves into the ticket that first calls it, so it doesn't sit on the chain.
   Never plan a ticket that can't pass owner review.
5. **Who starts when.** For each ticket, say whether it can start now, after the caller ticket, or
   later, and what it waits on.
6. **Size.** Each ticket's PR should be small enough for a reviewer to read in one pass. If one
   isn't, split it into PRs under the ticket.
7. **Feature flags.** Say which ticket declares the flag (the caller ticket) and how a reviewer
   gets it turned on for themselves. The flag-removal ticket is blocked by every ticket whose code
   the flag gates.

For each ticket, write down how an owner reviewer exercises it after deploy: where to click or
what to call, and what they should see. If you can't, reorder or regroup.

## Step 3: Show the proposal before touching Jira

Present, in this order:

1. **Now** (only when tickets already exist): the current blocker graph as a small text diagram,
   with the bottleneck named and how many people can work at once.
2. **After:** the proposed graph, with lanes marked and how many people can work at once after the
   caller ticket.
3. **Table:** ticket key (reused or new), title, what it absorbs or loses, blocked by, when it can
   start, owner review.
4. **Jira changes:** every edit, close, link add or removal, and field change, as a list.

Wait for the user's OK. Ask scope questions one at a time.

## Step 4: Bookkeeping when restructuring an existing epic

- **Reuse keys.** Rewrite an existing ticket rather than creating a new one when its old scope
  is part of the new one. Ask before creating any new ticket.
- **Merged tickets:** close as Won't Do with a comment naming the ticket that absorbed it. Move its
  useful details (open questions, technical notes) into that ticket.
- **Links:** remove links the new order reverses or makes redundant, and add the new blockers.
  Never leave a cycle (A blocks B and B blocks A).
- **Story points:** leave them as they are. Don't set or estimate points.
- **Comments:** on each changed ticket, one short comment saying what changed and why.
- **Epic:** update its child list, decisions (with dates), and open questions.
- **Decisions that reverse an earlier one:** name the earlier decision and its date in the ticket.
- **Sprints:** don't move sprints as part of a restructure unless asked. When you do, read both the
  board's sprint list and each issue's Sprint field afterward; they can disagree.
- **Blockers already deployed** (for example in "Hold For Internal Release"): they still count as
  open in Jira. Mention it; don't change another ticket's status unasked.

## Specs and plans

This overrides other skills' templates (pstack playbooks such as feature or multi-phase-plan, stack-driven-dev, or by hand):

- **Spec:** an "Owner review" section. Open it with a short explanation of owner review (from
  above), then list each ticket, the user-facing code path it adds or changes, and what an owner
  reviewer does and sees after it deploys.
- **Plan:** order tasks caller-first. Each ticket's last task ends with an "Owner review" step
  (where to click or what to call, expected result, flag setup), and the ticket and PR breakdown
  table has an "Owner review" column.
- Before calling a spec or plan done, check every ticket against owner review. If one fails,
  reorder or regroup before writing code.

## Common mistakes

| Mistake | Instead |
|---|---|
| Model or table ticket first, with nothing calling it | Merge it into the first ticket that calls it |
| A blocker link that only reflects the order tickets were written | Remove it if the ticket doesn't need the other's code |
| Contract (route, response shape, flag) defined late, in a big ticket | Put it in the small caller ticket so others can start |
| Two lanes editing the same file without saying so | Name the shared file in both tickets |
| Estimating new story points for changed tickets | Leave points as they are |
| New ticket for something an existing ticket nearly covers | Rewrite the existing ticket |
| Editing Jira before showing now vs. after | Show the diagrams, table and change list first |
| Adding a reversed link without removing the old one | Remove the old link in the same pass |
| Code pointers from memory or old ticket text | Re-read on `origin/main`; old tickets point at files that don't exist |

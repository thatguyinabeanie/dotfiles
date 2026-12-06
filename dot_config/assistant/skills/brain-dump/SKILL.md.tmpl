---
name: brain-dump
description: Use when the user says "dump to brain," "brain dump," or "save this to the brain," or runs /brain-dump, and at the end of any session that learned something non-obvious. Routes decisions, facts, and learnings from the current conversation (or text the user passes) into the right brain note.
---

# Brain Dump

Move what this session learned out of the conversation and into the brains, so the next session
(on this machine or the other laptop) starts from it. Agents keep the brains current as they go;
this skill is the explicit "do it now" pass.

## Brains and what goes where

| Brain | Path | Holds |
|---|---|---|
| Personal work | directory set in `~/.config/assistant/brains.conf` (`WORK_BRAIN_DIR`) | Private work thinking: projects, people (work facts only), me (goals, meetings, history), machine setup, daily summaries |
| Personal | `~/.local/share/brain` | Personal life, personal projects, Todo, assistant setup (`03-areas/assistant/`), anything not about work |
| Shared work | the shared work knowledge repo (`SHARED_BRAIN_DIR` in `~/.config/assistant/brains.conf`) | Work system knowledge written for teammates. Not cloned here yet: list items for it in the report instead of writing |

Routing rules, in order:

1. Work system knowledge useful to teammates (how a system works, glossary) → shared work brain.
2. Anything else about the user's work → personal work brain.
3. Everything else → personal brain.
4. Not sure → personal work brain's `daily/` note for today, tagged `#triage`.

If a decision is a standing invariant that a fresh agent would plausibly violate by default (and
contains no secrets or private details), also propose promoting a short rule into
`.chezmoitemplates/agent-context/` (chezmoi) rather than leaving it brain-only.

## Steps

1. **Collect.** If the user passed text, use that. Otherwise scan this conversation for: decisions
   made, facts learned (with their source), preferences stated, open questions, and things built
   (paths). Skip anything already written to a brain this session.
2. **Read before writing.** Open the target brain's `README.md` (and `CLAUDE.md` if present) and
   follow its layout and conventions. Search for an existing note on the topic (`grep -ril`) and
   update it instead of creating a duplicate.
3. **Write small.** Append or edit the relevant section. Re-read a file right before editing it:
   other sessions and Obsidian Git change these files. Update the `updated:` frontmatter date.
   Add a one-line index entry in the folder's README when you create a note.
4. **Cite sources** for facts: file path, URL, ticket key, or command. Mark inferences as inferred.
5. **Report** in a few lines: files touched, what went where, and anything held back.

## Never

- Write secrets, tokens, or pasted keys into any brain, even partially.
- Run git in `~/.local/share/brain` (Obsidian Git syncs it).
- Push the work brain or the shared brain without asking.
- Copy whole connector outputs (emails, Slack threads, page dumps); summarize and link instead.
- Use em-dashes. Use US dates.

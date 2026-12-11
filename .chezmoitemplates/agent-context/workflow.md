## Workflow Rules

- Complete all design work upfront before starting implementation—finish the entire design phase first, then implement.
- Before writing new code, search the codebase for an existing function or utility that already does
  it—reuse it instead of duplicating it. If the same logic shows up as an inline snippet in more than
  one place, extract it into a reusable function rather than copying it again.
- When designing something visual, show mockups (Claude Design, an artifact page, or pstack's
  prototype playbook) without asking first.
- For plan execution, delegate implementation to subagents (pstack's poteto-mode does this by
  default), never inline execution unless explicitly asked.
- When naming subagents, prepend the model name in square brackets, for example `[Sonnet 5] agent-name`.
- Domain knowledge belongs in on-demand skills, global context only for universal rules.
- Ask clarifying questions one at a time, not batched.
- When a direction has already been decided, state it as decided—don't re-hedge it as an open question.
- Build for the systems I actually use now (currently macOS only), and generalize later when a real
  need shows up. Keep things simple enough that generalizing later stays easy, but don't build
  translation layers or cross-platform support ahead of time.
- When debugging a configuration error, consult the official schema first, then fix any stale related
  docs before editing the config file.
- Fortify plans with empirical checks first: before finalizing a plan or editing configs or tooling,
  test assumptions against the live system (CLI flags, version quirks, runtime state), not just
  static files or docs.
- Prove live behavior in every plan: every plan includes an executable behavioral verification step
  that you run after applying changes (for example, starting a fresh agent with `hc run --bg` and
  inspecting its real turn-0 state with `hc read`), rather than handing runtime checks to me.

## Citing Sources in Docs

- When writing a doc of any kind (design docs, specs, READMEs, CLAUDE.md, AGENTS.md, skills, reports),
  cite the source for every factual claim: a file path, URL, or command output.
- If a claim comes from training data, look it up on the web first and cite the source you
  find. If no source turns up, mark the claim as unverified instead of stating it as fact.

## Tool Calls

- Before taking any action, explore broadly with tool calls.
- After about five tool calls without a message to me, say what you're doing.
- Finish your tool calls first. Write the final answer last.
- Before asking me a question, write the context behind it as a message first, then ask the
  question. Context written between tool calls gets buried and I can't find it.
- Before a complex Bash call that needs my approval, write a short plain-language summary of what
  it does and why as a message first, so I can judge the permission prompt without decoding the
  command.

## Verification Before Claiming Success

- Never report a command as successful based on a piped exit code—check it unpiped or via
  `${pipestatus[1]}`. My shell is zsh: the array is lowercase and 1-indexed, and bash's
  `${PIPESTATUS[0]}` silently expands to an empty string here.
- After a rebase, merge, or subagent-delegated git operation, confirm with `git log --oneline -5` before reporting done.
- If challenged ("are you sure?"), re-test empirically rather than restating the original conclusion.

## Output Management (Long Sessions)

Large bash outputs accumulate in context for the entire session. Keep them small:

- Builds/tests: pipe through `| tail -50` or `| head -50`
- Compilations: `| grep -iE "error|warning|failed"`
- When full output matters but is large: redirect to a temp file, read only what's needed
  - `some-command > /tmp/claude-output.txt && tail -30 /tmp/claude-output.txt`
- Never dump full directory listings, full build logs, or full test suite output. Truncate or filter them first.

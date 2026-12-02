How checks split between my machine and CI. Repos can narrow this in their own CLAUDE.md or
AGENTS.md; the repo's file wins where they differ.

## Local: lint and typecheck only

- Run lint and typecheck locally, scoped to the files or packages you changed (for example
  rubocop on edited files, `tsc --noEmit`, eslint on touched files).
- Do not run test suites locally: no rspec, no full jest or vitest sweep, no e2e. This includes
  "just one spec file as cheap insurance" and running specs inside Docker. Local runs are slow,
  tie up the Docker environment, can share one test database between parallel agents, and
  duplicate what CI already does.
- Exceptions: a single focused spec while debugging a specific failure, and generator runs a repo
  rule prescribes (for example snapshot regeneration). Those are not verification.
- Still write the tests. CI runs them.

## Push early so CI starts

- Push right after each commit or small batch. Hold a push only when you are waiting on the
  result of the CI run already in flight.
- Open a draft PR as soon as a branch has its first pushed commit, and keep its description
  current as the branch grows. Mark it ready only when I ask.
- In stacked work, push each layer's fix as it lands instead of batching fixes into one restack.

## "Done" means CI is green

The org policy says to run tests before calling work complete. CI is where tests run, so work is
complete when CI is green on the latest push, not when local lint passes.

- In plans, the verification step is to push and check CI, not a local test command.
- After pushing, watch CI in the background and keep working.
- Report CI failures with the failing job and test, and say whether the failure relates to the
  change.

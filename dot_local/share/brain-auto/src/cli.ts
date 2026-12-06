#!/usr/bin/env bun
// brain-auto entrypoint. Compiled to ~/.local/bin/brain-auto by
// .chezmoiscripts/run_onchange_after_948-build-brain-auto.sh.tmpl.
import { runCli } from "./registry.ts";
import { registerCollect } from "./collectors/index.ts";
import { registerDistill } from "./distill/index.ts";

// ---- REGISTRATION POINTS ----------------------------------------------------
// Later modules replace the stub handler on their own line: add a static import at the top of
// this file (bun --compile needs static imports) and call registerCommand with the real handler.
registerCollect();
registerDistill(); // registers distill and prune
// ---- END REGISTRATION POINTS ------------------------------------------------

if (import.meta.main) {
  runCli(process.argv.slice(2)).then((code) => process.exit(code));
}

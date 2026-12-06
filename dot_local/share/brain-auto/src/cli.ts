#!/usr/bin/env bun
// brain-auto entrypoint. Compiled to ~/.local/bin/brain-auto by
// .chezmoiscripts/run_onchange_after_948-build-brain-auto.sh.tmpl.
import { registerCommand, runCli } from "./registry.ts";
import { registerCollect } from "./collectors/index.ts";

function notImplemented(name: string) {
  return () => {
    console.error(`brain-auto ${name}: not implemented yet`);
    return 1;
  };
}

// ---- REGISTRATION POINTS ----------------------------------------------------
// Later modules replace the stub handler on their own line: add a static import at the top of
// this file (bun --compile needs static imports) and call registerCommand with the real handler.
registerCollect();
registerCommand("distill", "run the Stage 2 distiller", notImplemented("distill"));
registerCommand("prune", "delete distilled Stage 1 notes past retention", notImplemented("prune"));
// ---- END REGISTRATION POINTS ------------------------------------------------

if (import.meta.main) {
  runCli(process.argv.slice(2)).then((code) => process.exit(code));
}

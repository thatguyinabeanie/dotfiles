// Registers `distill` and `prune`. cli.ts imports this statically and calls registerDistill() once.
import { registerCommand } from "../registry.ts";
import { pruneMain } from "../prune.ts";
import { runConformance } from "./conformance.ts";
import { runApplyReview, runDistill, type DistillOptions } from "./run.ts";
import { BRAIN_NAMES, loadDistillSettings, type BrainName } from "./settings.ts";

export const DISTILL_HELP = `Usage:
  brain-auto distill [personal|work] [--dry-run] [--include-today] [--backend <name>] [--model <m>]
  brain-auto distill [personal|work] --print-bundle     print the prompt bundle, call no AI
  brain-auto distill --apply <brain>/_reports/distill/YYYY-MM-DD--review.md
  brain-auto distill --test-backend <name> [--model <m>]

Reads new Stage 1 notes from <brain>/daily/auto/<this machine>/, asks the configured AI backend for
distill_ops@1 JSON, and applies it with the deterministic guardrails. Settings: ~/.config/brain-distill/env.
--scheduled (used by the LaunchAgent) exits quietly unless brain_distill.enabled is true.`;

export async function distillMain(args: string[]): Promise<number> {
  const o: DistillOptions = { dryRun: false, includeToday: false, printBundle: false, scheduled: false };
  let apply: string | undefined;
  let testBackend: string | undefined;
  const value = (i: number, flag: string): string => {
    const v = args[i + 1];
    if (v === undefined || v.startsWith("--")) throw new Error(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a === "--help" || a === "-h") {
      console.log(DISTILL_HELP);
      return 0;
    } else if (a === "--dry-run") o.dryRun = true;
    else if (a === "--include-today") o.includeToday = true;
    else if (a === "--print-bundle") o.printBundle = true;
    else if (a === "--scheduled") o.scheduled = true;
    else if (a === "--apply") apply = value(i++, a);
    else if (a === "--test-backend") testBackend = value(i++, a);
    else if (a === "--backend") o.backend = value(i++, a);
    else if (a === "--model") o.model = value(i++, a);
    else if ((BRAIN_NAMES as readonly string[]).includes(a)) o.brain = a as BrainName;
    else throw new Error(`unknown argument: ${a}\n\n${DISTILL_HELP}`);
  }
  if (testBackend) return runConformance(testBackend, loadDistillSettings(), o.model);
  if (apply) return runApplyReview(apply);
  return runDistill(o);
}

export function registerDistill(): void {
  registerCommand("distill", "run the Stage 2 distiller (see distill --help)", distillMain);
  registerCommand("prune", "delete distilled Stage 1 notes past retention", pruneMain);
}

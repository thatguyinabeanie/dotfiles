// `brain-auto distill` orchestration: prep -> one backend call (plus at most one repair) -> route -> apply
// -> review queue -> report -> state. Fails closed: any backend or schema failure writes nothing and
// leaves processed.json unchanged.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";
import { localIso, withLock, writeAtomic } from "../lib/collector.ts";
import { loadConfig, type Config } from "../lib/config.ts";
import { leakCheck, redactWithCount } from "../lib/redact.ts";
import { applyPlanned, routeOps, scanSecrets, type ApplyOutcome, type PlannedOp, type RouteResult } from "./apply.ts";
import { getBackend, runBackend, type BackendSpec } from "./backends.ts";
import { buildBundle, buildManifest, scanSources, sha256, type SourceNote } from "./prep.ts";
import { checkedOpIds, loadPending, mergePending, savePending, writeReviewNote, type PendingItem } from "./review.ts";
import { parseDistillOps, schemaText, type DistillOps } from "./schema.ts";
import {
  loadDistillSettings, logRun, readJson, statePaths, today, usDate, writeJson,
  type BrainName, type DistillSettings, type ProcessedState, type StatePaths,
} from "./settings.ts";

type Env = Record<string, string | undefined>;

export interface DistillOptions {
  brain?: BrainName;
  dryRun: boolean;
  includeToday: boolean;
  printBundle: boolean;
  scheduled: boolean;
  backend?: string;
  model?: string;
}

/** The repair prompt sends back only the schema error string (determinism control 2). */
export function repairPrompt(bundle: string, error: string): string {
  return `${bundle}\n## Repair\n\nYour previous reply failed validation against distill_ops@1:\n\n${error}\n\nReply again with only the corrected JSON object.\n`;
}

/** One backend call plus at most one bounded repair retry. */
export async function callWithRepair(
  spec: BackendSpec,
  bundle: string,
  o: { model: string; maxBudgetUsd: number; command: string; timeoutMs: number },
): Promise<{ ok: true; value: DistillOps; repaired: boolean; strayFiles: string[] } | { ok: false; error: string; strayFiles: string[] }> {
  const first = await runBackend(spec, bundle, o);
  if (!first.ok) return { ok: false, error: `backend: ${first.error}`, strayFiles: first.strayFiles };
  const p1 = parseDistillOps(first.stdout);
  if (p1.ok) return { ok: true, value: p1.value, repaired: false, strayFiles: first.strayFiles };
  const second = await runBackend(spec, repairPrompt(bundle, p1.error), o);
  const stray = [...first.strayFiles, ...second.strayFiles];
  if (!second.ok) return { ok: false, error: `backend (repair): ${second.error}`, strayFiles: stray };
  const p2 = parseDistillOps(second.stdout);
  if (p2.ok) return { ok: true, value: p2.value, repaired: true, strayFiles: stray };
  return { ok: false, error: `schema still invalid after one repair (${p2.error.split("\n").length} errors)`, strayFiles: stray };
}

function hhmmss(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** patch(1), not git: a reverse patch undoes only this run's edits, while a git revert could also undo other sessions' commits. */
export function undoCommand(brainRoot: string, patchPath: string, home: string): string {
  // $HOME, not ~: the paths are double-quoted (they can contain spaces) and ~ does not expand in quotes.
  const h = (p: string) => (p.startsWith(home + sep) ? `$HOME${p.slice(home.length)}` : p);
  return `patch -R -p1 -d "${h(brainRoot)}" -i "${h(patchPath)}"`;
}

function countBy(xs: { reason: string }[]): string {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x.reason, (m.get(x.reason) ?? 0) + 1);
  return [...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k} ${v}`).join(", ");
}

// ---- applied-op ledger (skip ops already applied if a run is retried) --------------------------------

type Ledger = Record<string, { run_id: string; target: string }>;

function ledgerKey(brain: BrainName, opId: string): string {
  return `${brain}:${opId}`;
}

// ---- report ----------------------------------------------------------------------------------------

export function reportRel(date: string): string {
  return `_reports/distill/${date}--distill.md`;
}

function appendReport(brainRoot: string, date: string, section: string[]): void {
  const abs = join(brainRoot, ...reportRel(date).split("/"));
  let text: string;
  if (existsSync(abs)) {
    text = readFileSync(abs, "utf8").replace(/^updated:.*$/m, `updated: ${date}`).trimEnd() + "\n\n";
  } else {
    text = [
      "---", `id: ${date}--distill`, "aliases: []", "tags:", "  - report", "  - distill", "type: report", `updated: ${date}`, "---", "",
      `# Distill log ${usDate(date)}`, "", "Written by `brain-auto distill`. One section per run.", "", "",
    ].join("\n");
  }
  writeAtomic(abs, text + section.join("\n").trimEnd() + "\n");
}

function opRows(ops: PlannedOp[]): string[] {
  if (!ops.length) return [];
  return ["", "| op | action | target |", "|---|---|---|", ...ops.map((o) => `| \`${o.op_id}\` | ${o.action} | \`${o.target_path}\` |`)];
}

function safeSummary(summary: string, brain: BrainName, leakWords: string[]): string {
  const s = summary.replace(/\s+/g, " ").trim();
  if (!s) return "(none)";
  if (redactWithCount(s).count > 0 || (brain === "personal" && leakCheck(s, leakWords).length > 0)) return "(withheld: failed the secret or leak scan)";
  return s;
}

// ---- distill ---------------------------------------------------------------------------------------

interface Ctx {
  cfg: Config;
  settings: DistillSettings;
  paths: StatePaths;
  brain: BrainName;
  brainRoot: string;
  todayIso: string;
}

function context(env: Env, brainArg?: BrainName): Ctx {
  const cfg = loadConfig(env);
  const settings = loadDistillSettings(env);
  const brain = brainArg ?? settings.defaultBrain;
  const brainRoot = cfg.brains[brain];
  if (!brainRoot) throw new Error(`the ${brain} brain is not configured on this machine`);
  if (!existsSync(brainRoot)) throw new Error(`brain folder missing: ${brainRoot}`);
  return { cfg, settings, paths: statePaths(cfg.stateDir), brain, brainRoot, todayIso: today(env) };
}

function advanceState(state: ProcessedState, sources: SourceNote[], backend: string, report: string): void {
  const at = localIso();
  for (const s of sources) {
    const prev = Object.hasOwn(state, s.key) ? state[s.key] : undefined;
    state[s.key] = {
      mode: s.mode,
      // A partial slice keeps the old hash, so the next run sees a change and continues from the watermark.
      content_hash: s.complete ? s.hash : (prev?.content_hash ?? ""),
      last_entry_id: s.mode === "incremental" ? s.lastEntryId : null,
      distilled_at: at,
      backend,
      report,
    };
  }
}

export async function runDistill(o: DistillOptions, env: Env = process.env): Promise<number> {
  const c = context(env, o.brain);
  if (o.scheduled && !c.settings.enabled) {
    console.log("brain-auto distill: scheduled runs are off (brain_distill.enabled: false in .chezmoidata/automations.yaml)");
    return 0;
  }
  return withLock("distill", () => distillLocked(c, o), { lockDir: join(c.cfg.stateDir, "locks") });
}

async function distillLocked(c: Ctx, o: DistillOptions): Promise<number> {
  const { cfg, settings, paths, brain, brainRoot, todayIso } = c;
  // Resolve the backend first so a bad or disabled backend fails even on a day with nothing new.
  const choice = settings.per[brain];
  const spec = getBackend(o.backend ?? choice.backend);
  if (!spec.enabled) throw new Error(`backend "${spec.name}" is disabled until \`brain-auto distill --test-backend ${spec.name}\` passes (see backends.ts)`);
  const model = o.model ?? choice.model;
  const state = readJson<ProcessedState>(paths.processed, {});
  const scan = scanSources({
    brainRoot, brain, machineId: cfg.machineId, state, today: todayIso,
    includeToday: o.includeToday, maxInputBytes: settings.maxInputBytes,
  });
  const skipped = Object.entries(scan.skipped).map(([k, v]) => `${k} ${v}`).join(", ");
  if (scan.toDistill.length === 0) {
    if (!o.dryRun && scan.advanceOnly.length) {
      advanceState(state, scan.advanceOnly, "none", "");
      writeJson(paths.processed, state);
    }
    console.log(`brain-auto distill: nothing new in ${brain} (${scan.advanceOnly.length} advanced without new entries${skipped ? `; skipped: ${skipped}` : ""})`);
    return 0;
  }

  if (!existsSync(settings.promptPath)) throw new Error(`prompt missing: ${settings.promptPath} (rendered by chezmoi from dot_config/brain-distill/prompt.md)`);
  const manifest = buildManifest(brainRoot);
  const bundle = buildBundle({
    promptText: readFileSync(settings.promptPath, "utf8"),
    schemaText: schemaText(),
    brain,
    runDate: todayIso,
    manifest,
    sources: scan.toDistill,
  });
  const bundleHash = sha256(bundle);
  if (o.printBundle) {
    process.stdout.write(bundle);
    return 0;
  }

  const backendLabel = `${spec.name}:${model}`;
  const runId = `${todayIso}T${hhmmss()}-${bundleHash.slice(0, 6)}`;
  const inputs = scan.toDistill.map((s) => s.name);

  const res = await callWithRepair(spec, bundle, {
    model, maxBudgetUsd: choice.maxBudgetUsd, command: settings.command, timeoutMs: settings.timeoutSec * 1000,
  });
  if (!res.ok) {
    if (!o.dryRun) logRun(paths, `run=${runId} brain=${brain} backend=${backendLabel} FAILED-CLOSED ${res.error} inputs=${inputs.length}`);
    console.error(`brain-auto distill: failed closed, nothing written (${res.error})`);
    return 1;
  }

  const sources: Record<string, string> = {};
  for (const s of scan.toDistill) sources[s.name] = s.delta;
  const route: RouteResult = routeOps(res.value.ops, {
    brainRoot, brain, leakWords: cfg.leakWords, sources,
    allowedFolders: manifest.allowedFolders,
    noteNames: new Set(manifest.notes.map((n) => basename(n, ".md"))),
    knownTags: new Set(manifest.tags),
  });

  const ledger = readJson<Ledger>(paths.appliedOps, {});
  const fresh = route.apply.filter((op) => !Object.hasOwn(ledger, ledgerKey(brain, op.op_id)));
  const alreadyApplied = route.apply.length - fresh.length;

  if (o.dryRun) {
    printPlan(runId, backendLabel, bundleHash, inputs, route, alreadyApplied, res.repaired);
    return 0;
  }

  const outcome: ApplyOutcome = applyPlanned(fresh, {
    brainRoot, todayIso, patchPath: join(paths.appliedDir, `${runId}.patch`), dryRun: false,
  });
  for (const op of outcome.applied) ledger[ledgerKey(brain, op.op_id)] = { run_id: runId, target: op.target_path };
  if (outcome.applied.length) writeJson(paths.appliedOps, ledger);

  let queued = 0;
  if (route.review.length) {
    const pending = loadPending(paths.pendingDir, todayIso);
    const items: PendingItem[] = route.review.map((r) => ({
      brain, op_id: r.op.op_id, status: "pending", reasons: r.reasons, run_id: runId, op: r.op, resolved_on: null, result: "",
    }));
    queued = mergePending(pending, items);
    savePending(paths.pendingDir, pending);
    writeReviewNote(brainRoot, pending, brain);
  }

  const report = reportRel(todayIso);
  appendReport(brainRoot, todayIso, [
    `## Run ${runId}`,
    "",
    `- Backend: ${backendLabel}${res.repaired ? " (needed one repair)" : ""}`,
    `- Prompt bundle sha256: \`${bundleHash.slice(0, 12)}\``,
    `- Inputs (${inputs.length}): ${inputs.map((n) => `[[${n}]]`).join(", ")}`,
    `- Applied: ${outcome.applied.length}; queued for review: ${route.review.length}${route.review.length ? ` ([[${todayIso}--review]])` : ""}; rejected: ${route.rejected.length}${route.rejected.length ? ` (${countBy(route.rejected)})` : ""}; failed at apply: ${outcome.failed.length}${outcome.failed.length ? ` (${countBy(outcome.failed)})` : ""}${alreadyApplied ? `; already applied earlier: ${alreadyApplied}` : ""}`,
    ...(outcome.patchPath ? [`- Undo: \`${undoCommand(brainRoot, outcome.patchPath, cfg.home)}\``] : []),
    `- Summary: ${safeSummary(res.value.summary, brain, cfg.leakWords)}`,
    ...opRows(outcome.applied),
  ]);

  advanceState(state, [...scan.toDistill, ...scan.advanceOnly], backendLabel, report);
  writeJson(paths.processed, state);
  logRun(paths, `run=${runId} brain=${brain} backend=${backendLabel} inputs=${inputs.length} applied=${outcome.applied.length} queued=${queued} rejected=${route.rejected.length} failed=${outcome.failed.length} repaired=${res.repaired}`);
  console.log(`brain-auto distill: ${outcome.applied.length} applied, ${route.review.length} for review, ${route.rejected.length} rejected, ${outcome.failed.length} failed (run ${runId})`);
  if (outcome.patchPath) console.log(`undo: ${undoCommand(brainRoot, outcome.patchPath, cfg.home)}`);
  return 0;
}

function printPlan(runId: string, backend: string, bundleHash: string, inputs: string[], r: RouteResult, already: number, repaired: boolean): void {
  const lines = [
    `brain-auto distill --dry-run (nothing written) run ${runId}`,
    `backend ${backend}${repaired ? " (needed one repair)" : ""}, bundle sha256 ${bundleHash.slice(0, 12)}, inputs ${inputs.length}`,
    "",
    ...r.apply.map((o) => `apply   ${o.op_id} ${o.action} ${o.target_path}`),
    ...r.review.map((x) => `review  ${x.op.op_id} ${x.op.action} ${x.op.target_path} [${x.reasons.join("; ")}]`),
    ...r.rejected.map((x) => `reject  ${x.op_id} [${x.reason}]`),
  ];
  if (already) lines.push(`(${already} already applied earlier, would be skipped)`);
  if (r.droppedTags) lines.push(`(${r.droppedTags} unknown tags would be dropped)`);
  console.log(lines.join("\n"));
}

// ---- distill --apply <review note> ---------------------------------------------------------------

export async function runApplyReview(file: string, env: Env = process.env): Promise<number> {
  const abs = resolve(file);
  const m = /^(\d{4}-\d{2}-\d{2})--review\.md$/.exec(basename(abs));
  if (!m || !existsSync(abs)) throw new Error(`not a review note: ${file} (expected <brain>/_reports/distill/YYYY-MM-DD--review.md)`);
  const date = m[1] as string;
  const cfg = loadConfig(env);
  const real = realpathSync(abs);
  let brain: BrainName | null = null;
  for (const b of ["personal", "work"] as const) {
    const root = cfg.brains[b];
    if (!root || !existsSync(root)) continue;
    if (real === join(realpathSync(root), "_reports", "distill", basename(abs))) brain = b;
  }
  if (!brain) throw new Error("the review note is not in a configured brain's _reports/distill/ folder");
  const c = context(env, brain);
  return withLock("distill", () => applyReviewLocked(c, date, readFileSync(abs, "utf8")), { lockDir: join(cfg.stateDir, "locks") });
}

function applyReviewLocked(c: Ctx, date: string, markdown: string): number {
  const { cfg, paths, brain, brainRoot, todayIso } = c;
  const pending = loadPending(paths.pendingDir, date);
  const checked = checkedOpIds(markdown);
  const chosen = pending.items.filter((i) => i.brain === brain && i.status === "pending" && checked.has(i.op_id));
  if (!chosen.length) {
    console.log("brain-auto distill --apply: no checked items waiting");
    return 0;
  }
  const runId = `${todayIso}T${hhmmss()}-review`;
  // A person approved these, so the review-only reasons no longer apply. The hard guardrails still do:
  // secret and leak scan here, path jail and the exact `before` match inside applyPlanned.
  const ok: PlannedOp[] = [];
  for (const it of chosen) {
    const bad = scanSecrets(it.op, brain, cfg.leakWords);
    if (bad) {
      it.status = "failed";
      it.result = bad;
      it.resolved_on = todayIso;
    } else ok.push(it.op);
  }
  const outcome = applyPlanned(ok, { brainRoot, todayIso, patchPath: join(paths.appliedDir, `${runId}.patch`), dryRun: false });
  const applied = new Set(outcome.applied.map((o) => o.op_id));
  const failed = new Map(outcome.failed.map((f) => [f.op_id, f.reason]));
  for (const it of chosen) {
    if (applied.has(it.op_id)) {
      it.status = "applied";
      it.resolved_on = todayIso;
    } else if (failed.has(it.op_id)) {
      it.status = "failed";
      it.result = failed.get(it.op_id) as string;
      it.resolved_on = todayIso;
    }
  }
  savePending(paths.pendingDir, pending);
  writeReviewNote(brainRoot, pending, brain);
  if (outcome.applied.length) {
    const ledger = readJson<Ledger>(paths.appliedOps, {});
    for (const op of outcome.applied) ledger[ledgerKey(brain, op.op_id)] = { run_id: runId, target: op.target_path };
    writeJson(paths.appliedOps, ledger);
  }
  const failedCount = chosen.filter((i) => i.status === "failed").length;
  appendReport(brainRoot, todayIso, [
    `## Review apply ${runId}`,
    "",
    `- From: [[${date}--review]]`,
    `- Applied: ${outcome.applied.length}; failed: ${failedCount}`,
    ...(outcome.patchPath ? [`- Undo: \`${undoCommand(brainRoot, outcome.patchPath, cfg.home)}\``] : []),
    ...opRows(outcome.applied),
  ]);
  logRun(paths, `run=${runId} brain=${brain} review-apply applied=${outcome.applied.length} failed=${failedCount}`);
  console.log(`brain-auto distill --apply: ${outcome.applied.length} applied, ${failedCount} failed`);
  if (outcome.patchPath) console.log(`undo: ${undoCommand(brainRoot, outcome.patchPath, cfg.home)}`);
  return failedCount ? 1 : 0;
}

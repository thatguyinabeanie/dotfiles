// `brain-auto prune`: no-AI retention for Stage 1 notes (Contract 3, "Safe pruning"). A note under
// <brain>/daily/auto/<this machine>/ is deleted only when BOTH hold:
//   1. its period is more than retention_days old (frontmatter, else collectors.json, else 30), and
//   2. its current content_hash (recomputed from the body) equals the one recorded in processed.json.
// Undistilled or changed-since-distill notes are never deleted. Symlinks and odd names are never touched.
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { contentHash, parseFrontmatter, withLock } from "./lib/collector.ts";
import { loadConfig, type Config } from "./lib/config.ts";
import { BRAIN_NAMES, daysBetween, readJson, statePaths, today, writeJson, type BrainName, type ProcessedState } from "./distill/settings.ts";

const NOTE_NAME = /^(\d{4}-\d{2}-\d{2})--([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;
const DEFAULT_RETENTION = 30;

export interface PruneResult {
  deleted: string[];
  keptUndistilled: number;
  keptRecent: number;
}

export interface PruneOptions {
  brains: BrainName[];
  dryRun: boolean;
  todayIso: string;
}

/** Pure decision for one file (exported for tests). */
export function pruneDecision(
  name: string,
  text: string,
  key: string,
  state: ProcessedState,
  todayIso: string,
  registryRetention: number | undefined,
): "delete" | "recent" | "undistilled" | "skip" {
  const m = NOTE_NAME.exec(name);
  if (!m) return "skip";
  const parsed = parseFrontmatter(text);
  if (parsed.data.type !== "collector-daily") return "skip";
  const fmRet = parsed.data.retention_days;
  const retention = typeof fmRet === "number" && fmRet > 0 ? fmRet : (registryRetention ?? DEFAULT_RETENTION);
  if (daysBetween(m[1] as string, todayIso) <= retention) return "recent";
  const entry = Object.hasOwn(state, key) ? state[key] : undefined;
  if (!entry || entry.content_hash !== contentHash(parsed.body)) return "undistilled";
  return "delete";
}

export function prune(cfg: Config, o: PruneOptions): PruneResult {
  const paths = statePaths(cfg.stateDir);
  const state = readJson<ProcessedState>(paths.processed, {});
  const res: PruneResult = { deleted: [], keptUndistilled: 0, keptRecent: 0 };
  let changed = false;
  for (const brain of o.brains) {
    const root = cfg.brains[brain];
    if (!root) continue;
    const dirRel = `daily/auto/${cfg.machineId}`;
    const dir = join(root, dirRel);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).sort()) {
      const abs = join(dir, name);
      const st = lstatSync(abs);
      if (!st.isFile()) continue; // never follow or delete symlinks or folders
      const rel = `${dirRel}/${name}`;
      const key = `${brain}:${rel}`;
      const slug = NOTE_NAME.exec(name)?.[2];
      const reg = slug && Object.hasOwn(cfg.collectors, slug) ? cfg.collectors[slug]?.retention_days : undefined;
      const d = pruneDecision(name, readFileSync(abs, "utf8"), key, state, o.todayIso, reg);
      if (d === "recent") res.keptRecent++;
      else if (d === "undistilled") res.keptUndistilled++;
      else if (d === "delete") {
        res.deleted.push(`${brain}:${rel}`);
        if (!o.dryRun) {
          rmSync(abs);
          delete state[key];
          changed = true;
        }
      }
    }
  }
  if (changed) writeJson(paths.processed, state);
  return res;
}

export async function pruneMain(args: string[], env: Record<string, string | undefined> = process.env): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log("Usage: brain-auto prune [personal|work] [--dry-run]\n\nDeletes this machine's daily/auto/ notes past retention_days, only when processed.json shows their current content was distilled.");
    return 0;
  }
  const unknown = args.filter((a) => !["--dry-run", ...BRAIN_NAMES].includes(a));
  if (unknown.length) throw new Error(`unknown argument: ${unknown.join(" ")}`);
  const cfg = loadConfig(env);
  const picked = BRAIN_NAMES.filter((b) => args.includes(b));
  const brains = picked.length ? picked : BRAIN_NAMES.filter((b) => cfg.brains[b]);
  const dryRun = args.includes("--dry-run");
  // Same lock as distill, so a prune never races a distill run's state write.
  const res = await withLock("distill", () => prune(cfg, { brains, dryRun, todayIso: today(env) }), { lockDir: join(cfg.stateDir, "locks") });
  for (const d of res.deleted) console.log(`${dryRun ? "would delete" : "deleted"} ${d}`);
  console.log(`brain-auto prune: ${res.deleted.length} ${dryRun ? "would be deleted" : "deleted"}, ${res.keptUndistilled} kept (not distilled yet), ${res.keptRecent} kept (inside retention)`);
  return 0;
}

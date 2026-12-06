// `brain-auto collect <slug>` dispatcher. cli.ts calls registerCollect() from its registration block.
import { LockBusyError, UnregisteredCollectorError, assertRegistered, withLock } from "../lib/collector.ts";
import { loadConfig, type Config } from "../lib/config.ts";
import { registerCommand } from "../registry.ts";
import { collectAgentSessions } from "./agent-sessions.ts";
import { collectGitActivity } from "./git-activity.ts";
import { collectHabits } from "./habits.ts";
import { registerPushLog } from "./git-push.ts";
import type { Collector } from "./shared.ts";

export const COLLECTORS: Record<string, Collector> = {
  "agent-sessions": collectAgentSessions,
  habits: collectHabits,
  "git-activity": collectGitActivity,
};

const USAGE = `usage: brain-auto collect <slug> [--dry-run] [--backfill N]
slugs: ${Object.keys(COLLECTORS).join(", ")}`;

/** Runs one collector. Returns the process exit code (0 ok, 2 usage error, 1 failure). */
export async function runCollect(args: string[], config?: Config, env: Record<string, string | undefined> = process.env): Promise<number> {
  const [slug, ...rest] = args;
  if (!slug || slug === "--help" || slug === "-h") {
    console.log(USAGE);
    return slug ? 0 : 2;
  }
  const collector = Object.hasOwn(COLLECTORS, slug) ? COLLECTORS[slug] : undefined;
  if (!collector) {
    console.error(`brain-auto collect: unknown collector "${slug}"\n${USAGE}`);
    return 2;
  }
  try {
    const cfg = config ?? loadConfig(env);
    assertRegistered(slug, cfg.collectors); // fail fast, before any lock or file access
    // Outer run lock, separate from the note-write lock inside upsertCollectorNote: it keeps cursors and
    // read-merge-write cycles single-writer when a manual run overlaps a scheduled one.
    const result = await withLock(`collect-${slug}`, () => collector({ config: cfg, env, now: new Date(), args: rest }));
    console.log(result.summary);
    return 0;
  } catch (err) {
    if (err instanceof LockBusyError) {
      // Another run is already doing this work; exiting 0 keeps job-catchup from retrying in a loop.
      console.log(`${slug}: another run is active, skipped`);
      return 0;
    }
    if (err instanceof UnregisteredCollectorError) {
      console.error(`brain-auto collect: ${err.message}`);
      return 2;
    }
    throw err;
  }
}

export function registerCollect(): void {
  registerCommand("collect", "run a Stage 1 collector: collect <slug>", (args) => runCollect(args));
  // The git-push collector is event-driven (the pre-push hook), so it is a subcommand and not a `collect` slug.
  registerPushLog();
}

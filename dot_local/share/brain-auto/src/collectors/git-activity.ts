// collect git-activity: non-merge commits by the global git user.email across ~/source/*.
// Dedupe rule is the one in dot_local/bin/executable_habits-collect (commit_events): a rebase or amend gives a
// commit a new hash but keeps its author timestamp, so each logical commit is keyed by (repo, author timestamp).
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { redactText } from "../lib/redact.ts";
import {
  appendEntries,
  backfillDays,
  collapse,
  localDate,
  localHm,
  neutralizeMarkers,
  readCursors,
  sourcePaths,
  truncate,
  utcIso,
  writeCursors,
  type CollectContext,
  type CollectResult,
  type Entry,
  type Env,
} from "./shared.ts";

export const SLUG = "git-activity";
const DEFAULT_BACKFILL_DAYS = 7;
/** Each scan looks this far before the previous scan, so late fetches and rebases are still seen. */
const RESCAN_MARGIN_DAYS = 2;
const SUBJECT_MAX = 200;

export interface RepoCursor {
  /** Epoch seconds of the last completed scan of this repo. */
  scannedAt: number;
}

export interface Commit {
  repo: string;
  /** Author timestamp, epoch seconds. */
  at: number;
  hash: string;
  subject: string;
}

export function globalGitEmail(env: Env, home: string): string {
  if (env.BRAIN_AUTO_GIT_EMAIL) return env.BRAIN_AUTO_GIT_EMAIL;
  const r = spawnSync("git", ["config", "--global", "user.email"], { encoding: "utf8", env: { ...process.env, HOME: home } });
  return (r.stdout ?? "").trim();
}

export function listRepos(sourceDir: string): string[] {
  try {
    return readdirSync(sourceDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(sourceDir, d.name, ".git")))
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
}

/** Commits by `email` in one repo since `sinceEpoch`, all branches, no merges. Returns [] when git fails. */
export function repoCommits(sourceDir: string, repo: string, email: string, sinceEpoch: number): Commit[] {
  const r = spawnSync(
    "git",
    ["-C", join(sourceDir, repo), "log", "--all", "--no-merges", `--author=${email}`, `--since=@${sinceEpoch}`, "--format=%at%x09%H%x09%s"],
    { encoding: "utf8", timeout: 60_000, maxBuffer: 64 * 1024 * 1024 },
  );
  if (r.status !== 0) return [];
  const out: Commit[] = [];
  for (const line of (r.stdout ?? "").split("\n")) {
    const [at, hash, ...subject] = line.split("\t");
    const n = Number(at);
    if (!at || !hash || !Number.isInteger(n)) continue;
    out.push({ repo, at: n, hash, subject: subject.join("\t") });
  }
  return out;
}

export function repoSession(repo: string): string {
  return repo.replace(/[^A-Za-z0-9._-]/g, "-") || "repo";
}

export function commitEntry(c: Commit): Entry {
  const when = new Date(c.at * 1000);
  const subject = truncate(redactText(collapse(c.subject)), SUBJECT_MAX);
  return {
    iso: utcIso(when),
    agent: "git",
    session: repoSession(c.repo),
    // One logical commit per (repo, author timestamp), so the index is always 0.
    idx: 0,
    text: neutralizeMarkers(`**${localHm(when)}** [git ${c.repo}] \`${c.hash.slice(0, 7)}\` ${subject}`),
  };
}

export async function collectGitActivity(ctx: CollectContext): Promise<CollectResult> {
  const { config: cfg, env, now, args } = ctx;
  const dryRun = args.includes("--dry-run");
  const email = globalGitEmail(env, cfg.home);
  if (!email) return { summary: "git-activity: no global git user.email set, skipped" };
  const src = sourcePaths(cfg, env);
  const nowEpoch = Math.floor(now.getTime() / 1000);
  const firstSince = nowEpoch - backfillDays(args, DEFAULT_BACKFILL_DAYS) * 86400;
  const cursors = readCursors<RepoCursor>(cfg, SLUG);
  const next: Record<string, RepoCursor> = { ...cursors };

  const seen = new Set<string>();
  const fresh: Entry[] = [];
  const repos = listRepos(src.sourceDir);
  for (const repo of repos) {
    const prev = cursors[repo];
    // An explicit --backfill rescans from that far back even when a cursor exists.
    const since = prev && !args.includes("--backfill") ? prev.scannedAt - RESCAN_MARGIN_DAYS * 86400 : firstSince;
    for (const c of repoCommits(src.sourceDir, repo, email, since)) {
      const key = `${c.repo}\t${c.at}`;
      if (seen.has(key)) continue;
      seen.add(key);
      fresh.push(commitEntry(c));
    }
    next[repo] = { scannedAt: nowEpoch };
  }

  const byDay = new Map<string, Entry[]>();
  for (const e of fresh) {
    const day = localDate(new Date(e.iso));
    byDay.set(day, [...(byDay.get(day) ?? []), e]);
  }
  let added = 0;
  if (!dryRun) {
    for (const [day, entries] of [...byDay.entries()].sort()) {
      added += await appendEntries(cfg, SLUG, day, `Git activity: ${day}`, entries, now);
    }
    writeCursors(cfg, SLUG, next);
  } else {
    added = fresh.length;
  }
  return { summary: `git-activity: ${added} new commit entries from ${repos.length} repo(s) across ${byDay.size} day(s)${dryRun ? " [dry run]" : ""}` };
}

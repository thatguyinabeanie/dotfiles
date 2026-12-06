// Git helpers shared by the habits collector and the push-log subcommand. The git-activity collector itself was
// retired: pushes are now logged one line each by the pre-push hook (see git-push.ts).
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Env } from "./shared.ts";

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

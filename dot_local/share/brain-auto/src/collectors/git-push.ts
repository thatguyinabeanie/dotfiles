// `brain-auto push-log`: records ONE line per git push in the "git-push" daily note.
// It is called by the pre-push shim (.chezmoiscripts/run_after_954-install-push-log-hook.sh), which has already
// worked out the commit subjects (it must, because git moves the remote-tracking refs after the hook returns)
// and left them in a temp file, one subject per line.
//
// This is a subcommand and not `collect git-push` because `collect` holds a run lock and skips when another run is
// active. Two pushes at once would then lose one line. Here the run waits briefly for the lock instead.
// Only the remote NAME is logged, never its URL, and never an author, email, or diff.
import { existsSync, readFileSync } from "node:fs";
import { LockBusyError, UnregisteredCollectorError, assertRegistered, collectorPath, parseFrontmatter, withLock } from "../lib/collector.ts";
import { loadConfig, type Config } from "../lib/config.ts";
import { redactText } from "../lib/redact.ts";
import { registerCommand } from "../registry.ts";
import { repoSession } from "./git-activity.ts";
import { appendEntries, collapse, entryKey, localDate, localHm, neutralizeMarkers, parseEntries, truncate, utcIso, type Entry, type Env } from "./shared.ts";

export const SLUG = "git-push";
/** How many subjects are shown before "+K more". */
export const SHOW_SUBJECTS = 5;
/** The shim lists at most MAX_COMMITS + 1 subjects, so one extra line means "more than MAX_COMMITS". */
export const MAX_COMMITS = 50;
const SUBJECT_MAX = 100;
const REMOTE_MAX = 40;
const LOCK_TRIES = 40;
const LOCK_WAIT_MS = 100;

export interface PushEvent {
  repo: string;
  /** The remote's name as git passed it ($1 of the hook). A URL is never logged. */
  remote: string;
  subjects: string[];
}

/** git passes the URL as $1 when the push target was not a named remote. Treat anything URL-shaped as unnamed. */
function remoteName(raw: string): string {
  const r = collapse(raw);
  if (!r || /[/:@\\]/.test(r)) return "a remote";
  return truncate(redactText(r), REMOTE_MAX);
}

export function pushEntry(ev: PushEvent, when: Date): Entry | null {
  const subjects = ev.subjects.map((s) => collapse(s)).filter((s) => s !== "");
  if (subjects.length === 0) return null;
  const capped = subjects.length > MAX_COMMITS;
  const n = Math.min(subjects.length, MAX_COMMITS);
  const count = capped ? `${MAX_COMMITS}+` : String(n);
  const shown = subjects.slice(0, SHOW_SUBJECTS).map((s) => truncate(redactText(s), SUBJECT_MAX));
  const more = n > SHOW_SUBJECTS ? `; +${n - SHOW_SUBJECTS}${capped ? "+" : ""} more` : "";
  const repo = truncate(redactText(collapse(ev.repo)), REMOTE_MAX) || "repo";
  const remote = remoteName(ev.remote);
  const plural = count === "1" ? "commit" : "commits";
  return {
    iso: utcIso(when),
    agent: "git-push",
    // The remote is part of the key so a push to two remotes in the same second keeps both lines.
    session: `${repoSession(ev.repo)}.${repoSession(remote)}`,
    idx: 0,
    text: neutralizeMarkers(`**${localHm(when)}** [git-push ${repo}] pushed ${count} ${plural} to ${remote}: ${shown.join("; ")}${more}`),
  };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Gives the entry the first free index for its second. The same push seen twice has the same text, so it is
 * dropped. A different push in the same second (two quick pushes to one remote) keeps its own line.
 * Returns null for a duplicate.
 */
function withFreeIndex(cfg: Config, entry: Entry, day: string): Entry | null {
  const spec = assertRegistered(SLUG, cfg.collectors);
  const path = collectorPath(cfg.brains[spec.brain], cfg.machineId, day, SLUG, cfg.collectors);
  const have = new Map<string, string>();
  if (existsSync(path)) for (const e of parseEntries(parseFrontmatter(readFileSync(path, "utf8")).body)) have.set(entryKey(e), e.text);
  for (let idx = 0; ; idx++) {
    const candidate = { ...entry, idx };
    const text = have.get(entryKey(candidate));
    if (text === undefined) return candidate;
    if (text === entry.text) return null;
  }
}

/** Appends one push line. Returns the number of lines written (0 or 1). */
export async function logPush(cfg: Config, ev: PushEvent, now: Date): Promise<number> {
  const entry = pushEntry(ev, now);
  if (!entry) return 0;
  const day = localDate(now);
  // appendEntries reads the note and then writes it under its own lock, so two overlapping pushes could drop a line.
  // The outer lock makes the whole read-merge-write one step. It is retried because pushes are rare and short.
  for (let attempt = 0; ; attempt++) {
    try {
      return await withLock(`${SLUG}-push-log`, async () => {
        const unique = withFreeIndex(cfg, entry, day);
        return unique ? appendEntries(cfg, SLUG, day, `Git pushes: ${day}`, [unique], now) : 0;
      });
    } catch (err) {
      if (!(err instanceof LockBusyError) || attempt >= LOCK_TRIES) throw err;
      await sleep(LOCK_WAIT_MS);
    }
  }
}

const USAGE = "usage: brain-auto push-log --repo <name> --remote <name> --subjects-file <path> [--at <epoch seconds>] [--dry-run]";

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

/** Returns the process exit code (0 ok, 2 usage error, 1 failure). */
export async function runPushLog(args: string[], config?: Config, env: Env = process.env, now: Date = new Date()): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  const repo = flag(args, "--repo");
  const remote = flag(args, "--remote");
  const file = flag(args, "--subjects-file");
  if (!repo || remote === undefined || !file) {
    console.error(USAGE);
    return 2;
  }
  let subjects: string[];
  try {
    subjects = readFileSync(file, "utf8").split("\n");
  } catch {
    console.error("brain-auto push-log: cannot read the subjects file");
    return 1;
  }
  // The hook passes the real push time: this process may start late, and the entry should show when the push happened.
  const at = Number(flag(args, "--at"));
  const when = Number.isInteger(at) && at > 0 ? new Date(at * 1000) : now;
  const ev: PushEvent = { repo, remote, subjects };
  try {
    if (args.includes("--dry-run")) {
      console.log(pushEntry(ev, when)?.text ?? "push-log: no commits, nothing to log");
      return 0;
    }
    const added = await logPush(config ?? loadConfig(env), ev, when);
    console.log(`push-log: ${added} new push entr${added === 1 ? "y" : "ies"}`);
    return 0;
  } catch (err) {
    if (err instanceof UnregisteredCollectorError) {
      console.error(`brain-auto push-log: ${err.message}`);
      return 2;
    }
    throw err;
  }
}

export function registerPushLog(): void {
  registerCommand("push-log", "log one git push (called by the pre-push hook)", (args) => runPushLog(args));
}

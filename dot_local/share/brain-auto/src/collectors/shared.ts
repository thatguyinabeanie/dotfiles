// Helpers shared by the Stage 1 collectors: source paths, entry blocks for incremental notes,
// cursor files, and small text utilities. No top-level await (bun --compile --bytecode rejects it).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assertRegistered, collectorPath, parseFrontmatter, upsertCollectorNote, writeAtomic } from "../lib/collector.ts";
import type { Config } from "../lib/config.ts";

export type Env = Record<string, string | undefined>;

export interface CollectContext {
  config: Config;
  env: Env;
  now: Date;
  /** Arguments after `collect <slug>`. */
  args: string[];
}

export interface CollectResult {
  /** One line for stdout. Never contains message text. */
  summary: string;
}

export type Collector = (ctx: CollectContext) => Promise<CollectResult>;

// ---- source locations (env overrides keep tests and scratch runs off the real data) ----------

export interface Sources {
  claudeProjects: string;
  agyBrain: string;
  sourceDir: string;
}

export function sourcePaths(cfg: Config, env: Env): Sources {
  return {
    claudeProjects: env.BRAIN_AUTO_CLAUDE_PROJECTS || join(cfg.home, ".claude", "projects"),
    agyBrain: env.BRAIN_AUTO_AGY_BRAIN || join(cfg.home, ".gemini", "antigravity-cli", "brain"),
    sourceDir: env.BRAIN_AUTO_SOURCE_DIR || join(cfg.home, "source"),
  };
}

// ---- args -------------------------------------------------------------------------------------

/** Returns the value after `--backfill`, or the default. */
export function backfillDays(args: string[], fallback: number): number {
  const i = args.indexOf("--backfill");
  if (i < 0) return fallback;
  const n = Number(args[i + 1]);
  if (!Number.isInteger(n) || n < 1) throw new Error("--backfill needs a whole number of days (1 or more)");
  return n;
}

// ---- time and text ----------------------------------------------------------------------------

const p2 = (n: number) => String(n).padStart(2, "0");

/** Local calendar date, YYYY-MM-DD. */
export function localDate(d: Date): string {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

export function localHm(d: Date): string {
  return `${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

/** UTC ISO to the second, e.g. 2026-12-05T14:22:10Z. Sorts correctly as a plain string. */
export function utcIso(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Date `n` days before `d`, same wall-clock time (DST-safe via local calendar arithmetic). */
export function daysBefore(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() - n);
  return x;
}

export function parseTime(iso: unknown): Date | null {
  if (typeof iso !== "string" || !iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function collapse(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

/** Keeps a collapsed text from forging or breaking an entry marker. */
export function neutralizeMarkers(s: string): string {
  return s.replace(/<!--/g, "<!- -").replace(/-->/g, "- ->");
}

// ---- entries (incremental notes) --------------------------------------------------------------

export interface Entry {
  /** UTC ISO to the second. */
  iso: string;
  agent: string;
  session: string;
  idx: number;
  /** Single line, already redacted. */
  text: string;
}

const MARKER_RE = /^<!-- entry:(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z):([^:\s]+):([^:\s]+):(\d+) -->$/;

export function entryKey(e: Pick<Entry, "iso" | "agent" | "session" | "idx">): string {
  return `${e.iso}:${e.agent}:${e.session}:${e.idx}`;
}

export function entryMarker(e: Entry): string {
  return `<!-- entry:${entryKey(e)} -->`;
}

/** Reads entries back out of a note body written by renderEntries. */
export function parseEntries(body: string): Entry[] {
  const lines = body.split("\n");
  const out: Entry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = MARKER_RE.exec(lines[i] ?? "");
    if (!m) continue;
    out.push({ iso: m[1] as string, agent: m[2] as string, session: m[3] as string, idx: Number(m[4]), text: lines[i + 1] ?? "" });
  }
  return out;
}

/** Stable order: time, then agent, session, and numeric index. Re-sorting never changes the hash. */
export function compareEntries(a: Entry, b: Entry): number {
  return a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : a.agent.localeCompare(b.agent) || a.session.localeCompare(b.session) || a.idx - b.idx;
}

export function renderEntries(title: string, entries: Entry[]): string {
  const blocks = [...entries].sort(compareEntries).map((e) => `${entryMarker(e)}\n${e.text}`);
  return `# ${title}\n\n${blocks.join("\n\n")}\n`;
}

/**
 * Merges `fresh` entries into the day's existing note and writes it through upsertCollectorNote.
 * Returns the number of entries that were not already present (0 means nothing was written).
 */
export async function appendEntries(cfg: Config, slug: string, period: string, title: string, fresh: Entry[], now: Date): Promise<number> {
  const spec = assertRegistered(slug, cfg.collectors);
  const path = collectorPath(cfg.brains[spec.brain], cfg.machineId, period, slug, cfg.collectors);
  const byKey = new Map<string, Entry>();
  if (existsSync(path)) for (const e of parseEntries(parseFrontmatter(readFileSync(path, "utf8")).body)) byKey.set(entryKey(e), e);
  let added = 0;
  for (const e of fresh) {
    if (byKey.has(entryKey(e))) continue;
    byKey.set(entryKey(e), e);
    added++;
  }
  if (added === 0) return 0;
  await upsertCollectorNote({ slug, period, body: renderEntries(title, [...byKey.values()]), config: cfg, now });
  return added;
}

// ---- cursor files -----------------------------------------------------------------------------

export function cursorPath(cfg: Config, slug: string): string {
  return join(cfg.stateDir, "collectors", `${slug}.cursors.json`);
}

export function readCursors<T>(cfg: Config, slug: string): Record<string, T> {
  try {
    const parsed = JSON.parse(readFileSync(cursorPath(cfg, slug), "utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

export function writeCursors<T>(cfg: Config, slug: string, cursors: Record<string, T>): void {
  writeAtomic(cursorPath(cfg, slug), `${JSON.stringify(cursors, null, 2)}\n`);
}

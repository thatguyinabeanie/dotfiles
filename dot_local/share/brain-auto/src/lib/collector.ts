// Shared Stage 1 plumbing: frontmatter contract, content hash, mkdir lock, atomic writes, path building.
// Contract: "Two-Stage Brain Automation Plan" Contracts 1 and 2 (brain note, 03-areas/assistant).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { loadConfig, type CollectorSpec, type Config } from "./config.ts";

// ---- frontmatter ----------------------------------------------------------------

export interface Frontmatter {
  id: string;
  aliases: string[];
  tags: string[];
  type: "collector-daily";
  /** `<slug>@<version>` */
  collector: string;
  mode: "incremental" | "snapshot";
  machine: string;
  /** YYYY-MM-DD, the local calendar date the data covers. */
  period: string;
  /** Volatile: excluded from content_hash. Local ISO time with offset. */
  collected: string;
  /** Volatile: excluded from content_hash. */
  runs: number;
  content_hash: string;
  status: "ok" | "partial" | "error";
  retention_days: number;
  ai: false;
}

/** Fixed key order for rendering (matches the contract example). */
const KEY_ORDER = [
  "id", "aliases", "tags", "type", "collector", "mode", "machine", "period",
  "collected", "runs", "content_hash", "status", "retention_days", "ai",
] as const;

export type ParsedNote = { data: Record<string, string | number | boolean | string[]>; body: string };

function scalar(v: string): string | number | boolean {
  if (v === "true") return true;
  if (v === "false") return false;
  if (/^-?\d+$/.test(v)) return Number(v);
  return v;
}

/** Parses the YAML subset renderFrontmatter writes: scalars, `[]`, inline `[a, b]`, and `- item` lists. */
export function parseFrontmatter(text: string): ParsedNote {
  const src = text.replace(/\r\n/g, "\n");
  if (!src.startsWith("---\n")) return { data: {}, body: src };
  const end = src.indexOf("\n---", 4);
  if (end < 0) return { data: {}, body: src };
  const head = src.slice(4, end).split("\n");
  let body = src.slice(end + 4);
  if (body.startsWith("\n")) body = body.slice(1);
  const data: ParsedNote["data"] = {};
  let listKey: string | null = null;
  for (const line of head) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && listKey) {
      (data[listKey] as string[]).push(String(item[1]));
      continue;
    }
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1] as string;
    const val = (kv[2] ?? "").trim();
    if (val === "") {
      data[key] = [];
      listKey = key;
    } else if (val.startsWith("[") && val.endsWith("]")) {
      data[key] = val.slice(1, -1).split(",").map((x) => x.trim()).filter(Boolean);
      listKey = null;
    } else {
      data[key] = scalar(val);
      listKey = null;
    }
  }
  return { data, body };
}

export function renderFrontmatter(fm: Frontmatter): string {
  const lines = ["---"];
  for (const key of KEY_ORDER) {
    const v = fm[key];
    if (Array.isArray(v)) {
      if (v.length === 0) lines.push(`${key}: []`);
      else {
        lines.push(`${key}:`);
        for (const item of v) lines.push(`  - ${item}`);
      }
    } else {
      lines.push(`${key}: ${v}`);
    }
  }
  lines.push("---");
  return lines.join("\n");
}

// ---- content hash ---------------------------------------------------------------

/** Normalizes line endings and trailing whitespace so a re-render never changes the hash. */
function normalizeBody(body: string): string {
  return body.replace(/\r\n/g, "\n").replace(/^\n+/, "").replace(/\s+$/, "") + "\n";
}

/**
 * First 12 hex chars of SHA-256 over the note body. The body excludes the frontmatter, so the
 * volatile `collected` and `runs` headers can never affect it.
 */
export function contentHash(body: string): string {
  return createHash("sha256").update(normalizeBody(body)).digest("hex").slice(0, 12);
}

// ---- atomic write ---------------------------------------------------------------

/** Writes via temp file in the same directory, then rename. Creates parent directories. */
export function writeAtomic(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  try {
    writeFileSync(tmp, text, "utf8");
    renameSync(tmp, path);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

// ---- lock -----------------------------------------------------------------------

export class LockBusyError extends Error {
  constructor(public slug: string) {
    super(`lock busy for "${slug}" (another run is active)`);
  }
}

export interface LockOptions {
  /** Directory holding the lock dirs. Default: <state>/locks. */
  lockDir?: string;
  /** A lock older than this is stale even if its pid looks alive. Default 30 minutes. */
  staleMs?: number;
}

export function defaultStateDir(env: Record<string, string | undefined> = process.env): string {
  return env.BRAIN_AUTO_STATE_DIR || join(env.HOME || homedir(), ".local", "state", "assistant");
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

function isStale(dir: string, staleMs: number): boolean {
  try {
    const pidText = readFileSync(join(dir, "pid"), "utf8").trim();
    const pid = Number(pidText);
    if (Number.isInteger(pid) && pid > 0 && !pidAlive(pid)) return true;
    return Date.now() - statSync(dir).mtimeMs > staleMs;
  } catch {
    // Missing pid file: judge by directory age only (a creator may be mid-write).
    try {
      return Date.now() - statSync(dir).mtimeMs > staleMs;
    } catch {
      return true;
    }
  }
}

/** mkdir-based lock with stale cleanup. Throws LockBusyError when another live run holds it. */
export async function withLock<T>(slug: string, fn: () => Promise<T> | T, opts: LockOptions = {}): Promise<T> {
  const lockRoot = opts.lockDir ?? join(defaultStateDir(), "locks");
  const staleMs = opts.staleMs ?? 30 * 60 * 1000;
  const dir = join(lockRoot, `${slug}.lock`);
  mkdirSync(lockRoot, { recursive: true });
  let acquired = false;
  for (let attempt = 0; attempt < 2 && !acquired; attempt++) {
    try {
      mkdirSync(dir);
      acquired = true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      if (!isStale(dir, staleMs)) throw new LockBusyError(slug);
      // Rename first so only one of several racing cleaners removes it.
      const graveyard = `${dir}.stale-${process.pid}-${Date.now()}`;
      try {
        renameSync(dir, graveyard);
        rmSync(graveyard, { recursive: true, force: true });
      } catch {
        // Another process cleaned it; retry mkdir.
      }
    }
  }
  if (!acquired) throw new LockBusyError(slug);
  writeFileSync(join(dir, "pid"), String(process.pid), "utf8");
  try {
    return await fn();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---- paths ----------------------------------------------------------------------

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class UnregisteredCollectorError extends Error {
  constructor(slug: string) {
    super(`collector "${slug}" is not registered in collectors.json`);
  }
}

export function assertRegistered(slug: string, collectors: Record<string, CollectorSpec>): CollectorSpec {
  const spec = Object.hasOwn(collectors, slug) ? collectors[slug] : undefined;
  if (!spec) throw new UnregisteredCollectorError(slug);
  return spec;
}

/**
 * `<brain>/daily/auto/<machine>/<period>--<slug>.md`. Validates every segment so a slug or machine id
 * can never escape the directory. Pass `registry` (config.collectors) to also refuse unregistered slugs.
 */
export function collectorPath(brain: string, machine: string, period: string, slug: string, registry?: Record<string, CollectorSpec>): string {
  if (!brain) throw new Error("brain root is empty (work brain not configured on this machine?)");
  if (!KEBAB.test(machine)) throw new Error(`invalid machine id "${machine}" (lowercase kebab-case required)`);
  if (!DATE.test(period)) throw new Error(`invalid period "${period}" (YYYY-MM-DD required)`);
  if (!KEBAB.test(slug)) throw new Error(`invalid collector slug "${slug}" (lowercase kebab-case required)`);
  if (registry) assertRegistered(slug, registry);
  return join(brain, "daily", "auto", machine, `${period}--${slug}.md`);
}

// ---- idempotent note write ------------------------------------------------------

/** Local ISO 8601 timestamp with numeric offset, e.g. 2026-12-05T21:00:04-06:00. */
export function localIso(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sign}${p(Math.floor(abs / 60))}:${p(abs % 60)}`;
}

export interface UpsertInput {
  slug: string;
  /** YYYY-MM-DD the data covers. */
  period: string;
  /** Full note body (without frontmatter). Callers redact before passing it. */
  body: string;
  status?: Frontmatter["status"];
  config?: Config;
  now?: Date;
}

export interface UpsertResult {
  path: string;
  /** false when the body hash matched the existing note and nothing was written. */
  changed: boolean;
  contentHash: string;
}

/**
 * Registered-slug check, lock, hash compare, atomic write. An unchanged hash leaves the file
 * untouched (no runs bump, no git churn). Which brain is used comes from the collector's registry entry.
 */
export async function upsertCollectorNote(input: UpsertInput): Promise<UpsertResult> {
  const cfg = input.config ?? loadConfig();
  const spec = assertRegistered(input.slug, cfg.collectors);
  const brain = cfg.brains[spec.brain];
  const path = collectorPath(brain, cfg.machineId, input.period, input.slug, cfg.collectors);
  return withLock(input.slug, () => {
    const hash = contentHash(input.body);
    let runs = 1;
    if (existsSync(path)) {
      const prev = parseFrontmatter(readFileSync(path, "utf8"));
      if (prev.data.content_hash === hash) return { path, changed: false, contentHash: hash };
      runs = (typeof prev.data.runs === "number" ? prev.data.runs : 0) + 1;
    }
    const fm: Frontmatter = {
      id: `${input.period}--${input.slug}`,
      aliases: [],
      tags: ["collector-daily", input.slug],
      type: "collector-daily",
      collector: `${input.slug}@${spec.version}`,
      mode: spec.mode,
      machine: cfg.machineId,
      period: input.period,
      collected: localIso(input.now),
      runs,
      content_hash: hash,
      status: input.status ?? "ok",
      retention_days: spec.retention_days,
      ai: false,
    };
    writeAtomic(path, `${renderFrontmatter(fm)}\n\n${normalizeBody(input.body)}`);
    return { path, changed: true, contentHash: hash };
  });
}

// Distiller settings and state files. src/lib/config.ts does not read brain-distill/env yet, so it is
// read here with the same KEY=VALUE parser. Process env DISTILL_* values override the file (scratch runs, tests).
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseKeyValueConf } from "../lib/config.ts";
import { writeAtomic } from "../lib/collector.ts";

export type BrainName = "personal" | "work";
export const BRAIN_NAMES: readonly BrainName[] = ["personal", "work"];

type Env = Record<string, string | undefined>;

export interface BackendChoice {
  backend: string;
  model: string;
  maxBudgetUsd: number;
}

export interface DistillSettings {
  enabled: boolean;
  defaultBrain: BrainName;
  per: Record<BrainName, BackendChoice>;
  /** Executable for the `command` backend (a custom or test adapter). */
  command: string;
  timeoutSec: number;
  maxInputBytes: number;
  configDir: string;
  promptPath: string;
}

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) && n > 0 ? n : fallback;
}

export function distillConfigDir(env: Env = process.env): string {
  return env.BRAIN_DISTILL_CONFIG_DIR || join(env.HOME || homedir(), ".config", "brain-distill");
}

export function loadDistillSettings(env: Env = process.env): DistillSettings {
  const home = env.HOME || homedir();
  const configDir = distillConfigDir(env);
  const envFile = join(configDir, "env");
  const fileVals = existsSync(envFile) ? parseKeyValueConf(readFileSync(envFile, "utf8"), home) : {};
  const get = (k: string): string | undefined => (env[k] !== undefined && env[k] !== "" ? env[k] : fileVals[k]);
  const choice = (b: BrainName): BackendChoice => {
    const up = b.toUpperCase();
    return {
      backend: get(`DISTILL_${up}_BACKEND`) || "claude",
      model: get(`DISTILL_${up}_MODEL`) || "haiku",
      maxBudgetUsd: num(get(`DISTILL_${up}_MAX_BUDGET_USD`), 0.5),
    };
  };
  const def = get("DISTILL_DEFAULT_BRAIN");
  return {
    enabled: get("DISTILL_ENABLED") === "true",
    defaultBrain: def === "work" ? "work" : "personal",
    per: { personal: choice("personal"), work: choice("work") },
    command: get("DISTILL_COMMAND") || "",
    timeoutSec: num(get("DISTILL_TIMEOUT_SEC"), 600),
    maxInputBytes: num(get("DISTILL_MAX_INPUT_BYTES"), 200_000),
    configDir,
    promptPath: env.BRAIN_DISTILL_PROMPT || join(configDir, "prompt.md"),
  };
}

// ---- state (~/.local/state/assistant/distill) --------------------------------------------------------

/** processed.json value, keyed by "<brain>:<path relative to the brain>" (Contract 3). */
export interface ProcessedEntry {
  mode: "incremental" | "snapshot";
  content_hash: string;
  last_entry_id: string | null;
  distilled_at: string;
  backend: string;
  report: string;
}

export type ProcessedState = Record<string, ProcessedEntry>;

export interface StatePaths {
  root: string;
  processed: string;
  appliedOps: string;
  pendingDir: string;
  appliedDir: string;
  runLog: string;
}

export function statePaths(stateDir: string): StatePaths {
  const root = join(stateDir, "distill");
  return {
    root,
    processed: join(root, "processed.json"),
    appliedOps: join(root, "applied-ops.json"),
    pendingDir: join(root, "pending"),
    appliedDir: join(root, "applied"),
    runLog: join(root, "runs.log"),
  };
}

export function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  const text = readFileSync(path, "utf8");
  if (!text.trim()) return fallback;
  return JSON.parse(text) as T;
}

/** Stable output: keys sorted, 2-space JSON, trailing newline. */
export function writeJson(path: string, value: unknown): void {
  writeAtomic(path, JSON.stringify(sortKeys(value), null, 2) + "\n");
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as object).sort()) out[k] = sortKeys((v as Record<string, unknown>)[k]);
    return out;
  }
  return v;
}

/** Appends one line to runs.log. Callers pass counts and ids only, never note text or matched words. */
export function logRun(paths: StatePaths, line: string): void {
  mkdirSync(paths.root, { recursive: true });
  appendFileSync(paths.runLog, `${new Date().toISOString()} ${line}\n`, "utf8");
}

// ---- dates -----------------------------------------------------------------------------------------

export function localDate(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Today as YYYY-MM-DD. BRAIN_AUTO_TODAY overrides it for scratch runs and tests. */
export function today(env: Env = process.env): string {
  const t = env.BRAIN_AUTO_TODAY;
  return t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : localDate();
}

/** YYYY-MM-DD -> MM/DD/YYYY (US dates in brain notes). */
export function usDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${m}/${d}/${y}`;
}

/** Whole days from a to b (both YYYY-MM-DD). */
export function daysBetween(a: string, b: string): number {
  const ms = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1);
  };
  return Math.round((ms(b) - ms(a)) / 86_400_000);
}

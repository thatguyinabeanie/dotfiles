// Config loader. Formats: brains.conf is the KEY=VALUE format of dot_local/lib/brains_conf.py,
// machine.conf is the same format (MACHINE_ID=...), collectors.json is JSON.
// Env overrides exist so tests and scratch runs never touch the real config.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface CollectorSpec {
  mode: "incremental" | "snapshot";
  brain: "personal" | "work";
  retention_days: number;
  version: number;
}

export interface Config {
  home: string;
  brains: { personal: string; work: string };
  machineId: string;
  collectors: Record<string, CollectorSpec>;
  /** LEAK_WORDS from brains.conf (space-separated there). */
  leakWords: string[];
  stateDir: string;
}

type Env = Record<string, string | undefined>;

const BRAINS_KEYS = ["WORK_BRAIN_DIR", "SHARED_BRAIN_DIR", "BOOTCARD_SPRINT_FILE", "BOOTCARD_RADAR_FILE", "LEAK_WORDS", "LEAK_SCAN_SUBDIRS"];

function expand(v: string, home: string): string {
  if (v === "~" || v.startsWith("~/")) return home + v.slice(1);
  if (v === "$HOME" || v.startsWith("$HOME/")) return home + v.slice(5);
  return v;
}

/** Parses KEY=VALUE lines. Same rules as brains_conf.py: # comments, optional quotes, ~ and $HOME expanded. */
export function parseKeyValueConf(text: string, home: string, allowed?: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const idx = line.indexOf("=");
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (allowed && !allowed.includes(key)) continue;
    if (val.length >= 2 && val[0] === val.at(-1) && (val[0] === "'" || val[0] === '"')) val = val.slice(1, -1);
    out[key] = expand(val.trim(), home);
  }
  return out;
}

function readIfExists(path: string): string {
  try {
    return existsSync(path) ? readFileSync(path, "utf8") : "";
  } catch {
    return "";
  }
}

function brainsConf(env: Env): { home: string; conf: Record<string, string> } {
  const home = env.HOME || homedir();
  const path = env.BRAINS_CONF || join(home, ".config", "assistant", "brains.conf");
  return { home, conf: parseKeyValueConf(readIfExists(path), home, BRAINS_KEYS) };
}

/** Leak words only; needs no machine.conf, so the scan never gets skipped by a missing machine id. */
export function loadLeakWords(env: Env = process.env): string[] {
  return (brainsConf(env).conf.LEAK_WORDS || "").split(/\s+/).filter(Boolean);
}

export function loadConfig(env: Env = process.env): Config {
  const { home, conf } = brainsConf(env);
  const cfgDir = join(home, ".config", "assistant");
  const machineConf = parseKeyValueConf(readIfExists(env.BRAIN_AUTO_MACHINE_CONF || join(cfgDir, "machine.conf")), home);
  const collectorsText = readIfExists(env.BRAIN_AUTO_COLLECTORS || join(cfgDir, "collectors.json"));
  const parsed = collectorsText ? (JSON.parse(collectorsText) as { collectors?: Record<string, CollectorSpec> }) : {};
  // Work Macs treat the personal brain as read-only: machine.conf (rendered by chezmoi) says so, and an
  // empty root makes every writer refuse. BRAIN_AUTO_PERSONAL_DIR (tests, scratch runs) overrides it.
  const personalReadOnly = machineConf.PERSONAL_BRAIN_READ_ONLY === "true";
  const machineId = env.BRAIN_AUTO_MACHINE_ID || machineConf.MACHINE_ID || "";
  if (!machineId) throw new Error("MACHINE_ID missing: expected ~/.config/assistant/machine.conf (rendered by chezmoi)");
  return {
    home,
    brains: {
      personal: env.BRAIN_AUTO_PERSONAL_DIR || (personalReadOnly ? "" : join(home, ".local", "share", "brain")),
      work: conf.WORK_BRAIN_DIR || "",
    },
    machineId,
    collectors: parsed.collectors ?? {},
    leakWords: (conf.LEAK_WORDS || "").split(/\s+/).filter(Boolean),
    stateDir: env.BRAIN_AUTO_STATE_DIR || join(home, ".local", "state", "assistant"),
  };
}

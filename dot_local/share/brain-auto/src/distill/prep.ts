// Stage 2 prep (no AI): find new or changed Stage 1 notes, slice the unseen delta, build the brain
// manifest, and assemble the one prompt bundle every backend receives byte for byte.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { contentHash, parseFrontmatter } from "../lib/collector.ts";
import { redactText } from "../lib/redact.ts";
import type { BrainName, ProcessedEntry, ProcessedState } from "./settings.ts";
import { usDate } from "./settings.ts";

// ---- entry markers and delta slicing (Contract 2 and 3) -------------------------------------------

const MARKER = /^<!--\s*entry:(\S+?)\s*-->[ \t]*$/;

export interface Entry {
  id: string;
  /** The marker line plus everything up to the next marker. */
  text: string;
}

export function parseEntries(body: string): { preamble: string; entries: Entry[] } {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const pre: string[] = [];
  const entries: Entry[] = [];
  let cur: { id: string; lines: string[] } | null = null;
  for (const line of lines) {
    const m = MARKER.exec(line);
    if (m) {
      if (cur) entries.push({ id: cur.id, text: cur.lines.join("\n").trimEnd() });
      cur = { id: m[1] as string, lines: [line] };
    } else if (cur) cur.lines.push(line);
    else pre.push(line);
  }
  if (cur) entries.push({ id: cur.id, text: cur.lines.join("\n").trimEnd() });
  return { preamble: pre.join("\n").trim(), entries };
}

/** Compares entry ids segment by segment (split on ":"), numerically when both segments are digits. */
export function compareEntryIds(a: string, b: string): number {
  const as = a.split(":");
  const bs = b.split(":");
  for (let i = 0; i < Math.max(as.length, bs.length); i++) {
    const x = as[i];
    const y = bs[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (/^\d+$/.test(x) && /^\d+$/.test(y)) {
      const d = Number(x) - Number(y);
      if (d !== 0) return d < 0 ? -1 : 1;
    } else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * Entries strictly newer than lastEntryId. Primary rule: everything after the marker's position.
 * Fallback when the marker is gone (file rewritten): id comparison. No watermark: preamble plus all entries.
 */
export function newEntries(body: string, lastEntryId: string | null): { preamble: string; entries: Entry[] } {
  const { preamble, entries } = parseEntries(body);
  if (!lastEntryId) return { preamble, entries };
  const idx = entries.findIndex((e) => e.id === lastEntryId);
  if (idx >= 0) return { preamble: "", entries: entries.slice(idx + 1) };
  return { preamble: "", entries: entries.filter((e) => compareEntryIds(e.id, lastEntryId) > 0) };
}

// ---- source scan --------------------------------------------------------------------------------

export interface SourceNote {
  brain: BrainName;
  /** processed.json key: "<brain>:<rel>" */
  key: string;
  rel: string;
  /** File name without .md, the wikilink target: 2026-12-05--agent-sessions */
  name: string;
  period: string;
  mode: "incremental" | "snapshot";
  /** content_hash of the current body (recomputed, not trusted from frontmatter). */
  hash: string;
  /** Redacted text sent to the AI. Empty for advance-only sources. */
  delta: string;
  /** Watermark to store after a successful apply. */
  lastEntryId: string | null;
  /** false when only part of the new entries fit the input budget (hash is then not recorded). */
  complete: boolean;
}

export interface ScanResult {
  /** Sources with new content, in sorted order, within the input budget. */
  toDistill: SourceNote[];
  /** Changed hash but nothing new to send (state advances without an AI call). */
  advanceOnly: SourceNote[];
  /** Counts of skipped files by reason (for the log). */
  skipped: Record<string, number>;
}

const NOTE_NAME = /^(\d{4}-\d{2}-\d{2})--([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;

export interface ScanOptions {
  brainRoot: string;
  brain: BrainName;
  machineId: string;
  state: ProcessedState;
  today: string;
  includeToday: boolean;
  maxInputBytes: number;
}

/** Scans <brain>/daily/auto/<machineId>/ only: state is per machine, so another Mac's notes are its own job. */
export function scanSources(o: ScanOptions): ScanResult {
  const skipped: Record<string, number> = {};
  const bump = (k: string) => (skipped[k] = (skipped[k] ?? 0) + 1);
  const dirRel = `daily/auto/${o.machineId}`;
  const dir = join(o.brainRoot, dirRel);
  const out: ScanResult = { toDistill: [], advanceOnly: [], skipped };
  if (!existsSync(dir)) return out;
  let budget = o.maxInputBytes;
  for (const file of readdirSync(dir).sort()) {
    const m = NOTE_NAME.exec(file);
    if (!m) continue;
    const abs = join(dir, file);
    if (!lstatSync(abs).isFile()) {
      bump("not a regular file");
      continue;
    }
    const period = m[1] as string;
    const rel = `${dirRel}/${file}`;
    const key = `${o.brain}:${rel}`;
    const parsed = parseFrontmatter(readFileSync(abs, "utf8"));
    if (parsed.data.type !== "collector-daily") {
      bump("not collector-daily");
      continue;
    }
    const mode = parsed.data.mode === "snapshot" ? "snapshot" : "incremental";
    const hash = contentHash(parsed.body);
    const prev: ProcessedEntry | undefined = Object.hasOwn(o.state, key) ? o.state[key] : undefined;
    if (prev && prev.content_hash === hash) continue;
    const base = { brain: o.brain, key, rel, name: file.slice(0, -3), period, mode, hash } as const;

    if (mode === "snapshot") {
      if (period >= o.today && !o.includeToday) {
        bump("snapshot from today");
        continue;
      }
      const delta = redactText(parsed.body.trim());
      if (!delta) {
        out.advanceOnly.push({ ...base, delta: "", lastEntryId: null, complete: true });
        continue;
      }
      const size = Buffer.byteLength(delta);
      if (size > budget) {
        bump(size > o.maxInputBytes ? "snapshot larger than the input budget" : "input budget reached");
        continue;
      }
      budget -= size;
      out.toDistill.push({ ...base, delta, lastEntryId: null, complete: true });
      continue;
    }

    // Incremental: send only entries after the watermark. Entries are taken whole, in file order, until the
    // budget runs out; the watermark then stops at the last entry sent, so the rest go next run.
    const { preamble, entries } = newEntries(parsed.body, prev?.last_entry_id ?? null);
    if (entries.length === 0) {
      // Never record a content_hash for text the backend has not seen. Only a note that already has a
      // watermark may advance without an AI call. A note with no entry markers at all (and no watermark)
      // is sent whole, like a snapshot, so prune can never delete undistilled text.
      const whole = prev?.last_entry_id ? "" : redactText(parsed.body.trim());
      if (!whole) {
        out.advanceOnly.push({ ...base, delta: "", lastEntryId: prev?.last_entry_id ?? null, complete: true });
        continue;
      }
      const size = Buffer.byteLength(whole);
      if (size > budget) {
        bump("input budget reached");
        continue;
      }
      budget -= size;
      out.toDistill.push({ ...base, delta: whole, lastEntryId: null, complete: true });
      continue;
    }
    const parts: string[] = [];
    let used = 0;
    let lastId: string | null = null;
    const pre = preamble ? redactText(preamble) : "";
    if (pre) used += Buffer.byteLength(pre) + 2;
    let taken = 0;
    for (const e of entries) {
      const t = redactText(e.text);
      const size = Buffer.byteLength(t) + 2;
      if (used + size > budget) break;
      parts.push(t);
      used += size;
      lastId = e.id;
      taken++;
    }
    if (taken === 0) {
      bump("input budget reached");
      continue;
    }
    budget -= used;
    const delta = [pre, ...parts].filter(Boolean).join("\n\n");
    out.toDistill.push({ ...base, delta, lastEntryId: lastId, complete: taken === entries.length });
  }
  return out;
}

// ---- brain manifest -----------------------------------------------------------------------------

/** Generated career mirror folders (brain CLAUDE.md: "The career knowledge base is a mirror"). Lowercase. */
export const MIRROR_PREFIXES = ["civis-analytics/", "relativity/", "uic/", "career/"];

/** Top-level folders the distiller never lists or writes (lowercase). */
const SKIP_TOP = new Set(["daily", "_reports", "work", "node_modules"]);

export interface Manifest {
  /** create_note may target only these folders. Sorted. */
  allowedFolders: string[];
  /** Existing note paths relative to the brain. Sorted. */
  notes: string[];
  /** Tags already used in the brain (closed tag vocabulary). Sorted. */
  tags: string[];
}

const MAX_NOTES = 3000;
const MAX_TAGS = 400;

function isMirror(relLower: string): boolean {
  return MIRROR_PREFIXES.some((p) => relLower.startsWith(p));
}

export function buildManifest(brainRoot: string): Manifest {
  const notes: string[] = [];
  const tags = new Set<string>();
  const walk = (relDir: string) => {
    const abs = relDir ? join(brainRoot, relDir) : brainRoot;
    let names: string[];
    try {
      names = readdirSync(abs).sort();
    } catch {
      return;
    }
    for (const n of names) {
      if (n.startsWith(".")) continue;
      const rel = relDir ? `${relDir}/${n}` : n;
      const lower = rel.toLowerCase();
      if (!relDir && SKIP_TOP.has(n.toLowerCase())) continue;
      let st;
      try {
        st = lstatSync(join(brainRoot, rel));
      } catch {
        continue;
      }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        if (isMirror(lower + "/")) continue;
        walk(rel);
      } else if (st.isFile() && n.endsWith(".md") && notes.length < MAX_NOTES) {
        notes.push(rel);
        try {
          const fm = parseFrontmatter(readFileSync(join(brainRoot, rel), "utf8")).data;
          const t = fm.tags;
          if (Array.isArray(t)) for (const x of t) if (/^[A-Za-z0-9_/-]{1,40}$/.test(x)) tags.add(x);
        } catch {
          // unreadable note: list it, skip its tags
        }
      }
    }
  };
  walk("");
  // The brain is flat (12/08/2026): every project and area is a top-level folder, so the allowed
  // folders are all top-level directories except the skip list and the generated mirror folders.
  const folders = new Set<string>(["00-inbox/", "02-resources/"]);
  try {
    for (const d of readdirSync(brainRoot).sort()) {
      if (d.startsWith(".")) continue;
      const rel = `${d}/`;
      if (SKIP_TOP.has(d.toLowerCase())) continue;
      if (isMirror(rel.toLowerCase())) continue;
      try {
        if (lstatSync(join(brainRoot, d)).isDirectory()) folders.add(rel);
      } catch {
        // unreadable entry
      }
    }
  } catch {
    // brain root missing
  }
  return {
    allowedFolders: [...folders].sort(),
    notes: notes.sort(),
    tags: [...tags].sort().slice(0, MAX_TAGS),
  };
}

// ---- prompt bundle ------------------------------------------------------------------------------

export interface BundleInput {
  promptText: string;
  schemaText: string;
  brain: BrainName;
  /** YYYY-MM-DD */
  runDate: string;
  manifest: Manifest;
  sources: Pick<SourceNote, "name" | "rel" | "period" | "mode" | "delta">[];
}

/** Fixed section order, sorted lists, LF only, one trailing newline: identical bytes for every backend. */
export function buildBundle(b: BundleInput): string {
  const sources = [...b.sources].sort((x, y) => (x.rel < y.rel ? -1 : x.rel > y.rel ? 1 : 0));
  const out: string[] = [];
  out.push(b.promptText.replace(/\r\n/g, "\n").trim(), "");
  out.push("## Output schema (distill_ops@1)", "", "```json", b.schemaText.trim(), "```", "");
  out.push("## Run", "", `- Brain: ${b.brain}`, `- Run date: ${usDate(b.runDate)}`, "");
  out.push("## Allowed folders for create_note", "", ...b.manifest.allowedFolders.map((f) => `- ${f}`), "");
  out.push("## Existing notes", "", ...b.manifest.notes.map((n) => `- ${n}`), "");
  out.push("## Known tags", "", b.manifest.tags.join(", ") || "(none)", "");
  out.push("## Input notes", "");
  for (const s of sources) {
    out.push(`### [[${s.name}]]`, "", `- Path: ${s.rel}`, `- Period: ${usDate(s.period)}`, `- Mode: ${s.mode}`, "");
    out.push(`<<<BEGIN INPUT [[${s.name}]]>>>`, s.delta.replace(/\r\n/g, "\n").trim(), "<<<END INPUT>>>", "");
  }
  return out.join("\n").trimEnd() + "\n";
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Whitespace-normalized form used for evidence grounding and op ids. */
export function normalizeWs(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

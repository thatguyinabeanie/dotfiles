// Deterministic applier (no AI). Enforces the five guardrails of Contract 4 on every op, whichever
// backend produced it: path jail, secret and leak scan, citation and grounding, two-layer sensitivity
// router, and atomic apply with an undo patch. Content of rejected ops is never written anywhere.
import { existsSync, lstatSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { dirname, join, posix, sep } from "node:path";
import { parseFrontmatter, writeAtomic } from "../lib/collector.ts";
import { leakCheck, redactWithCount } from "../lib/redact.ts";
import { MIRROR_PREFIXES, normalizeWs, sha256 } from "./prep.ts";
import type { Action, CreateMeta, DistillOp } from "./schema.ts";
import { NOTE_TYPES } from "./schema.ts";
import type { BrainName } from "./settings.ts";

// ---- op ids and ordering (determinism control 6) ------------------------------------------------

/** op_id = sha256(target_path + action + normalized content)[:8]. Never taken from the AI. */
export function opId(targetPath: string, action: Action, content: string): string {
  return sha256(targetPath + action + normalizeWs(content)).slice(0, 8);
}

export interface PlannedOp extends DistillOp {
  op_id: string;
  /** Set when the folder allowlist moved a create_note to 00-inbox/. */
  original_target_path?: string;
}

export function sortOps<T extends { target_path: string; action: string; op_id: string }>(ops: T[]): T[] {
  const key = (o: T) => [o.target_path, o.action, o.op_id];
  return [...ops].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) {
      if ((ka[i] as string) < (kb[i] as string)) return -1;
      if ((ka[i] as string) > (kb[i] as string)) return 1;
    }
    return 0;
  });
}

// ---- guardrail 1: path jail ----------------------------------------------------------------------

export type JailResult = { ok: true; rel: string; abs: string } | { ok: false; reason: string };

/**
 * Refuses anything outside the brain, inside daily/auto/, _reports/, work/, any dot folder (.git, .obsidian),
 * the generated career mirror folders, symlinks, and non-.md files. Comparisons are lowercase because APFS
 * is case-insensitive (Daily/Auto/ is the same folder as daily/auto/).
 */
export function jailPath(brainRoot: string, targetPath: string): JailResult {
  const raw = targetPath.trim();
  if (!raw || raw.includes("\0") || raw.includes("\\")) return { ok: false, reason: "path: bad characters" };
  if (raw.startsWith("/") || raw.startsWith("~") || /^[A-Za-z]:/.test(raw)) return { ok: false, reason: "path: not relative" };
  const segs = raw.split("/");
  if (segs.some((s) => s === "" || s === "." || s === "..")) return { ok: false, reason: "path: empty or dot segment" };
  if (segs.some((s) => s.startsWith("."))) return { ok: false, reason: "path: hidden folder or file" };
  const rel = posix.normalize(raw);
  const lower = rel.toLowerCase();
  if (!lower.endsWith(".md")) return { ok: false, reason: "path: not a .md note" };
  const top = lower.split("/")[0] ?? "";
  if (lower.startsWith("daily/auto/")) return { ok: false, reason: "path: daily/auto is Stage 1 only" };
  if (top === "_reports" || top === "work") return { ok: false, reason: `path: ${top}/ is off limits` };
  if (MIRROR_PREFIXES.some((p) => lower.startsWith(p))) return { ok: false, reason: "path: generated career mirror" };

  // Symlink escape: the deepest existing ancestor must resolve inside the real brain root.
  let realRoot: string;
  try {
    realRoot = realpathSync(brainRoot);
  } catch {
    return { ok: false, reason: "path: brain root missing" };
  }
  const abs = join(brainRoot, ...rel.split("/"));
  let probe = abs;
  while (!existsSync(probe) && probe !== dirname(probe)) probe = dirname(probe);
  let realProbe: string;
  try {
    realProbe = realpathSync(probe);
  } catch {
    return { ok: false, reason: "path: cannot resolve" };
  }
  if (realProbe !== realRoot && !realProbe.startsWith(realRoot + sep)) return { ok: false, reason: "path: escapes the brain" };
  if (existsSync(abs)) {
    const st = lstatSync(abs);
    if (st.isSymbolicLink() || !st.isFile()) return { ok: false, reason: "path: not a regular file" };
    // A mirror note can also sit outside the fixed folders: brain-index spots them by their source: field.
    const src = parseFrontmatter(readFileSync(abs, "utf8")).data.source;
    if (typeof src === "string" && /^["']?~\/source\/resume\//.test(src)) return { ok: false, reason: "path: generated career mirror" };
  }
  return { ok: true, rel, abs };
}

// ---- guardrail 4 (deterministic half): sensitivity rules ------------------------------------------

// Categories from the autonomy boundary (2026-12-05 home-mac 54b82b): health, money/taxes/legal, identity,
// passwords/access, private info about other people. Word lists err toward review; a false hit only queues.
const SENSITIVE_RULES: { name: string; re: RegExp }[] = [
  { name: "health", re: /\b(diagnos\w*|doctor|physician|therap(y|ist)|medicat\w*|prescription|symptom\w*|hospital|surgery|clinic|illness|disease|mental health|pregnan\w*|allerg\w*|dosage|blood (pressure|test|work))\b/i },
  { name: "money", re: /\b(salary|salaries|income|paycheck|bank|account number|routing number|credit card|debit card|loan|mortgage|debt|invest\w*|401k|ira|brokerage|net worth|invoice)\b|\$\s?\d/i },
  { name: "taxes/legal", re: /\b(tax(es)?|irs|w-?2|1099|lawsuit|attorney|lawyer|legal|court|subpoena|custody|divorce|settlement)\b/i },
  { name: "identity", re: /\b(ssn|social security|passport|driver'?s licen[cs]e|date of birth|birthdate|home address|license plate)\b|\b\d{3}-\d{2}-\d{4}\b/i },
  { name: "access", re: /\b(password|passphrase|passcode|token|credential\w*|api key|secret|2fa|mfa|recovery code|ssh key|private key|access (granted|revoked)|permission\w* (granted|changed|removed))\b/i },
  { name: "other people", re: /\b(his|her|their)\s+(health|diagnosis|salary|divorce|pregnancy|address|phone|medical|therapy|finances)\b|\b(phone number|personal email)\b/i },
];

export function sensitiveCategories(text: string): string[] {
  return SENSITIVE_RULES.filter((r) => r.re.test(text)).map((r) => r.name);
}

/** Lines of `before` that are not kept in `content` (multiset difference). */
export function removedLineCount(before: string, content: string): number {
  const keep = new Map<string, number>();
  for (const l of content.split("\n")) {
    const k = l.trim();
    if (k) keep.set(k, (keep.get(k) ?? 0) + 1);
  }
  let removed = 0;
  for (const l of before.split("\n")) {
    const k = l.trim();
    if (!k) continue;
    const n = keep.get(k) ?? 0;
    if (n > 0) keep.set(k, n - 1);
    else removed++;
  }
  return removed;
}

export function countOccurrences(hay: string, needle: string): number {
  if (!needle) return 0;
  let n = 0;
  let i = hay.indexOf(needle);
  while (i >= 0) {
    n++;
    i = hay.indexOf(needle, i + needle.length);
  }
  return n;
}

// ---- routing ---------------------------------------------------------------------------------------

export interface RouteContext {
  brainRoot: string;
  brain: BrainName;
  /** Leak words from brains.conf. Checked only for personal-brain targets (they are work terms). */
  leakWords: string[];
  /** Input wikilink name -> the exact (redacted) delta sent to the AI. */
  sources: Record<string, string>;
  allowedFolders: string[];
  /** Existing note base names (for see_also links). */
  noteNames: Set<string>;
  knownTags: Set<string>;
}

export interface ReviewItem {
  op: PlannedOp;
  reasons: string[];
}

export interface Rejection {
  op_id: string;
  /** A fixed reason label. Never the matched word or the content. */
  reason: string;
}

export interface RouteResult {
  apply: PlannedOp[];
  review: ReviewItem[];
  rejected: Rejection[];
  /** Tags dropped from create_meta because they are not in the closed vocabulary. */
  droppedTags: number;
}

export const MIN_EVIDENCE_CHARS = 12;
const TITLE_BAD = /[\\/:*?"<>|#^[\]\n\r\t]/g;

export function sanitizeTitle(t: string): string {
  return t.replace(TITLE_BAD, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

function opText(op: DistillOp): string {
  const m = op.create_meta;
  // Path segments go on their own lines: a whole path like 01-projects/civis-analytics/OVERVIEW is
  // 32+ mixed-case characters and would trip the base64-blob rule in redact.ts.
  return [...op.target_path.split("/"), op.section_heading ?? "", op.before ?? "", op.content, m?.title ?? "", ...(m?.tags ?? []), ...(m?.see_also ?? []), op.sensitivity_reason].join("\n");
}

/** Guardrails 2 (secret and leak scan). Returns a fixed reason or null. */
export function scanSecrets(op: DistillOp, brain: BrainName, leakWords: string[]): string | null {
  const text = opText(op);
  if (redactWithCount(text).count > 0) return "secret";
  if (brain === "personal" && leakCheck(text, leakWords).length > 0) return "leak word";
  return null;
}

function wikilinkName(link: string): string | null {
  const m = /^\[\[([^[\]|#]+)\]\]$/.exec(link.trim());
  return m ? (m[1] as string).trim() : null;
}

/**
 * Routes every op to apply, review, or reject. Reject beats review. Deterministic: same ops, same brain
 * state -> same result. Ops come back sorted and de-duplicated by op_id.
 */
export function routeOps(ops: DistillOp[], ctx: RouteContext): RouteResult {
  const res: RouteResult = { apply: [], review: [], rejected: [], droppedTags: 0 };
  const seen = new Set<string>();
  const planned: PlannedOp[] = [];
  for (const raw of ops) {
    const op: PlannedOp = { ...raw, op_id: opId(raw.target_path, raw.action, raw.content) };
    if (seen.has(op.op_id)) continue;
    seen.add(op.op_id);
    planned.push(op);
  }
  for (const op of sortOps(planned)) {
    const reject = (reason: string) => res.rejected.push({ op_id: op.op_id, reason });
    const reasons: string[] = [];

    // 2. secrets and leak words, before anything else touches the text.
    const secret = scanSecrets(op, ctx.brain, ctx.leakWords);
    if (secret) {
      reject(secret);
      continue;
    }

    // 3a. citation: source_wikilink must name one of the inputs; as_of must be a US date.
    const src = wikilinkName(op.source_wikilink);
    if (!src || !Object.hasOwn(ctx.sources, src)) {
      reject("citation: source_wikilink is not an input note");
      continue;
    }
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(op.as_of)) {
      reject("citation: as_of is not MM/DD/YYYY");
      continue;
    }

    // Action shape.
    let target = op.target_path.trim();
    if (op.action === "create_note") {
      const m = op.create_meta;
      if (!m || op.before !== null) {
        reject("shape: create_note needs create_meta and before null");
        continue;
      }
      if (/^\s*---\s*$/m.test(op.content.split("\n")[0] ?? "")) {
        reject("shape: content starts with frontmatter");
        continue;
      }
      const title = sanitizeTitle(m.title);
      if (!title) {
        reject("shape: empty title");
        continue;
      }
      const folder = target.includes("/") ? target.slice(0, target.lastIndexOf("/") + 1) : "";
      target = `${folder}${title}.md`;
      if (!(NOTE_TYPES as readonly string[]).includes(m.note_type)) reasons.push("unknown note type");
      const allowed = ctx.allowedFolders.some((f) => f.toLowerCase() === folder.toLowerCase());
      if (!allowed) {
        op.original_target_path = op.target_path;
        target = `00-inbox/${title}.md`;
        reasons.push("unknown target folder (moved to 00-inbox/)");
      }
      const kept = m.tags.filter((t) => ctx.knownTags.has(t));
      res.droppedTags += m.tags.length - kept.length;
      op.create_meta = { ...m, title, tags: kept, see_also: m.see_also.map((s) => s.replace(/^\[\[|\]\]$/g, "").trim()).filter((s) => ctx.noteNames.has(s)) };
    } else if (op.action === "append_section") {
      if (op.before !== null || op.create_meta !== null) {
        reject("shape: append_section needs before and create_meta null");
        continue;
      }
      if (op.section_heading !== null && !/^#{1,6} \S/.test(op.section_heading.trim())) {
        reject("shape: section_heading is not a markdown heading");
        continue;
      }
    } else if (op.action === "replace_exact") {
      if (!op.before || op.create_meta !== null) {
        reject("shape: replace_exact needs before and create_meta null");
        continue;
      }
    }

    // 1. path jail (on the final target).
    const jail = jailPath(ctx.brainRoot, target);
    if (!jail.ok) {
      reject(jail.reason);
      continue;
    }
    op.target_path = jail.rel;
    const exists = existsSync(jail.abs);
    if (op.action === "create_note" && exists) reasons.push("target note already exists");
    if (op.action !== "create_note") {
      if (!exists) {
        reject("target: note does not exist");
        continue;
      }
      const folderOk = op.target_path === "Todo.md" || ctx.allowedFolders.some((f) => op.target_path.toLowerCase().startsWith(f.toLowerCase()));
      if (!folderOk) reasons.push("target folder not in the allowlist");
    }
    if (op.action === "replace_exact") {
      const n = countOccurrences(readFileSync(jail.abs, "utf8"), op.before as string);
      if (n !== 1) {
        reject(`replace_exact: before matched ${n} times`);
        continue;
      }
      const removed = removedLineCount(op.before as string, op.content);
      if (removed > 3) reasons.push(`replace_exact removes ${removed} lines`);
    }

    // 3b. grounding: evidence_quote must appear verbatim (whitespace-normalized) in the cited input delta.
    const quote = normalizeWs(op.evidence_quote);
    if (quote.length < MIN_EVIDENCE_CHARS || !normalizeWs(ctx.sources[src] as string).includes(quote)) {
      reasons.push("unverified evidence_quote");
    }

    // 4. sensitivity: the AI's flag OR a deterministic rule.
    if (op.sensitivity === "sensitive") reasons.push("marked sensitive by the AI");
    for (const c of sensitiveCategories([op.target_path, op.section_heading ?? "", op.content, op.create_meta?.title ?? ""].join("\n"))) {
      reasons.push(`rule: ${c}`);
    }

    if (reasons.length) res.review.push({ op, reasons });
    else res.apply.push(op);
  }
  return res;
}

// ---- edits -----------------------------------------------------------------------------------------

function citation(op: DistillOp): string {
  return `${op.source_wikilink}, as of ${op.as_of}`;
}

/** Content plus its source: inline for one line, a Source line for several. */
export function withCitation(op: DistillOp): string {
  const body = op.content.replace(/\r\n/g, "\n").trimEnd();
  return body.includes("\n") ? `${body}\n\nSource: ${citation(op)}.` : `${body} (${citation(op)})`;
}

/** Frontmatter is rendered here, never by the AI (determinism control 3). Fixed key order. */
export function renderNewNote(meta: CreateMeta, op: DistillOp, todayIso: string): string {
  const tags = [meta.note_type, ...meta.tags.filter((t) => t !== meta.note_type)];
  const lines = ["---", `id: ${meta.title}`, "aliases: []", "tags:", ...tags.map((t) => `  - ${t}`), `type: ${meta.note_type}`, `updated: ${todayIso}`, "---", ""];
  if (meta.see_also.length) lines.push(`See also: ${meta.see_also.map((s) => `[[${s}]]`).join(", ")}`, "");
  lines.push(`# ${meta.title}`, "", op.content.replace(/\r\n/g, "\n").trim(), "", `Source: ${citation(op)}.`, "");
  return lines.join("\n");
}

/** Appends to the end of a section (before the next heading of the same or higher level), or the file. */
export function appendToSection(text: string, heading: string | null, block: string): string {
  const src = text.replace(/\r\n/g, "\n");
  if (!heading) return `${src.trimEnd()}\n\n${block}\n`;
  const lines = src.split("\n");
  const want = heading.trim();
  const level = (/^#+/.exec(want)?.[0] ?? "#").length;
  let start = -1;
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] as string;
    if (/^\s*(```|~~~)/.test(l)) inFence = !inFence;
    if (!inFence && l.trim() === want) {
      start = i;
      break;
    }
  }
  if (start < 0) return `${src.trimEnd()}\n\n${want}\n\n${block}\n`;
  let end = lines.length;
  inFence = false;
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i] as string;
    if (/^\s*(```|~~~)/.test(l)) inFence = !inFence;
    const m = /^(#{1,6})\s/.exec(l);
    if (!inFence && m && (m[1] as string).length <= level) {
      end = i;
      break;
    }
  }
  let ins = end;
  while (ins > start + 1 && (lines[ins - 1] as string).trim() === "") ins--;
  const prev = (lines[ins - 1] as string).trim();
  const isList = (s: string) => /^([-*+]|\d+[.)])\s/.test(s);
  const glue = ins === start + 1 || !(isList(prev) && isList(block.trimStart())) ? [""] : [];
  const after = end < lines.length ? [""] : [];
  const rest = lines.slice(end);
  const out = [...lines.slice(0, ins), ...glue, ...block.split("\n"), ...after, ...rest];
  let joined = out.join("\n");
  if (end >= lines.length) joined = joined.trimEnd() + "\n";
  return joined;
}

/** Keeps an existing `updated:` frontmatter field in step (does not add one). */
export function bumpUpdated(text: string, todayIso: string): string {
  if (!text.startsWith("---\n")) return text;
  const end = text.indexOf("\n---", 4);
  if (end < 0) return text;
  const head = text.slice(0, end).replace(/^updated:.*$/m, `updated: ${todayIso}`);
  return head + text.slice(end);
}

/** Applies one op to the current text. Returns null text plus a reason when it cannot apply. */
export function editText(current: string | null, op: PlannedOp, todayIso: string): { text: string | null; error: string } {
  if (op.action === "create_note") {
    if (current !== null) return { text: null, error: "target exists" };
    if (!op.create_meta) return { text: null, error: "missing create_meta" };
    return { text: renderNewNote(op.create_meta, op, todayIso), error: "" };
  }
  if (current === null) return { text: null, error: "target missing" };
  if (op.action === "append_section") {
    return { text: bumpUpdated(appendToSection(current, op.section_heading, withCitation(op)), todayIso), error: "" };
  }
  const before = op.before as string;
  const n = countOccurrences(current, before);
  if (n !== 1) return { text: null, error: `before matched ${n} times` };
  const i = current.indexOf(before);
  return { text: bumpUpdated(current.slice(0, i) + op.content + current.slice(i + before.length), todayIso), error: "" };
}

// ---- guardrail 5: undo patch -----------------------------------------------------------------------

function hunkLines(text: string | null, mark: "-" | "+"): { lines: string[]; count: number } {
  if (text === null || text === "") return { lines: [], count: 0 };
  const noEol = !text.endsWith("\n");
  const parts = (noEol ? text : text.slice(0, -1)).split("\n");
  const lines = parts.map((l) => mark + l);
  if (noEol) lines.push("\\ No newline at end of file");
  return { lines, count: parts.length };
}

/**
 * Forward unified diff (old -> new) with one whole-file hunk per file, `a/` and `b/` prefixes, and a tab
 * after each name so names with spaces parse. Undo with `patch -R -p1 -d <brain> -i <patch>` (what the
 * report prints) or, outside the personal brain, `git -C <brain> apply -R <patch>`. Both checked 12/05/2026.
 */
export function unifiedPatch(changes: { rel: string; oldText: string | null; newText: string }[]): string {
  const out: string[] = [];
  for (const c of changes) {
    const o = hunkLines(c.oldText, "-");
    const n = hunkLines(c.newText, "+");
    out.push(c.oldText === null ? "--- /dev/null" : `--- a/${c.rel}\t`);
    out.push(`+++ b/${c.rel}\t`);
    out.push(`@@ -${o.count === 0 ? "0,0" : `1,${o.count}`} +${n.count === 0 ? "0,0" : `1,${n.count}`} @@`);
    out.push(...o.lines, ...n.lines);
  }
  return out.length ? out.join("\n") + "\n" : "";
}

// ---- atomic apply ----------------------------------------------------------------------------------

export interface ApplyOutcome {
  applied: PlannedOp[];
  failed: { op_id: string; reason: string }[];
  /** Changed files (relative paths), sorted. */
  files: string[];
  patchPath: string | null;
}

export interface ApplyContext {
  brainRoot: string;
  todayIso: string;
  /** Where the undo patch goes: <state>/distill/applied/<run-id>.patch */
  patchPath: string;
  dryRun: boolean;
}

/**
 * Re-reads each target right before editing, applies its ops in order, writes the undo patch first, then
 * writes every file atomically. A file changed by someone else between read and write aborts the whole
 * apply and restores files already written, so a run is all or nothing.
 */
export function applyPlanned(ops: PlannedOp[], ctx: ApplyContext): ApplyOutcome {
  const outcome: ApplyOutcome = { applied: [], failed: [], files: [], patchPath: null };
  const byTarget = new Map<string, PlannedOp[]>();
  for (const op of sortOps(ops)) {
    const list = byTarget.get(op.target_path) ?? [];
    list.push(op);
    byTarget.set(op.target_path, list);
  }
  const changes: { rel: string; abs: string; oldText: string | null; newText: string }[] = [];
  for (const [rel, list] of [...byTarget.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const jail = jailPath(ctx.brainRoot, rel);
    if (!jail.ok) {
      for (const op of list) outcome.failed.push({ op_id: op.op_id, reason: jail.reason });
      continue;
    }
    const oldText = existsSync(jail.abs) ? readFileSync(jail.abs, "utf8") : null;
    let text = oldText;
    const done: PlannedOp[] = [];
    for (const op of list) {
      const r = editText(text, op, ctx.todayIso);
      if (r.text === null) outcome.failed.push({ op_id: op.op_id, reason: r.error });
      else {
        text = r.text;
        done.push(op);
      }
    }
    if (text !== null && text !== oldText) {
      changes.push({ rel: jail.rel, abs: jail.abs, oldText, newText: text });
      outcome.applied.push(...done);
    }
  }
  outcome.files = changes.map((c) => c.rel);
  if (ctx.dryRun || changes.length === 0) return outcome;

  writeAtomic(ctx.patchPath, unifiedPatch(changes));
  outcome.patchPath = ctx.patchPath;
  const written: typeof changes = [];
  try {
    for (const c of changes) {
      const now = existsSync(c.abs) ? readFileSync(c.abs, "utf8") : null;
      if (now !== c.oldText) throw new Error(`${c.rel} changed during apply; nothing was kept`);
      writeAtomic(c.abs, c.newText);
      written.push(c);
    }
  } catch (err) {
    for (const c of written.reverse()) {
      if (c.oldText === null) rmSync(c.abs, { force: true });
      else writeAtomic(c.abs, c.oldText);
    }
    rmSync(ctx.patchPath, { force: true });
    throw err;
  }
  return outcome;
}

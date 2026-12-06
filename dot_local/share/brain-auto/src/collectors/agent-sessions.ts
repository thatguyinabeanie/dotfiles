// collect agent-sessions: redacted user prompts and assistant replies from local AI agent transcripts.
// No AI is involved. Readers are pluggable (see READERS); each turns one transcript line into an Entry.
//   claude: ~/.claude/projects/*/*.jsonl. Human-text rules are ported from dot_local/bin/executable_unanswered-scan
//           (human_text, clean_user_text) and dot_local/lib/claude-digest.sh (harness-injected tags).
//   agy:    ~/.gemini/antigravity-cli/brain/*/.system_generated/logs/transcript.jsonl. Shape checked against real
//           files on 12/05/2026: user turns are source USER_EXPLICIT / type USER_INPUT with the text inside
//           <USER_REQUEST>, replies are source MODEL / type PLANNER_RESPONSE with a non-empty `content`.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { redactText } from "../lib/redact.ts";
import {
  appendEntries,
  backfillDays,
  collapse,
  daysBefore,
  localDate,
  localHm,
  neutralizeMarkers,
  parseTime,
  readCursors,
  sourcePaths,
  truncate,
  utcIso,
  writeCursors,
  type CollectContext,
  type CollectResult,
  type Entry,
  type Sources,
} from "./shared.ts";

export const SLUG = "agent-sessions";
const DEFAULT_BACKFILL_DAYS = 7;
const USER_MAX = 1500;
const ASSISTANT_MAX = 600;

// ---- readers ------------------------------------------------------------------------------------

export interface TranscriptFile {
  path: string;
  /** First 8 chars of the session id, used in entry markers. */
  session: string;
  /** Short project label, or "". */
  project: string;
}

export interface Reader {
  agent: string;
  files(src: Sources): TranscriptFile[];
  /** One parsed JSON line to an Entry, or null when the line is not a user or assistant message. `lineNo` is 0-based. */
  parse(obj: Record<string, unknown>, file: TranscriptFile, lineNo: number): Entry | null;
}

function dirs(path: string): string[] {
  try {
    return readdirSync(path, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  } catch {
    return [];
  }
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

// Harness-injected text that is not something the user typed (same list as claude-digest.sh and unanswered-scan).
const INJECTED = /^<(command-|local-command|task-notification|bash-|user-prompt-submit)|^\[Request interrupted/;
const SYSTEM_REMINDER = /<system-reminder[^>]*>[\s\S]*?<\/system-reminder[^>]*>/g;
const CROSS_SESSION = /<cross-session-message[\s\S]*?<\/cross-session-message>/g;
const HOOK_TAGS = /<[a-z-]+-hook>[\s\S]*?<\/[a-z-]+-hook>/g;

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => asRecord(b))
      .filter((b): b is Record<string, unknown> => !!b && b.type === "text")
      .map((b) => (typeof b.text === "string" ? b.text : ""))
      .join("\n");
  }
  return "";
}

/** Text of a real user message, or null. Real = typed by the user, not harness, peer, or tool output. */
export function claudeHumanText(d: Record<string, unknown>): string | null {
  if (d.type !== "user" || d.isSidechain || d.isMeta) return null;
  const origin = asRecord(d.origin);
  const kind = origin ? origin.kind : undefined;
  const turn = d.turnOrigin;
  // Newer transcripts say who sent it. Older ones have neither field, so fall back to the text filter.
  if (kind !== undefined && kind !== null && kind !== "human") return null;
  if (turn !== undefined && turn !== null && turn !== "human") return null;
  const raw = textOf(asRecord(d.message)?.content);
  const t = collapse(raw.replace(SYSTEM_REMINDER, "").replace(CROSS_SESSION, "").replace(HOOK_TAGS, ""));
  if (!t || INJECTED.test(t)) return null;
  return t;
}

function claudeAssistantText(d: Record<string, unknown>): string | null {
  if (d.type !== "assistant" || d.isSidechain || d.isMeta || d.isApiErrorMessage) return null;
  const t = collapse(textOf(asRecord(d.message)?.content));
  return t || null;
}

function projectLabel(dirName: string): string {
  return dirName.replace(/^-Users-[^-]+-?/, "").replace(/^-+/, "") || "~";
}

function makeEntry(agent: string, file: TranscriptFile, ts: Date, idx: number, role: "user" | "assistant", text: string): Entry {
  // Redact the whole text first, then cut, so a secret is never split by the length cap.
  const body = truncate(redactText(text), role === "user" ? USER_MAX : ASSISTANT_MAX);
  const label = file.project ? `${agent} ${file.session} ${file.project}` : `${agent} ${file.session}`;
  return {
    iso: utcIso(ts),
    agent,
    session: file.session,
    idx,
    text: neutralizeMarkers(`**${localHm(ts)}** [${label}] ${role}: ${body}`),
  };
}

export const claudeReader: Reader = {
  agent: "claude",
  files(src) {
    const out: TranscriptFile[] = [];
    for (const dir of dirs(src.claudeProjects)) {
      let names: string[] = [];
      try {
        names = readdirSync(join(src.claudeProjects, dir)).filter((n) => n.endsWith(".jsonl")).sort();
      } catch {
        continue;
      }
      for (const n of names) out.push({ path: join(src.claudeProjects, dir, n), session: n.slice(0, 8), project: projectLabel(dir) });
    }
    return out;
  },
  parse(d, file, lineNo) {
    const ts = parseTime(d.timestamp);
    if (!ts) return null;
    const human = claudeHumanText(d);
    if (human) return makeEntry("claude", file, ts, lineNo, "user", human);
    const reply = claudeAssistantText(d);
    if (reply) return makeEntry("claude", file, ts, lineNo, "assistant", reply);
    return null;
  },
};

const AGY_REQUEST = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/;

export const agyReader: Reader = {
  agent: "agy",
  files(src) {
    const out: TranscriptFile[] = [];
    for (const dir of dirs(src.agyBrain)) {
      const path = join(src.agyBrain, dir, ".system_generated", "logs", "transcript.jsonl");
      if (existsSync(path)) out.push({ path, session: dir.slice(0, 8), project: "" });
    }
    return out;
  },
  parse(d, file) {
    // Only finished turns count; RUNNING, CANCELED, ERROR and INVALID are skipped.
    if (d.status !== "DONE") return null;
    const ts = parseTime(d.created_at);
    const idx = typeof d.step_index === "number" && Number.isInteger(d.step_index) ? d.step_index : null;
    if (!ts || idx === null || typeof d.content !== "string") return null;
    if (d.source === "USER_EXPLICIT" && d.type === "USER_INPUT") {
      const m = AGY_REQUEST.exec(d.content);
      const t = m ? collapse(m[1] ?? "") : "";
      return t ? makeEntry("agy", file, ts, idx, "user", t) : null;
    }
    // GENERIC tool output, thinking and tool_calls are never read: only the reply content is.
    if (d.source === "MODEL" && d.type === "PLANNER_RESPONSE") {
      const t = collapse(d.content);
      return t ? makeEntry("agy", file, ts, idx, "assistant", t) : null;
    }
    return null;
  },
};

/** Add a reader here to support another agent (codex, opencode, gemini). */
export const READERS: Reader[] = [claudeReader, agyReader];

// ---- reading with cursors -----------------------------------------------------------------------

export interface FileCursor {
  /** Bytes already consumed (always on a line boundary). */
  offset: number;
  /** Complete lines already consumed; this is the `idx` of the next claude entry. */
  lines: number;
}

export interface ReadResult {
  entries: Entry[];
  cursor: FileCursor;
}

/** Reads complete lines after the cursor. A trailing partial line is left for the next run. */
export function readNewLines(reader: Reader, file: TranscriptFile, start: FileCursor, notBefore: Date | null): ReadResult {
  const buf = readFileSync(file.path);
  let offset = start.offset;
  let lineNo = start.lines;
  const entries: Entry[] = [];
  while (offset < buf.length) {
    const nl = buf.indexOf(0x0a, offset);
    const end = nl < 0 ? buf.length : nl;
    const raw = buf.subarray(offset, end).toString("utf8");
    let obj: unknown;
    let ok = true;
    try {
      obj = raw.trim() ? JSON.parse(raw) : null;
    } catch {
      ok = false;
    }
    // An unterminated last line that does not parse is still being written: stop before it.
    if (nl < 0 && !ok) break;
    const rec = ok ? asRecord(obj) : null;
    if (rec) {
      const e = reader.parse(rec, file, lineNo);
      if (e && (!notBefore || new Date(e.iso) >= notBefore)) entries.push(e);
    }
    offset = nl < 0 ? buf.length : nl + 1;
    lineNo++;
  }
  return { entries, cursor: { offset, lines: lineNo } };
}

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export async function collectAgentSessions(ctx: CollectContext, readers: Reader[] = READERS): Promise<CollectResult> {
  const { config: cfg, env, now, args } = ctx;
  const dryRun = args.includes("--dry-run");
  const backfill = startOfLocalDay(daysBefore(now, backfillDays(args, DEFAULT_BACKFILL_DAYS)));
  const src = sourcePaths(cfg, env);
  const cursors = readCursors<FileCursor>(cfg, SLUG);
  const next: Record<string, FileCursor> = { ...cursors };
  const fresh: Entry[] = [];
  let files = 0;

  for (const reader of readers) {
    for (const file of reader.files(src)) {
      const key = `${reader.agent}:${file.path}`;
      let size: number;
      let mtime: number;
      try {
        const st = statSync(file.path);
        size = st.size;
        mtime = st.mtimeMs;
      } catch {
        continue;
      }
      const prev = cursors[key];
      // A file that shrank was rewritten: start over (entry markers keep the note free of duplicates).
      const known = prev && prev.offset <= size ? prev : null;
      // A file never seen before is only read when it changed inside the backfill window.
      if (!known && mtime < backfill.getTime()) continue;
      if (known && known.offset === size) continue;
      const res = readNewLines(reader, file, known ?? { offset: 0, lines: 0 }, known ? null : backfill);
      files++;
      fresh.push(...res.entries);
      next[key] = res.cursor;
    }
  }

  const byDay = new Map<string, Entry[]>();
  for (const e of fresh) {
    const day = localDate(new Date(e.iso));
    byDay.set(day, [...(byDay.get(day) ?? []), e]);
  }
  let added = 0;
  if (!dryRun) {
    // Notes first, cursors second: a crash in between only repeats work, and entry markers dedupe it.
    for (const [day, entries] of [...byDay.entries()].sort()) {
      added += await appendEntries(cfg, SLUG, day, `Agent sessions: ${day}`, entries, now);
    }
    writeCursors(cfg, SLUG, next);
  } else {
    added = fresh.length;
  }
  const by = (a: string) => fresh.filter((e) => e.agent === a).length;
  return {
    summary: `agent-sessions: ${added} new entries (${by("claude")} claude, ${by("agy")} agy) from ${files} changed transcript(s) across ${byDay.size} day(s)${dryRun ? " [dry run]" : ""}`,
  };
}

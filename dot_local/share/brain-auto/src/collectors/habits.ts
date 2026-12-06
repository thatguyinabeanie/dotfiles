// collect habits (snapshot): per local day, timestamps and counts of Claude prompts, agy prompts and commits.
// Only timestamps and counts are read or kept. Message text is inspected in memory to tell human prompts
// from harness-injected entries and is never written.
// The optional CSV ($WORK_BRAIN_DIR/feeds/habits/daily.csv) keeps the exact format and counting rules of
// dot_local/bin/executable_habits-collect, so both tools can update the same file.
import { chmodSync, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { upsertCollectorNote, writeAtomic } from "../lib/collector.ts";
import { agyReader } from "./agent-sessions.ts";
import { globalGitEmail, listRepos, repoCommits } from "./git-activity.ts";
import {
  backfillDays,
  daysBefore,
  localDate,
  localHm,
  parseTime,
  sourcePaths,
  type CollectContext,
  type CollectResult,
} from "./shared.ts";

export const SLUG = "habits";
const DEFAULT_DAYS = 2;

export const CSV_COLUMNS = ["date", "first_activity", "last_activity", "active_hours", "claude_sessions", "claude_prompts", "commits", "shell_commands_count"] as const;
export type CsvRow = Record<(typeof CSV_COLUMNS)[number], string>;

interface Event {
  at: Date;
  session: string;
}

// Entries Claude Code injects as "user" lines that are not typed by the human (habits-collect HARNESS_PREFIX / SYSREM).
const HARNESS_PREFIX = /^<(command-|local-command|task-notification|bash-|user-prompt-submit)|^\[Request interrupted/;
const SYSREM = /<system-reminder>[\s\S]*?<\/system-reminder>|<[a-z-]+-hook>[\s\S]*?<\/[a-z-]+-hook>/g;

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function jsonlFiles(projects: string): string[] {
  const out: string[] = [];
  try {
    for (const dir of readdirSync(projects, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      for (const n of readdirSync(join(projects, dir.name))) if (n.endsWith(".jsonl")) out.push(join(projects, dir.name, n));
    }
  } catch {
    // no projects directory: no events
  }
  return out.sort();
}

/** Human prompts at or after `since` (a local midnight). Same filter as habits-collect claude_events. */
export function claudePrompts(projects: string, since: Date): Event[] {
  const margin = startOfDay(daysBefore(since, 1)).getTime();
  const out: Event[] = [];
  for (const path of jsonlFiles(projects)) {
    try {
      if (statSync(path).mtimeMs < margin) continue; // transcripts are only modified after their last message
      const session = (path.split("/").pop() ?? "").replace(/\.jsonl$/, "");
      for (const line of readFileSync(path, "utf8").split("\n")) {
        if (!line.replace(/ /g, "").includes('"type":"user"')) continue;
        let o: Record<string, unknown>;
        try {
          o = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (o.type !== "user" || o.isSidechain || o.isMeta) continue;
        const msg = o.message as { content?: unknown } | undefined;
        let c = msg?.content;
        if (Array.isArray(c)) {
          c = c
            .filter((b) => b && typeof b === "object" && (b as { type?: unknown }).type === "text")
            .map((b) => String((b as { text?: unknown }).text ?? ""))
            .join("\n");
        }
        if (typeof c !== "string") continue;
        const t = c.replace(SYSREM, "").trim();
        if (!t || HARNESS_PREFIX.test(t)) continue;
        const at = parseTime(o.timestamp);
        if (at && at >= since) out.push({ at, session });
      }
    } catch {
      continue;
    }
  }
  return out;
}

/** agy user prompts at or after `since`, using the same reader as agent-sessions. */
export function agyPrompts(agyBrain: string, since: Date): Event[] {
  const out: Event[] = [];
  const margin = startOfDay(daysBefore(since, 1)).getTime();
  for (const file of agyReader.files({ claudeProjects: "", agyBrain, sourceDir: "" })) {
    try {
      if (statSync(file.path).mtimeMs < margin) continue;
      for (const line of readFileSync(file.path, "utf8").split("\n")) {
        if (!line.includes("USER_INPUT")) continue;
        let o: Record<string, unknown>;
        try {
          o = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (o.source !== "USER_EXPLICIT" || o.type !== "USER_INPUT") continue;
        const e = agyReader.parse(o, file, 0);
        if (e) {
          const at = new Date(e.iso);
          if (at >= since) out.push({ at, session: file.session });
        }
      }
    } catch {
      continue;
    }
  }
  return out;
}

/** Date of the oldest Claude prompt timestamp (first lines of each transcript only; cheap). */
export function coverageStart(projects: string): Date | null {
  let best: Date | null = null;
  for (const path of jsonlFiles(projects)) {
    try {
      const head = readFileSync(path, "utf8").split("\n", 50);
      for (const line of head) {
        if (!line.includes('"timestamp"')) continue;
        const at = parseTime((JSON.parse(line) as { timestamp?: unknown }).timestamp);
        if (at) {
          const d = startOfDay(at);
          if (!best || d < best) best = d;
          break;
        }
      }
    } catch {
      continue;
    }
  }
  return best;
}

// ---- CSV ----------------------------------------------------------------------------------------

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] as string;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

export function readCsv(path: string): Record<string, CsvRow> {
  const rows: Record<string, CsvRow> = {};
  if (!existsSync(path)) return rows;
  const lines = readFileSync(path, "utf8").split(/\r?\n/).filter(Boolean);
  const header = parseCsvLine(lines[0] ?? "");
  for (const line of lines.slice(1)) {
    const cells = parseCsvLine(line);
    const row = Object.fromEntries(CSV_COLUMNS.map((c) => [c, cells[header.indexOf(c)] ?? ""])) as CsvRow;
    if (row.date) rows[row.date] = row;
  }
  return rows;
}

/** Same bytes habits-collect writes: header, rows sorted by date, CRLF line ends (Python csv default). */
export function renderCsv(rows: Record<string, CsvRow>): string {
  const q = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [CSV_COLUMNS.join(",")];
  for (const k of Object.keys(rows).sort()) lines.push(CSV_COLUMNS.map((c) => q((rows[k] as CsvRow)[c])).join(","));
  return `${lines.join("\r\n")}\r\n`;
}

// ---- per-day snapshot ---------------------------------------------------------------------------

export interface DayStats {
  day: string;
  claude: Event[];
  agy: Event[];
  commits: Event[];
}

function hhmmMinMax(events: Event[]): { first: string; last: string; hours: number } {
  const sorted = [...events].sort((a, b) => a.at.getTime() - b.at.getTime());
  if (sorted.length === 0) return { first: "", last: "", hours: 0 };
  return {
    first: localHm((sorted[0] as Event).at),
    last: localHm((sorted[sorted.length - 1] as Event).at),
    hours: new Set(sorted.map((e) => e.at.getHours())).size,
  };
}

export function renderHabitsBody(s: DayStats): string {
  const all = [...s.claude, ...s.agy, ...s.commits];
  const m = hhmmMinMax(all);
  const sessions = (ev: Event[]) => new Set(ev.map((e) => e.session)).size;
  const lines = [
    `# Habits: ${s.day}`,
    "",
    "Counts and local times only (HH:MM). No message text is stored here.",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| First activity | ${m.first || "none"} |`,
    `| Last activity | ${m.last || "none"} |`,
    `| Active hours | ${m.hours} |`,
    `| Claude sessions | ${sessions(s.claude)} |`,
    `| Claude prompts | ${s.claude.length} |`,
    `| Agy sessions | ${sessions(s.agy)} |`,
    `| Agy prompts | ${s.agy.length} |`,
    `| Commits | ${s.commits.length} |`,
    "",
    "## By hour",
    "",
    "| Hour | Claude prompts | Agy prompts | Commits |",
    "| --- | --- | --- | --- |",
  ];
  const count = (ev: Event[], h: number) => ev.filter((e) => e.at.getHours() === h).length;
  for (let h = 0; h < 24; h++) {
    const c = [count(s.claude, h), count(s.agy, h), count(s.commits, h)];
    if (c.some((n) => n > 0)) lines.push(`| ${String(h).padStart(2, "0")}:00 | ${c.join(" | ")} |`);
  }
  return `${lines.join("\n")}\n`;
}

export async function collectHabits(ctx: CollectContext): Promise<CollectResult> {
  const { config: cfg, env, now, args } = ctx;
  const dryRun = args.includes("--dry-run");
  const days = backfillDays(args, DEFAULT_DAYS);
  const today = startOfDay(now);
  const since = daysBefore(today, days - 1);
  const src = sourcePaths(cfg, env);

  const claude = claudePrompts(src.claudeProjects, since);
  const agy = agyPrompts(src.agyBrain, since);
  const commits: Event[] = [];
  const email = globalGitEmail(env, cfg.home);
  if (email) {
    const seen = new Set<string>();
    const sinceEpoch = Math.floor(daysBefore(since, 1).getTime() / 1000);
    for (const repo of listRepos(src.sourceDir)) {
      for (const c of repoCommits(src.sourceDir, repo, email, sinceEpoch)) {
        const key = `${c.repo}\t${c.at}`;
        if (seen.has(key)) continue; // dedupe by (repo, author timestamp), as in habits-collect
        seen.add(key);
        const at = new Date(c.at * 1000);
        if (at >= since) commits.push({ at, session: c.repo });
      }
    }
  }

  const csvPath = cfg.brains.work ? join(cfg.brains.work, "feeds", "habits", "daily.csv") : "";
  const rows = csvPath ? readCsv(csvPath) : {};
  const cov = csvPath ? coverageStart(src.claudeProjects) : null;
  let notes = 0;
  let csvDays = 0;

  for (let i = 0; i < days; i++) {
    const dayDate = daysBefore(today, days - 1 - i);
    const day = localDate(dayDate);
    const stats: DayStats = {
      day,
      claude: claude.filter((e) => localDate(e.at) === day),
      agy: agy.filter((e) => localDate(e.at) === day),
      commits: commits.filter((e) => localDate(e.at) === day),
    };
    if (stats.claude.length + stats.agy.length + stats.commits.length > 0 && !dryRun) {
      const r = await upsertCollectorNote({ slug: SLUG, period: day, body: renderHabitsBody(stats), config: cfg, now });
      if (r.changed) notes++;
    }
    if (csvPath) {
      const evs = [...stats.claude, ...stats.commits]; // CSV semantics: Claude prompts and commits only
      if (evs.length === 0 && !(cov && dayDate >= cov)) {
        delete rows[day]; // no data and outside coverage: not a real zero
        continue;
      }
      const m = hhmmMinMax(evs);
      rows[day] = {
        date: day,
        first_activity: m.first,
        last_activity: m.last,
        active_hours: String(m.hours),
        claude_sessions: String(new Set(stats.claude.map((e) => e.session)).size),
        claude_prompts: String(stats.claude.length),
        commits: String(stats.commits.length),
        // Shell history has no timestamps (habits-collect Gaps): keep whatever an earlier run recorded.
        shell_commands_count: rows[day]?.shell_commands_count ?? "",
      };
      csvDays++;
    }
  }

  let csvNote = "";
  if (csvPath && !dryRun) {
    const text = renderCsv(rows);
    const before = existsSync(csvPath) ? readFileSync(csvPath, "utf8") : null;
    if (before !== text) {
      writeAtomic(csvPath, text);
      chmodSync(csvPath, 0o600);
      csvNote = `, csv updated (${csvDays} day(s))`;
    } else csvNote = ", csv unchanged";
  }
  return { summary: `habits: ${notes} note(s) written for ${days} day(s)${csvNote}${dryRun ? " [dry run]" : ""}` };
}

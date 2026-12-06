import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectorPath, parseFrontmatter } from "../src/lib/collector.ts";
import type { Config } from "../src/lib/config.ts";
import { collectAgentSessions } from "../src/collectors/agent-sessions.ts";
import { collectGitActivity } from "../src/collectors/git-activity.ts";
import { collectHabits } from "../src/collectors/habits.ts";
import { runCollect } from "../src/collectors/index.ts";
import { localDate, neutralizeMarkers, parseEntries, renderEntries, type Entry } from "../src/collectors/shared.ts";

// ---- fixtures -----------------------------------------------------------------------------------

const NOW = new Date("2026-12-05T20:00:00Z");
const EMAIL = "me@example.test";
// Built at runtime so no secret-shaped literal sits in the repo (gitleaks).
const FAKE_KEY = ["sk", "ant", "A1b2C3d4E5f6G7h8I9j0K1l2"].join("-");
const FAKE_GH = ["ghp", "A1b2C3d4E5f6G7h8I9j0K1l2M3"].join("_");

let root: string;
let savedState: string | undefined;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "brain-auto-collectors-"));
  // collector.ts takes its lock directory from this variable, so keep locks out of the real state dir.
  savedState = process.env.BRAIN_AUTO_STATE_DIR;
  process.env.BRAIN_AUTO_STATE_DIR = join(root, "state");
});
afterEach(() => {
  if (savedState === undefined) delete process.env.BRAIN_AUTO_STATE_DIR;
  else process.env.BRAIN_AUTO_STATE_DIR = savedState;
  rmSync(root, { recursive: true, force: true });
});

function cfg(opts: { work?: boolean } = {}): Config {
  const spec = (mode: "incremental" | "snapshot") => ({ mode, brain: "personal" as const, retention_days: 30, version: 1 });
  return {
    home: root,
    brains: { personal: join(root, "brain"), work: opts.work ? join(root, "work") : "" },
    machineId: "test-mac",
    collectors: { "agent-sessions": spec("incremental"), habits: spec("snapshot"), "git-activity": spec("incremental") },
    leakWords: [],
    stateDir: join(root, "state"),
  };
}

function env() {
  return {
    BRAIN_AUTO_CLAUDE_PROJECTS: join(root, "claude"),
    BRAIN_AUTO_AGY_BRAIN: join(root, "agy"),
    BRAIN_AUTO_SOURCE_DIR: join(root, "source"),
    BRAIN_AUTO_GIT_EMAIL: EMAIL,
  };
}

function ctx(config: Config, args: string[] = []) {
  return { config, env: env(), now: NOW, args };
}

const jl = (...objs: unknown[]) => objs.map((o) => JSON.stringify(o)).join("\n") + "\n";

function claudeFile(name = "11111111-aaaa-bbbb-cccc-000000000000.jsonl"): string {
  const dir = join(root, "claude", "-Users-test-proj");
  mkdirSync(dir, { recursive: true });
  return join(dir, name);
}

const userLine = (ts: string, content: unknown, extra: Record<string, unknown> = {}) => ({ type: "user", timestamp: ts, message: { content }, ...extra });

function writeClaude(): string {
  const f = claudeFile();
  writeFileSync(
    f,
    jl(
      userLine("2026-12-05T14:00:00Z", "plain human prompt"),
      userLine("2026-12-05T14:01:00Z", [{ type: "text", text: "array human prompt <system-reminder>drop me</system-reminder>" }]),
      userLine("2026-12-05T14:02:00Z", "sidechain-user-text", { isSidechain: true }),
      userLine("2026-12-05T14:03:00Z", "meta-user-text", { isMeta: true }),
      userLine("2026-12-05T14:04:00Z", [{ type: "tool_result", content: "tool-result-text" }]),
      userLine("2026-12-05T14:05:00Z", "<command-name>/clear</command-name>"),
      userLine("2026-12-05T14:06:00Z", "[Request interrupted by user]"),
      userLine("2026-12-05T14:07:00Z", "from a peer", { origin: { kind: "peer" } }),
      userLine("2026-12-05T14:08:00Z", "from a hook", { turnOrigin: "system" }),
      userLine("2026-12-05T14:09:00Z", "human with origin", { origin: { kind: "human" }, turnOrigin: "human" }),
      userLine("2026-12-05T14:10:00Z", `my key is ${FAKE_KEY} and ${FAKE_GH} ok`),
      { type: "assistant", timestamp: "2026-12-05T14:11:00Z", message: { content: [{ type: "text", text: "assistant answer" }, { type: "tool_use", name: "Bash" }] } },
      { type: "assistant", timestamp: "2026-12-05T14:12:00Z", message: { content: [{ type: "tool_use", name: "Bash" }] } },
      { type: "assistant", timestamp: "2026-12-05T14:13:00Z", isSidechain: true, message: { content: [{ type: "text", text: "sidechain answer" }] } },
    ) + "this is not json\n",
  );
  return f;
}

const agyStep = (i: number, source: string, type: string, status: string, extra: Record<string, unknown> = {}) => ({
  step_index: i,
  source,
  type,
  status,
  created_at: `2026-12-05T15:0${i}:00Z`,
  ...extra,
});

function writeAgy(): string {
  const dir = join(root, "agy", "abcdef12-0000-0000-0000-000000000000", ".system_generated", "logs");
  mkdirSync(dir, { recursive: true });
  const f = join(dir, "transcript.jsonl");
  writeFileSync(
    f,
    jl(
      agyStep(0, "SYSTEM", "SYSTEM_MESSAGE", "DONE", { content: "system prompt" }),
      agyStep(1, "USER_EXPLICIT", "USER_INPUT", "DONE", { content: "<USER_REQUEST>\nagy user ask\n</USER_REQUEST>\n<USER_SETTINGS_CHANGE>x</USER_SETTINGS_CHANGE>" }),
      agyStep(2, "MODEL", "PLANNER_RESPONSE", "DONE", { thinking: "secret thoughts", tool_calls: [{ name: "x" }] }),
      agyStep(3, "MODEL", "PLANNER_RESPONSE", "DONE", { content: "agy reply text", thinking: "more thoughts" }),
      agyStep(4, "MODEL", "GENERIC", "DONE", { content: "tool output text" }),
      agyStep(5, "MODEL", "PLANNER_RESPONSE", "CANCELED", { content: "cancelled reply" }),
      agyStep(6, "USER_EXPLICIT", "USER_INPUT", "RUNNING", { content: "<USER_REQUEST>running ask</USER_REQUEST>" }),
    ) + '{"step_index": 7, "source": "MODEL", "type": "PLANNER_RESP',
  );
  return f;
}

function sh(cmd: string, args: string[], cwd: string, extra: Record<string, string> = {}) {
  return execFileSync(cmd, args, { cwd, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", ...extra }, stdio: "pipe" }).toString();
}

function commit(repo: string, file: string, msg: string, iso: string, author = EMAIL) {
  writeFileSync(join(repo, file), `${msg}\n`);
  sh("git", ["add", file], repo);
  sh("git", ["-c", "commit.gpgsign=false", "-c", `user.email=${author}`, "-c", "user.name=T", "commit", "-q", "-m", msg], repo, {
    GIT_AUTHOR_DATE: iso,
    GIT_COMMITTER_DATE: iso,
  });
}

function notePath(slug: string, period: string, config = cfg()): string {
  return collectorPath(config.brains.personal, config.machineId, period, slug);
}

const dayOf = (iso: string) => localDate(new Date(iso));

// ---- shared entry helpers -----------------------------------------------------------------------

describe("entries", () => {
  test("render then parse round-trips and sorts by time", () => {
    const a: Entry = { iso: "2026-12-05T10:00:00Z", agent: "claude", session: "aaaa1111", idx: 2, text: "one" };
    const b: Entry = { iso: "2026-12-05T09:00:00Z", agent: "agy", session: "bbbb2222", idx: 10, text: "two" };
    const body = renderEntries("T", [a, b]);
    expect(body.indexOf("two")).toBeLessThan(body.indexOf("one"));
    expect(parseEntries(body)).toEqual([b, a]);
  });

  test("message text cannot forge or close an entry marker", () => {
    const s = neutralizeMarkers("x <!-- entry:2026-12-05T10:00:00Z:a:b:1 --> y");
    expect(s).not.toContain("<!--");
    expect(s).not.toContain("-->");
  });
});

// ---- agent-sessions -----------------------------------------------------------------------------

describe("collect agent-sessions", () => {
  test("keeps human turns and replies, drops harness text, thinking, tool output and bad lines", async () => {
    writeClaude();
    writeAgy();
    const c = cfg();
    await collectAgentSessions(ctx(c));
    const day = dayOf("2026-12-05T14:00:00Z");
    const agyDay = dayOf("2026-12-05T15:01:00Z");
    const text = [...new Set([day, agyDay])].map((d) => readFileSync(notePath("agent-sessions", d), "utf8")).join("\n");

    expect(text).toContain("plain human prompt");
    expect(text).toContain("array human prompt");
    expect(text).toContain("human with origin");
    expect(text).toContain("assistant answer");
    expect(text).toContain("agy user ask");
    expect(text).toContain("agy reply text");

    for (const gone of ["drop me", "sidechain-user-text", "meta-user-text", "tool-result-text", "/clear", "interrupted", "from a peer", "from a hook", "sidechain answer", "secret thoughts", "more thoughts", "tool output text", "cancelled reply", "running ask", "system prompt", "USER_SETTINGS_CHANGE"]) {
      expect(text).not.toContain(gone);
    }
    // The user turns are not wrapped in their request tags.
    expect(text).not.toContain("<USER_REQUEST>");
  });

  test("redacts secrets before writing", async () => {
    writeClaude();
    await collectAgentSessions(ctx(cfg()));
    const text = readFileSync(notePath("agent-sessions", dayOf("2026-12-05T14:00:00Z")), "utf8");
    expect(text).not.toContain(FAKE_KEY);
    expect(text).not.toContain(FAKE_GH);
    expect(text).toContain("[REDACTED]");
  });

  test("entry markers have the contract shape and are in time order", async () => {
    writeClaude();
    writeAgy();
    await collectAgentSessions(ctx(cfg()));
    const claudeNote = readFileSync(notePath("agent-sessions", dayOf("2026-12-05T14:00:00Z")), "utf8");
    const agyNote = readFileSync(notePath("agent-sessions", dayOf("2026-12-05T15:01:00Z")), "utf8");
    const markers = claudeNote.split("\n").filter((l) => l.startsWith("<!-- entry:"));
    expect(markers.length).toBeGreaterThan(0);
    for (const m of markers) expect(m).toMatch(/^<!-- entry:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z:(claude|agy):[0-9a-f-]{8}:\d+ -->$/);
    const times = markers.map((m) => m.slice("<!-- entry:".length, "<!-- entry:".length + 20));
    expect(times).toEqual([...times].sort());
    expect(agyNote).toContain("<!-- entry:2026-12-05T15:01:00Z:agy:abcdef12:1 -->");
    expect(parseFrontmatter(claudeNote).data.collector).toBe("agent-sessions@1");
    expect(parseFrontmatter(claudeNote).data.mode).toBe("incremental");
  });

  test("second run changes nothing; new lines add only the new entry; a partial line waits", async () => {
    const f = writeClaude();
    writeAgy();
    const c = cfg();
    await collectAgentSessions(ctx(c));
    const p = notePath("agent-sessions", dayOf("2026-12-05T14:00:00Z"));
    const before = readFileSync(p, "utf8");
    const mtime = statSync(p).mtimeMs;

    const again = await collectAgentSessions(ctx(c));
    expect(readFileSync(p, "utf8")).toBe(before);
    expect(statSync(p).mtimeMs).toBe(mtime);
    expect(again.summary).toContain("0 new entries");

    // One complete new line plus one unfinished line.
    appendFileSync(f, jl(userLine("2026-12-05T16:00:00Z", "a later prompt")) + '{"type":"user","timestamp":"2026-12-05T16:05');
    await collectAgentSessions(ctx(c));
    const later = readFileSync(notePath("agent-sessions", dayOf("2026-12-05T16:00:00Z")), "utf8");
    expect(later).toContain("a later prompt");
    expect((later.match(/a later prompt/g) ?? []).length).toBe(1);

    // Finish the partial line: it is picked up once, and nothing is duplicated.
    appendFileSync(f, `:00Z","message":{"content":"finished prompt"}}\n`);
    await collectAgentSessions(ctx(c));
    const done = readFileSync(notePath("agent-sessions", dayOf("2026-12-05T16:05:00Z")), "utf8");
    expect((done.match(/finished prompt/g) ?? []).length).toBe(1);
    expect((done.match(/a later prompt/g) ?? []).length).toBe(1);
    expect(parseFrontmatter(done).data.runs).toBeGreaterThan(1);
  });

  test("writes the cursor file under the state dir", async () => {
    writeClaude();
    const c = cfg();
    await collectAgentSessions(ctx(c));
    const cursorFile = join(c.stateDir, "collectors", "agent-sessions.cursors.json");
    expect(existsSync(cursorFile)).toBe(true);
    const cursors = JSON.parse(readFileSync(cursorFile, "utf8")) as Record<string, { offset: number; lines: number }>;
    const entry = Object.values(cursors)[0];
    expect(entry?.lines).toBeGreaterThan(0);
  });

  test("a transcript with no activity inside the backfill window is skipped", async () => {
    const f = writeClaude();
    const old = new Date("2026-11-01T00:00:00Z");
    // utimes via fs is enough; imported lazily to keep the import list short.
    const { utimesSync } = await import("node:fs");
    utimesSync(f, old, old);
    const r = await collectAgentSessions(ctx(cfg()));
    expect(r.summary).toContain("0 new entries");
  });

  test("--dry-run writes no notes and no cursors", async () => {
    writeClaude();
    const c = cfg();
    await collectAgentSessions(ctx(c, ["--dry-run"]));
    expect(existsSync(join(c.brains.personal, "daily"))).toBe(false);
    expect(existsSync(join(c.stateDir, "collectors"))).toBe(false);
  });
});

// ---- git-activity -------------------------------------------------------------------------------

describe("collect git-activity", () => {
  function makeRepo(name: string): string {
    const repo = join(root, "source", name);
    mkdirSync(repo, { recursive: true });
    sh("git", ["init", "-q", "-b", "main"], repo);
    return repo;
  }

  test("collects own commits, skips other authors, dedupes by (repo, author timestamp)", async () => {
    const repo = makeRepo("alpha");
    commit(repo, "a.txt", "first mine", "2026-12-05T10:00:00Z");
    commit(repo, "b.txt", "other person", "2026-12-05T10:30:00Z", "someone@else.test");
    // Same author timestamp on another branch (a rebased or cherry-picked copy): one logical commit.
    sh("git", ["checkout", "-q", "-b", "copy", "HEAD~1"], repo);
    commit(repo, "c.txt", "first mine", "2026-12-05T10:00:00Z");
    commit(repo, "d.txt", "second mine", "2026-12-05T11:00:00Z");
    // A plain directory without .git is not a repo.
    mkdirSync(join(root, "source", "not-a-repo"), { recursive: true });

    const c = cfg();
    await collectGitActivity(ctx(c));
    const day = dayOf("2026-12-05T10:00:00Z");
    const text = readFileSync(notePath("git-activity", day), "utf8") + (dayOf("2026-12-05T11:00:00Z") === day ? "" : readFileSync(notePath("git-activity", dayOf("2026-12-05T11:00:00Z")), "utf8"));
    expect((text.match(/first mine/g) ?? []).length).toBe(1);
    expect(text).toContain("second mine");
    expect(text).not.toContain("other person");
    expect(text).toContain("<!-- entry:2026-12-05T10:00:00Z:git:alpha:0 -->");
    expect(text).toContain("[git alpha]");
  });

  test("second run changes nothing", async () => {
    const repo = makeRepo("beta");
    commit(repo, "a.txt", "only commit", "2026-12-05T10:00:00Z");
    const c = cfg();
    await collectGitActivity(ctx(c));
    const p = notePath("git-activity", dayOf("2026-12-05T10:00:00Z"));
    const before = readFileSync(p, "utf8");
    const mtime = statSync(p).mtimeMs;
    const r = await collectGitActivity(ctx(c));
    expect(readFileSync(p, "utf8")).toBe(before);
    expect(statSync(p).mtimeMs).toBe(mtime);
    expect(r.summary).toContain("0 new commit entries");
  });

  test("redacts secrets in commit subjects", async () => {
    const repo = makeRepo("gamma");
    commit(repo, "a.txt", `rotate ${FAKE_KEY} now`, "2026-12-05T10:00:00Z");
    await collectGitActivity(ctx(cfg()));
    const text = readFileSync(notePath("git-activity", dayOf("2026-12-05T10:00:00Z")), "utf8");
    expect(text).not.toContain(FAKE_KEY);
    expect(text).toContain("[REDACTED]");
  });

  test("no git email means a quiet skip", async () => {
    const c = ctx(cfg());
    c.env = { ...c.env, BRAIN_AUTO_GIT_EMAIL: "" };
    // HOME points at the empty temp dir, so `git config --global` finds nothing.
    c.config = { ...c.config, home: root };
    const r = await collectGitActivity(c);
    expect(r.summary).toContain("skipped");
  });
});

// ---- habits -------------------------------------------------------------------------------------

describe("collect habits", () => {
  const CSV_HEADER = "date,first_activity,last_activity,active_hours,claude_sessions,claude_prompts,commits,shell_commands_count";

  test("snapshot note holds counts only, no message text", async () => {
    writeClaude();
    writeAgy();
    const c = cfg();
    await collectHabits(ctx(c, ["--backfill", "3"]));
    const notes = new Set(["2026-12-05T14:00:00Z", "2026-12-05T15:01:00Z"].map((iso) => dayOf(iso)));
    const text = [...notes].map((d) => readFileSync(notePath("habits", d), "utf8")).join("\n");
    expect(text).toContain("| Claude prompts |");
    expect(text).toContain("| Agy prompts |");
    expect(text).not.toContain("plain human prompt");
    expect(text).not.toContain("agy user ask");
    expect(parseFrontmatter(text).data.mode).toBe("snapshot");
  });

  test("second run changes nothing", async () => {
    writeClaude();
    const c = cfg();
    await collectHabits(ctx(c, ["--backfill", "3"]));
    const p = notePath("habits", dayOf("2026-12-05T14:00:00Z"));
    const before = readFileSync(p, "utf8");
    const mtime = statSync(p).mtimeMs;
    await collectHabits(ctx(c, ["--backfill", "3"]));
    expect(readFileSync(p, "utf8")).toBe(before);
    expect(statSync(p).mtimeMs).toBe(mtime);
  });

  test("counts only real human prompts for Claude (habits-collect rules)", async () => {
    writeClaude();
    const c = cfg({ work: true });
    await collectHabits(ctx(c, ["--backfill", "3"]));
    const csv = readFileSync(join(root, "work", "feeds", "habits", "daily.csv"), "utf8");
    const row = csv.split("\r\n").find((l) => l.startsWith(dayOf("2026-12-05T14:00:00Z")));
    expect(row).toBeDefined();
    const cells = (row as string).split(",");
    // habits-collect counts string or text-block user lines that survive the system-reminder and harness-prefix
    // filters: plain, array, peer, hook, human-with-origin and the key line. It does not look at origin fields.
    expect(cells[5]).toBe("6");
    expect(cells[4]).toBe("1");
  });

  test("CSV keeps the habits-collect header, CRLF endings, mode 600 and no-data days stay out", async () => {
    writeClaude();
    const c = cfg({ work: true });
    await collectHabits(ctx(c, ["--backfill", "3"]));
    const csvPath = join(root, "work", "feeds", "habits", "daily.csv");
    const csv = readFileSync(csvPath, "utf8");
    expect(csv.startsWith(`${CSV_HEADER}\r\n`)).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(statSync(csvPath).mode & 0o777).toBe(0o600);
    // Days before the oldest Claude transcript are not real zeros, so they are not written.
    const first = dayOf("2026-12-05T14:00:00Z");
    for (const line of csv.split("\r\n").slice(1).filter(Boolean)) expect((line.split(",")[0] as string) >= first).toBe(true);
  });

  test("CSV merge keeps rows from earlier runs and the shell_commands_count column", async () => {
    writeClaude();
    const csvPath = join(root, "work", "feeds", "habits", "daily.csv");
    mkdirSync(join(root, "work", "feeds", "habits"), { recursive: true });
    const day = dayOf("2026-12-05T14:00:00Z");
    writeFileSync(csvPath, `${CSV_HEADER}\r\n2026-01-01,09:00,10:00,2,1,5,0,\r\n${day},00:00,00:00,1,1,1,0,42\r\n`);
    await collectHabits(ctx(cfg({ work: true }), ["--backfill", "3"]));
    const lines = readFileSync(csvPath, "utf8").split("\r\n").filter(Boolean);
    expect(lines[1]).toBe("2026-01-01,09:00,10:00,2,1,5,0,");
    const today = lines.find((l) => l.startsWith(day)) as string;
    expect(today.endsWith(",42")).toBe(true);
    expect(today).not.toContain("00:00,00:00");
  });

  test("no work brain means no CSV", async () => {
    writeClaude();
    await collectHabits(ctx(cfg(), ["--backfill", "3"]));
    expect(existsSync(join(root, "work"))).toBe(false);
  });
});

// ---- dispatcher ---------------------------------------------------------------------------------

describe("collect dispatcher", () => {
  test("unknown slug exits 2, no slug exits 2, --help exits 0", async () => {
    expect(await runCollect(["nope"], cfg(), env())).toBe(2);
    expect(await runCollect([], cfg(), env())).toBe(2);
    expect(await runCollect(["--help"], cfg(), env())).toBe(0);
  });

  test("a known collector missing from collectors.json exits 2", async () => {
    const c = cfg();
    c.collectors = {};
    expect(await runCollect(["habits"], c, env())).toBe(2);
  });

  test("a registered slug runs and exits 0", async () => {
    writeClaude();
    // The collectors read "now", so this only checks dispatch and the exit code, not note contents.
    expect(await runCollect(["habits", "--backfill", "2"], cfg(), env())).toBe(0);
  });
});

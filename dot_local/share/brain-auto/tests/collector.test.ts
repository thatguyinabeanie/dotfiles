import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LockBusyError,
  UnregisteredCollectorError,
  collectorPath,
  contentHash,
  parseFrontmatter,
  renderFrontmatter,
  upsertCollectorNote,
  withLock,
  writeAtomic,
  type Frontmatter,
} from "../src/lib/collector.ts";
import type { Config } from "../src/lib/config.ts";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "brain-auto-test-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const fm: Frontmatter = {
  id: "2026-12-05--habits",
  aliases: [],
  tags: ["collector-daily", "habits"],
  type: "collector-daily",
  collector: "habits@1",
  mode: "snapshot",
  machine: "home-mac",
  period: "2026-12-05",
  collected: "2026-12-05T21:00:04-06:00",
  runs: 3,
  content_hash: "9f3c2a1b4e8d",
  status: "ok",
  retention_days: 30,
  ai: false,
};

function cfg(): Config {
  return {
    home: root,
    brains: { personal: join(root, "brain"), work: "" },
    machineId: "home-mac",
    collectors: { habits: { mode: "snapshot", brain: "personal", retention_days: 30, version: 1 } },
    leakWords: [],
    stateDir: join(root, "state"),
  };
}

describe("frontmatter", () => {
  test("render then parse round-trips with the contract key order", () => {
    const text = `${renderFrontmatter(fm)}\n\nbody\n`;
    const keys = text.split("\n").filter((l) => /^[a-z_]+:/.test(l)).map((l) => l.split(":")[0]);
    expect(keys).toEqual(["id", "aliases", "tags", "type", "collector", "mode", "machine", "period", "collected", "runs", "content_hash", "status", "retention_days", "ai"]);
    const parsed = parseFrontmatter(text);
    expect(parsed.data.tags).toEqual(["collector-daily", "habits"]);
    expect(parsed.data.aliases).toEqual([]);
    expect(parsed.data.runs).toBe(3);
    expect(parsed.data.ai).toBe(false);
    expect(parsed.data.collected).toBe("2026-12-05T21:00:04-06:00");
    expect(parsed.body.trim()).toBe("body");
  });
  test("text without frontmatter parses as body only", () => {
    expect(parseFrontmatter("just text")).toEqual({ data: {}, body: "just text" });
  });
});

describe("contentHash", () => {
  test("is 12 hex chars and stable across a render/parse round trip", () => {
    const body = "# Habits\n\n- one\n- two\n";
    const h = contentHash(body);
    expect(h).toMatch(/^[0-9a-f]{12}$/);
    const text = `${renderFrontmatter({ ...fm, content_hash: h })}\n\n${body}`;
    expect(contentHash(parseFrontmatter(text).body)).toBe(h);
  });
  test("ignores line-ending and trailing whitespace differences, not content", () => {
    expect(contentHash("a\nb\n")).toBe(contentHash("a\r\nb\n\n\n"));
    expect(contentHash("a\nb")).not.toBe(contentHash("a\nc"));
  });
  test("volatile frontmatter fields never affect the hash", () => {
    const a = parseFrontmatter(`${renderFrontmatter({ ...fm, runs: 1, collected: "2026-01-01T00:00:00+00:00" })}\n\nx\n`);
    const b = parseFrontmatter(`${renderFrontmatter({ ...fm, runs: 9, collected: "2026-12-05T21:00:04-06:00" })}\n\nx\n`);
    expect(contentHash(a.body)).toBe(contentHash(b.body));
  });
});

describe("collectorPath", () => {
  test("builds daily/auto/<machine>/<period>--<slug>.md", () => {
    expect(collectorPath("/b", "home-mac", "2026-12-05", "agent-sessions")).toBe("/b/daily/auto/home-mac/2026-12-05--agent-sessions.md");
  });
  test("rejects traversal and malformed segments", () => {
    expect(() => collectorPath("/b", "../x", "2026-12-05", "habits")).toThrow();
    expect(() => collectorPath("/b", "home-mac", "2026-12-5", "habits")).toThrow();
    expect(() => collectorPath("/b", "home-mac", "2026-12-05", "../habits")).toThrow();
    expect(() => collectorPath("", "home-mac", "2026-12-05", "habits")).toThrow();
  });
  test("refuses unregistered slugs when a registry is given", () => {
    const reg = cfg().collectors;
    expect(() => collectorPath("/b", "home-mac", "2026-12-05", "weather", reg)).toThrow(UnregisteredCollectorError);
    expect(() => collectorPath("/b", "home-mac", "2026-12-05", "toString", reg)).toThrow(UnregisteredCollectorError);
    expect(collectorPath("/b", "home-mac", "2026-12-05", "habits", reg)).toContain("habits");
  });
});

describe("writeAtomic", () => {
  test("creates parents, writes content, leaves no temp files", () => {
    const p = join(root, "a", "b", "note.md");
    writeAtomic(p, "hello");
    expect(readFileSync(p, "utf8")).toBe("hello");
    writeAtomic(p, "again");
    expect(readFileSync(p, "utf8")).toBe("again");
    const leftovers = Array.from(new Bun.Glob("*.tmp-*").scanSync(join(root, "a", "b")));
    expect(leftovers).toEqual([]);
  });
});

describe("withLock", () => {
  test("runs fn, returns its value, and releases the lock", async () => {
    const lockDir = join(root, "locks");
    expect(await withLock("habits", () => 42, { lockDir })).toBe(42);
    expect(existsSync(join(lockDir, "habits.lock"))).toBe(false);
  });
  test("a second holder is refused while the first runs", async () => {
    const lockDir = join(root, "locks");
    await withLock("habits", async () => {
      await expect(withLock("habits", () => 1, { lockDir })).rejects.toBeInstanceOf(LockBusyError);
    }, { lockDir });
  });
  test("releases the lock when fn throws", async () => {
    const lockDir = join(root, "locks");
    await expect(withLock("habits", () => { throw new Error("boom"); }, { lockDir })).rejects.toThrow("boom");
    expect(await withLock("habits", () => "ok", { lockDir })).toBe("ok");
  });
  test("cleans up a stale lock whose pid is dead", async () => {
    const lockDir = join(root, "locks");
    const dir = join(lockDir, "habits.lock");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "pid"), "2147483646");
    expect(await withLock("habits", () => "ran", { lockDir })).toBe("ran");
  });
  test("cleans up a lock older than staleMs even with a live pid", async () => {
    const lockDir = join(root, "locks");
    const dir = join(lockDir, "habits.lock");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "pid"), String(process.pid));
    expect(statSync(dir).isDirectory()).toBe(true);
    expect(await withLock("habits", () => "ran", { lockDir, staleMs: -1 })).toBe("ran");
  });
});

describe("upsertCollectorNote idempotency", () => {
  const prev = { ...process.env };
  beforeEach(() => {
    process.env.BRAIN_AUTO_STATE_DIR = join(root, "state");
  });
  afterEach(() => {
    process.env.BRAIN_AUTO_STATE_DIR = prev.BRAIN_AUTO_STATE_DIR;
    if (prev.BRAIN_AUTO_STATE_DIR === undefined) delete process.env.BRAIN_AUTO_STATE_DIR;
  });

  test("first write creates the note, same body is a no-op, new body bumps runs", async () => {
    const c = cfg();
    const first = await upsertCollectorNote({ slug: "habits", period: "2026-12-05", body: "# H\n\n- a\n", config: c });
    expect(first.changed).toBe(true);
    expect(first.path).toBe(join(root, "brain", "daily", "auto", "home-mac", "2026-12-05--habits.md"));
    const before = readFileSync(first.path, "utf8");
    const mtime = statSync(first.path).mtimeMs;

    const second = await upsertCollectorNote({ slug: "habits", period: "2026-12-05", body: "# H\n\n- a\n", config: c, now: new Date(Date.now() + 60_000) });
    expect(second.changed).toBe(false);
    expect(readFileSync(first.path, "utf8")).toBe(before);
    expect(statSync(first.path).mtimeMs).toBe(mtime);

    const third = await upsertCollectorNote({ slug: "habits", period: "2026-12-05", body: "# H\n\n- a\n- b\n", config: c });
    expect(third.changed).toBe(true);
    const parsed = parseFrontmatter(readFileSync(first.path, "utf8"));
    expect(parsed.data.runs).toBe(2);
    expect(parsed.data.content_hash).toBe(third.contentHash);
    expect(parsed.data.collector).toBe("habits@1");
    expect(parsed.data.ai).toBe(false);
  });

  test("refuses an unregistered slug and writes nothing", async () => {
    const c = cfg();
    await expect(upsertCollectorNote({ slug: "weather", period: "2026-12-05", body: "x", config: c })).rejects.toBeInstanceOf(UnregisteredCollectorError);
    expect(existsSync(join(root, "brain"))).toBe(false);
  });
});

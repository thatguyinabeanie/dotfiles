import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contentHash, parseFrontmatter } from "../src/lib/collector.ts";
import { buildBundle, buildManifest, compareEntryIds, newEntries, parseEntries, scanSources } from "../src/distill/prep.ts";
import type { ProcessedState } from "../src/distill/settings.ts";

const body = [
  "# Agent sessions 12/05/2026",
  "",
  "<!-- entry:2026-12-05T09:00:00Z:claude:aaa:1 -->",
  "first entry",
  "",
  "<!-- entry:2026-12-05T10:00:00Z:agy:bbb:2 -->",
  "second entry",
  "",
  "<!-- entry:2026-12-05T11:00:00Z:claude:aaa:10 -->",
  "third entry",
].join("\n");

function note(mode: "incremental" | "snapshot", period: string, text: string): string {
  return `---\nid: ${period}--x\naliases: []\ntags:\n  - collector-daily\ntype: collector-daily\ncollector: x@1\nmode: ${mode}\nmachine: test-mac\nperiod: ${period}\ncollected: ${period}T21:00:00-06:00\nruns: 1\ncontent_hash: ${contentHash(text)}\nstatus: ok\nretention_days: 30\nai: false\n---\n\n${text}\n`;
}

describe("entry parsing and delta slicing", () => {
  test("splits preamble and entries by marker", () => {
    const { preamble, entries } = parseEntries(body);
    expect(preamble).toBe("# Agent sessions 12/05/2026");
    expect(entries.map((e) => e.id)).toEqual(["2026-12-05T09:00:00Z:claude:aaa:1", "2026-12-05T10:00:00Z:agy:bbb:2", "2026-12-05T11:00:00Z:claude:aaa:10"]);
    expect(entries[1]?.text).toContain("second entry");
  });

  test("no watermark: preamble plus every entry", () => {
    const r = newEntries(body, null);
    expect(r.preamble).toContain("Agent sessions");
    expect(r.entries).toHaveLength(3);
  });

  test("watermark: only entries strictly after it, no preamble", () => {
    const r = newEntries(body, "2026-12-05T10:00:00Z:agy:bbb:2");
    expect(r.preamble).toBe("");
    expect(r.entries.map((e) => e.text)).toEqual(["<!-- entry:2026-12-05T11:00:00Z:claude:aaa:10 -->\nthird entry"]);
  });

  test("watermark at the last entry: nothing new", () => {
    expect(newEntries(body, "2026-12-05T11:00:00Z:claude:aaa:10").entries).toEqual([]);
  });

  test("missing watermark falls back to id comparison (numeric segments)", () => {
    const r = newEntries(body, "2026-12-05T09:30:00Z:zzz:zzz:1");
    expect(r.entries.map((e) => e.id)).toEqual(["2026-12-05T10:00:00Z:agy:bbb:2", "2026-12-05T11:00:00Z:claude:aaa:10"]);
    expect(compareEntryIds("t:a:2", "t:a:10")).toBe(-1);
  });
});

describe("scanSources", () => {
  let root: string;
  const dir = () => join(root, "daily", "auto", "test-mac");
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "distill-prep-"));
    mkdirSync(dir(), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const scan = (state: ProcessedState, extra: Partial<Parameters<typeof scanSources>[0]> = {}) =>
    scanSources({ brainRoot: root, brain: "personal", machineId: "test-mac", state, today: "2026-12-06", includeToday: false, maxInputBytes: 100_000, ...extra });

  test("first run sends everything and sets the watermark to the last entry", () => {
    writeFileSync(join(dir(), "2026-12-05--agent-sessions.md"), note("incremental", "2026-12-05", body));
    const r = scan({});
    expect(r.toDistill).toHaveLength(1);
    const s = r.toDistill[0]!;
    expect(s.key).toBe("personal:daily/auto/test-mac/2026-12-05--agent-sessions.md");
    expect(s.delta).toContain("first entry");
    expect(s.lastEntryId).toBe("2026-12-05T11:00:00Z:claude:aaa:10");
    expect(s.complete).toBe(true);
  });

  test("mid-day append: only the unseen delta is sent", () => {
    const old = body;
    const grown = `${body}\n\n<!-- entry:2026-12-05T21:00:00Z:agy:ccc:3 -->\nevening entry`;
    writeFileSync(join(dir(), "2026-12-05--agent-sessions.md"), note("incremental", "2026-12-05", grown));
    const state: ProcessedState = {
      "personal:daily/auto/test-mac/2026-12-05--agent-sessions.md": {
        mode: "incremental", content_hash: contentHash(old), last_entry_id: "2026-12-05T11:00:00Z:claude:aaa:10",
        distilled_at: "", backend: "x", report: "",
      },
    };
    const s = scan(state).toDistill[0]!;
    expect(s.delta).toBe("<!-- entry:2026-12-05T21:00:00Z:agy:ccc:3 -->\nevening entry");
    expect(s.delta).not.toContain("first entry");
    expect(s.lastEntryId).toBe("2026-12-05T21:00:00Z:agy:ccc:3");
  });

  test("unchanged hash is skipped; changed hash with no new entries advances only", () => {
    const text = note("incremental", "2026-12-05", body);
    writeFileSync(join(dir(), "2026-12-05--agent-sessions.md"), text);
    const key = "personal:daily/auto/test-mac/2026-12-05--agent-sessions.md";
    const hash = contentHash(parseFrontmatter(text).body);
    const base = { mode: "incremental" as const, last_entry_id: "2026-12-05T11:00:00Z:claude:aaa:10", distilled_at: "", backend: "x", report: "" };
    expect(scan({ [key]: { ...base, content_hash: hash } }).toDistill).toHaveLength(0);
    const r = scan({ [key]: { ...base, content_hash: "000000000000" } });
    expect(r.toDistill).toHaveLength(0);
    expect(r.advanceOnly).toHaveLength(1);
  });

  test("snapshots from today wait unless includeToday", () => {
    writeFileSync(join(dir(), "2026-12-06--habits.md"), note("snapshot", "2026-12-06", "# Habits\n\n- 3 sessions"));
    expect(scan({}).toDistill).toHaveLength(0);
    expect(scan({}, { includeToday: true }).toDistill).toHaveLength(1);
  });

  test("budget: a partial slice stops the watermark at the last entry sent and is not complete", () => {
    writeFileSync(join(dir(), "2026-12-05--agent-sessions.md"), note("incremental", "2026-12-05", body));
    const s = scan({}, { maxInputBytes: 120 }).toDistill[0]!;
    expect(s.complete).toBe(false);
    expect(s.lastEntryId).not.toBe("2026-12-05T11:00:00Z:claude:aaa:10");
  });

  test("an incremental note with no entry markers is sent whole, never advanced unseen", () => {
    writeFileSync(join(dir(), "2026-12-05--git-activity.md"), note("incremental", "2026-12-05", "# Git activity\n\n- repo-a: 3 commits"));
    const r = scan({});
    expect(r.advanceOnly).toHaveLength(0);
    expect(r.toDistill).toHaveLength(1);
    expect(r.toDistill[0]?.delta).toContain("repo-a: 3 commits");
    expect(r.toDistill[0]?.lastEntryId).toBeNull();
  });

  test("other machines' folders and non-collector notes are ignored", () => {
    mkdirSync(join(root, "daily", "auto", "other-mac"), { recursive: true });
    writeFileSync(join(root, "daily", "auto", "other-mac", "2026-12-05--habits.md"), note("snapshot", "2026-12-05", "x"));
    writeFileSync(join(dir(), "2026-12-05--habits.md"), "no frontmatter");
    expect(scan({}).toDistill).toHaveLength(0);
  });
});

describe("bundle", () => {
  test("is byte-identical for the same inputs in any order", () => {
    const root = mkdtempSync(join(tmpdir(), "distill-bundle-"));
    try {
      mkdirSync(join(root, "01-projects", "alpha"), { recursive: true });
      writeFileSync(join(root, "01-projects", "alpha", "Alpha.md"), "---\nid: Alpha\ntags:\n  - project\n---\n");
      const manifest = buildManifest(root);
      expect(manifest.allowedFolders).toEqual(["00-inbox/", "01-projects/alpha/", "02-resources/"]);
      const a = { name: "2026-12-05--a", rel: "daily/auto/m/2026-12-05--a.md", period: "2026-12-05", mode: "snapshot" as const, delta: "A" };
      const b = { name: "2026-12-05--b", rel: "daily/auto/m/2026-12-05--b.md", period: "2026-12-05", mode: "snapshot" as const, delta: "B\r\n" };
      const x = buildBundle({ promptText: "P", schemaText: "{}", brain: "personal", runDate: "2026-12-05", manifest, sources: [a, b] });
      const y = buildBundle({ promptText: "P", schemaText: "{}", brain: "personal", runDate: "2026-12-05", manifest, sources: [b, a] });
      expect(x).toBe(y);
      expect(x).not.toContain("\r");
      expect(x.indexOf("[[2026-12-05--a]]")).toBeLessThan(x.indexOf("[[2026-12-05--b]]"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

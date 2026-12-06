import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contentHash } from "../src/lib/collector.ts";
import type { Config } from "../src/lib/config.ts";
import { prune, pruneDecision } from "../src/prune.ts";
import { readJson, statePaths, writeJson, type ProcessedState } from "../src/distill/settings.ts";

let root: string;
const dir = () => join(root, "brain", "daily", "auto", "test-mac");

function cfg(): Config {
  return {
    home: root,
    brains: { personal: join(root, "brain"), work: "" },
    machineId: "test-mac",
    collectors: { habits: { mode: "snapshot", brain: "personal", retention_days: 30, version: 1 } },
    leakWords: [],
    stateDir: join(root, "state"),
  };
}

function note(period: string, body: string, retention = 30): string {
  return `---\nid: ${period}--habits\ntype: collector-daily\nmode: snapshot\nperiod: ${period}\nretention_days: ${retention}\n---\n\n${body}\n`;
}

const key = (name: string) => `personal:daily/auto/test-mac/${name}`;
const entry = (hash: string) => ({ mode: "snapshot" as const, content_hash: hash, last_entry_id: null, distilled_at: "", backend: "x", report: "" });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "prune-"));
  mkdirSync(dir(), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("prune", () => {
  test("deletes only old notes whose current hash was distilled; keeps undistilled, changed, and recent ones", () => {
    const files = {
      old: "2026-10-01--habits.md", // 65 days old, distilled
      changed: "2026-10-02--habits.md", // old, distilled, then changed
      never: "2026-10-03--habits.md", // old, never distilled
      recent: "2026-11-20--habits.md", // inside retention, distilled
    };
    for (const [k, f] of Object.entries(files)) writeFileSync(join(dir(), f), note(f.slice(0, 10), `body ${k}`));
    const state: ProcessedState = {
      [key(files.old)]: entry(contentHash("body old")),
      [key(files.changed)]: entry(contentHash("body before the change")),
      [key(files.recent)]: entry(contentHash("body recent")),
    };
    const paths = statePaths(cfg().stateDir);
    writeJson(paths.processed, state);

    const dry = prune(cfg(), { brains: ["personal"], dryRun: true, todayIso: "2026-12-05" });
    expect(dry.deleted).toEqual([key(files.old)]);
    expect(existsSync(join(dir(), files.old))).toBe(true);

    const res = prune(cfg(), { brains: ["personal"], dryRun: false, todayIso: "2026-12-05" });
    expect(res.deleted).toEqual([key(files.old)]);
    expect(res.keptUndistilled).toBe(2);
    expect(res.keptRecent).toBe(1);
    expect(existsSync(join(dir(), files.old))).toBe(false);
    for (const f of [files.changed, files.never, files.recent]) expect(existsSync(join(dir(), f))).toBe(true);
    expect(Object.hasOwn(readJson<ProcessedState>(paths.processed, {}), key(files.old))).toBe(false);
  });

  test("never touches symlinks or files outside the naming contract", () => {
    const outside = join(root, "outside.md");
    writeFileSync(outside, note("2026-01-01", "x"));
    symlinkSync(outside, join(dir(), "2026-01-01--habits.md"));
    writeFileSync(join(dir(), "notes.md"), note("2026-01-01", "x"));
    writeJson(statePaths(cfg().stateDir).processed, { [key("2026-01-01--habits.md")]: entry(contentHash("x")) });
    const res = prune(cfg(), { brains: ["personal"], dryRun: false, todayIso: "2026-12-05" });
    expect(res.deleted).toEqual([]);
    expect(existsSync(outside)).toBe(true);
    expect(existsSync(join(dir(), "notes.md"))).toBe(true);
  });

  test("retention comes from frontmatter first, and the boundary day is kept", () => {
    const n = "2026-11-25--habits.md";
    const text = note("2026-11-25", "y", 10);
    const st = { [key(n)]: entry(contentHash("y")) };
    expect(pruneDecision(n, text, key(n), st, "2026-12-05", 30)).toBe("recent"); // exactly 10 days
    expect(pruneDecision(n, text, key(n), st, "2026-12-06", 30)).toBe("delete");
  });
});

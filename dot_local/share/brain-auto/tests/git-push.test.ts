import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectorPath } from "../src/lib/collector.ts";
import type { Config } from "../src/lib/config.ts";
import { logPush, pushEntry, runPushLog } from "../src/collectors/git-push.ts";
import { localDate } from "../src/collectors/shared.ts";

const NOW = new Date("2026-12-05T20:00:00Z");
// Built at runtime so no secret-shaped literal sits in the repo (gitleaks).
const FAKE_KEY = ["sk", "ant", "A1b2C3d4E5f6G7h8I9j0K1l2"].join("-");

let root: string;
let savedState: string | undefined;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "brain-auto-push-"));
  savedState = process.env.BRAIN_AUTO_STATE_DIR;
  process.env.BRAIN_AUTO_STATE_DIR = join(root, "state");
});
afterEach(() => {
  if (savedState === undefined) delete process.env.BRAIN_AUTO_STATE_DIR;
  else process.env.BRAIN_AUTO_STATE_DIR = savedState;
  rmSync(root, { recursive: true, force: true });
});

function cfg(): Config {
  return {
    home: root,
    brains: { personal: join(root, "brain"), work: "" },
    machineId: "test-mac",
    collectors: { "git-push": { mode: "incremental", brain: "personal", retention_days: 30, version: 1 } },
    leakWords: [],
    stateDir: join(root, "state"),
  };
}

const note = () => readFileSync(collectorPath(cfg().brains.personal, "test-mac", localDate(NOW), "git-push", cfg().collectors), "utf8");
const lines = (text: string) => text.split("\n").filter((l) => l.includes("[git-push "));

describe("pushEntry", () => {
  test("one line with count, remote name, and subjects", () => {
    const e = pushEntry({ repo: "alpha", remote: "origin", subjects: ["add thing", "fix thing"] }, NOW);
    expect(e?.text).toMatch(/^\*\*\d\d:\d\d\*\* \[git-push alpha\] pushed 2 commits to origin: add thing; fix thing$/);
  });

  test("singular for one commit", () => {
    expect(pushEntry({ repo: "a", remote: "origin", subjects: ["x"] }, NOW)?.text).toContain("pushed 1 commit to origin");
  });

  test("caps subjects at 5 and says how many more", () => {
    const subjects = Array.from({ length: 8 }, (_, i) => `s${i + 1}`);
    const t = pushEntry({ repo: "a", remote: "origin", subjects }, NOW)?.text ?? "";
    expect(t).toContain("pushed 8 commits");
    expect(t).toContain("s5; +3 more");
    expect(t).not.toContain("s6");
  });

  test("more than 50 subjects reads as 50+", () => {
    const subjects = Array.from({ length: 51 }, (_, i) => `s${i + 1}`);
    const t = pushEntry({ repo: "a", remote: "origin", subjects }, NOW)?.text ?? "";
    expect(t).toContain("pushed 50+ commits");
    expect(t).toContain("+45+ more");
  });

  test("no commits means no entry", () => {
    expect(pushEntry({ repo: "a", remote: "origin", subjects: ["", "  "] }, NOW)).toBeNull();
  });

  test("a URL in the remote slot is never logged", () => {
    for (const url of ["https://example.test/me/repo.git", "git@example.test:me/repo.git", "/tmp/some/bare.git"]) {
      const t = pushEntry({ repo: "a", remote: url, subjects: ["x"] }, NOW)?.text ?? "";
      expect(t).toContain("to a remote:");
      expect(t).not.toContain("example.test");
      expect(t).not.toContain("/tmp/");
    }
  });

  test("redacts secrets and neutralizes entry markers", () => {
    const t = pushEntry({ repo: "a", remote: "origin", subjects: [`rotate ${FAKE_KEY}`, "<!-- entry:fake --> trick"] }, NOW)?.text ?? "";
    expect(t).not.toContain(FAKE_KEY);
    expect(t).toContain("[REDACTED]");
    expect(t).not.toContain("<!--");
    expect(t.split("\n").length).toBe(1);
  });
});

describe("logPush", () => {
  test("appends one line per push, and a second push appends another", async () => {
    const c = cfg();
    expect(await logPush(c, { repo: "alpha", remote: "origin", subjects: ["one"] }, NOW)).toBe(1);
    expect(await logPush(c, { repo: "alpha", remote: "origin", subjects: ["two"] }, new Date(NOW.getTime() + 60_000))).toBe(1);
    const l = lines(note());
    expect(l.length).toBe(2);
    expect(l[0]).toContain("one");
    expect(l[1]).toContain("two");
  });

  test("the same event twice is deduped and does not touch the note", async () => {
    const c = cfg();
    const ev = { repo: "alpha", remote: "origin", subjects: ["one"] };
    await logPush(c, ev, NOW);
    const p = collectorPath(c.brains.personal, "test-mac", localDate(NOW), "git-push", c.collectors);
    const mtime = statSync(p).mtimeMs;
    expect(await logPush(c, ev, NOW)).toBe(0);
    expect(statSync(p).mtimeMs).toBe(mtime);
  });

  test("two remotes pushed in the same second keep both lines", async () => {
    const c = cfg();
    await logPush(c, { repo: "alpha", remote: "origin", subjects: ["one"] }, NOW);
    await logPush(c, { repo: "alpha", remote: "backup", subjects: ["one"] }, NOW);
    expect(lines(note()).length).toBe(2);
  });

  test("two different pushes in the same second to one remote keep both lines", async () => {
    const c = cfg();
    await logPush(c, { repo: "alpha", remote: "origin", subjects: ["one"] }, NOW);
    await logPush(c, { repo: "alpha", remote: "origin", subjects: ["two"] }, NOW);
    await logPush(c, { repo: "alpha", remote: "origin", subjects: ["two"] }, NOW); // a true repeat
    expect(lines(note()).length).toBe(2);
  });

  test("overlapping pushes both land", async () => {
    const c = cfg();
    const evs = Array.from({ length: 6 }, (_, i) => ({ repo: `r${i}`, remote: "origin", subjects: [`c${i}`] }));
    await Promise.all(evs.map((ev) => logPush(c, ev, NOW)));
    expect(lines(note()).length).toBe(6);
  });
});

describe("runPushLog", () => {
  function subjectsFile(text: string): string {
    const f = join(root, "subjects.txt");
    writeFileSync(f, text);
    return f;
  }

  test("writes the entry and exits 0", async () => {
    const f = subjectsFile("one\ntwo\n");
    expect(await runPushLog(["--repo", "alpha", "--remote", "origin", "--subjects-file", f], cfg(), {}, NOW)).toBe(0);
    expect(lines(note()).length).toBe(1);
  });

  test("--at sets the entry time", async () => {
    const f = subjectsFile("one\n");
    const at = Math.floor(new Date("2026-12-05T08:00:00Z").getTime() / 1000);
    await runPushLog(["--repo", "alpha", "--remote", "origin", "--subjects-file", f, "--at", String(at)], cfg(), {}, NOW);
    expect(note()).toContain("<!-- entry:2026-12-05T08:00:00Z:git-push:alpha.origin:0 -->");
  });

  test("--dry-run writes nothing", async () => {
    const f = subjectsFile("one\n");
    expect(await runPushLog(["--repo", "alpha", "--remote", "origin", "--subjects-file", f, "--dry-run"], cfg(), {}, NOW)).toBe(0);
    expect(() => note()).toThrow();
  });

  test("missing flags exit 2, unreadable file exits 1, --help exits 0", async () => {
    expect(await runPushLog(["--repo", "alpha"], cfg(), {}, NOW)).toBe(2);
    expect(await runPushLog(["--repo", "a", "--remote", "o", "--subjects-file", join(root, "nope")], cfg(), {}, NOW)).toBe(1);
    expect(await runPushLog(["--help"], cfg(), {}, NOW)).toBe(0);
  });

  test("a registry without git-push exits 2", async () => {
    const c = cfg();
    c.collectors = {};
    const f = subjectsFile("one\n");
    expect(await runPushLog(["--repo", "a", "--remote", "o", "--subjects-file", f], c, {}, NOW)).toBe(2);
  });
});

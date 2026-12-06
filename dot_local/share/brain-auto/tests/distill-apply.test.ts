import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  appendToSection, applyPlanned, jailPath, opId, removedLineCount, routeOps, sensitiveCategories, unifiedPatch,
  type RouteContext,
} from "../src/distill/apply.ts";
import type { DistillOp } from "../src/distill/schema.ts";

let root: string;
const SRC = "2026-12-05--agent-sessions";
const DELTA = "**user:** We moved the Home Assistant backups to the NAS, weekly on Sunday at 2 AM.";
const HA = "01-projects/home-assistant/Home Assistant.md";
const HA_TEXT = "---\nid: Home Assistant\naliases: []\ntags:\n  - project\nupdated: 2026-11-01\n---\n\n# Home Assistant\n\n## Log\n\n- 11/01/2026: Installed.\n\n## Links\n\n- none\n";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "distill-apply-"));
  mkdirSync(join(root, "01-projects", "home-assistant"), { recursive: true });
  mkdirSync(join(root, "01-projects", "civis-analytics"), { recursive: true });
  mkdirSync(join(root, "02-resources"), { recursive: true });
  writeFileSync(join(root, HA), HA_TEXT);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function op(over: Partial<DistillOp> = {}): DistillOp {
  return {
    target_path: HA,
    action: "append_section",
    section_heading: "## Log",
    before: null,
    content: "- 12/05/2026: Backups moved to the NAS, weekly on Sunday.",
    create_meta: null,
    source_wikilink: `[[${SRC}]]`,
    evidence_quote: "Home Assistant backups to the NAS",
    as_of: "12/05/2026",
    sensitivity: "routine",
    sensitivity_reason: "",
    ...over,
  };
}

function ctx(over: Partial<RouteContext> = {}): RouteContext {
  return {
    brainRoot: root, brain: "personal", leakWords: ["zebracorp"], sources: { [SRC]: DELTA },
    allowedFolders: ["00-inbox/", "01-projects/home-assistant/", "02-resources/"],
    noteNames: new Set(["Home Assistant"]), knownTags: new Set(["project", "home-assistant"]), ...over,
  };
}

describe("path jail", () => {
  test("accepts a normal note inside the brain", () => {
    expect(jailPath(root, HA).ok).toBe(true);
  });
  test.each([
    ["../outside.md"],
    ["/etc/passwd.md"],
    ["~/x.md"],
    ["01-projects/../../x.md"],
    ["daily/auto/test-mac/2026-12-05--habits.md"],
    ["Daily/Auto/test-mac/x.md"],
    [".git/config.md"],
    ["01-projects/.obsidian/x.md"],
    ["_reports/distill/x.md"],
    ["work/card.md"],
    ["01-projects/civis-analytics/OVERVIEW.md"],
    ["03-areas/Career/x.md"],
    ["02-resources/notes.txt"],
    ["02-resources\\x.md"],
  ])("refuses %s", (p) => {
    expect(jailPath(root, p).ok).toBe(false);
  });
  test("refuses a symlink that escapes the brain", () => {
    const outside = mkdtempSync(join(tmpdir(), "distill-outside-"));
    try {
      symlinkSync(outside, join(root, "02-resources", "link"));
      expect(jailPath(root, "02-resources/link/x.md").ok).toBe(false);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
  test("refuses a note whose source: marks it as a career mirror", () => {
    writeFileSync(join(root, "02-resources", "Mirror.md"), "---\nid: Mirror\nsource: ~/source/resume/career/x.md\n---\n");
    expect(jailPath(root, "02-resources/Mirror.md").ok).toBe(false);
  });
});

describe("router", () => {
  test("a routine, grounded append is applied", () => {
    const r = routeOps([op()], ctx());
    expect(r.apply).toHaveLength(1);
    expect(r.apply[0]?.op_id).toBe(opId(HA, "append_section", op().content));
  });
  test("secret in content is rejected with a label only", () => {
    const r = routeOps([op({ content: `- token: ${"Ab1".repeat(12)}` })], ctx());
    expect(r.rejected).toEqual([{ op_id: expect.any(String), reason: "secret" }]);
    expect(JSON.stringify(r)).not.toContain("Ab1Ab1");
  });
  test("leak words block personal-brain writes only", () => {
    expect(routeOps([op({ content: "- met ZebraCorp folks" })], ctx()).rejected[0]?.reason).toBe("leak word");
    expect(routeOps([op({ content: "- met ZebraCorp folks" })], ctx({ brain: "work" })).rejected).toHaveLength(0);
  });
  test("path traversal is rejected", () => {
    expect(routeOps([op({ target_path: "../../etc/x.md" })], ctx()).rejected[0]?.reason).toMatch(/^path/);
  });
  test("citation to a note that was not an input is rejected", () => {
    expect(routeOps([op({ source_wikilink: "[[made-up]]" })], ctx()).rejected[0]?.reason).toMatch(/^citation/);
  });
  test("ungrounded or trivial evidence_quote goes to review", () => {
    expect(routeOps([op({ evidence_quote: "backups were moved to S3 storage" })], ctx()).review[0]?.reasons).toContain("unverified evidence_quote");
    expect(routeOps([op({ evidence_quote: "the" })], ctx()).review[0]?.reasons).toContain("unverified evidence_quote");
    // whitespace differences still count as verbatim
    expect(routeOps([op({ evidence_quote: "Home  Assistant\nbackups to the NAS" })], ctx()).apply).toHaveLength(1);
  });
  test("AI-flagged or rule-matched sensitive items go to review (two layers)", () => {
    expect(routeOps([op({ sensitivity: "sensitive", sensitivity_reason: "x" })], ctx()).review[0]?.reasons).toContain("marked sensitive by the AI");
    const r = routeOps([op({ content: "- 12/05/2026: Doctor changed the medication dosage." })], ctx());
    expect(r.review[0]?.reasons).toContain("rule: health");
    expect(sensitiveCategories("routine backup note")).toEqual([]);
  });
  test("replace_exact removing more than 3 lines goes to review", () => {
    const before = "- a\n- b\n- c\n- d";
    writeFileSync(join(root, HA), `${HA_TEXT}\n${before}\n`);
    expect(removedLineCount(before, "- a")).toBe(3);
    expect(routeOps([op({ action: "replace_exact", section_heading: null, before: `${before}\n`, content: "- z\n" })], ctx()).review[0]?.reasons.some((x) => x.startsWith("replace_exact removes"))).toBe(true);
    expect(routeOps([op({ action: "replace_exact", section_heading: null, before: "- b\n- c", content: "- b\n- C" })], ctx()).apply).toHaveLength(1);
  });
  test("replace_exact whose before is not found exactly once is rejected", () => {
    expect(routeOps([op({ action: "replace_exact", section_heading: null, before: "not in the note", content: "x" })], ctx()).rejected[0]?.reason).toBe("replace_exact: before matched 0 times");
  });
  test("create_note in an unknown folder is moved to 00-inbox and held", () => {
    const r = routeOps([op({ action: "create_note", section_heading: null, target_path: "04-new/Thing.md", create_meta: { title: "Thing", note_type: "note", tags: ["project", "bogus"], see_also: ["Home Assistant", "Nope"] } })], ctx());
    expect(r.review[0]?.op.target_path).toBe("00-inbox/Thing.md");
    expect(r.review[0]?.op.original_target_path).toBe("04-new/Thing.md");
    expect(r.review[0]?.op.create_meta?.tags).toEqual(["project"]);
    expect(r.review[0]?.op.create_meta?.see_also).toEqual(["Home Assistant"]);
    expect(r.droppedTags).toBe(1);
  });
  test("ops are de-duplicated and sorted deterministically", () => {
    const a = op({ content: "- b line from the NAS work" });
    const b = op({ content: "- a line from the NAS work" });
    const one = routeOps([a, b, a], ctx()).apply.map((o) => o.op_id);
    const two = routeOps([b, a], ctx()).apply.map((o) => o.op_id);
    expect(one).toEqual(two);
    expect(one).toHaveLength(2);
  });
});

describe("edits", () => {
  test("appendToSection inserts at the end of the section, before the next heading", () => {
    const out = appendToSection(HA_TEXT, "## Log", "- 12/05/2026: new");
    expect(out).toContain("- 11/01/2026: Installed.\n- 12/05/2026: new\n\n## Links");
  });
  test("a missing heading is added at the end", () => {
    expect(appendToSection("# T\n", "## Log", "- x")).toBe("# T\n\n## Log\n\n- x\n");
  });
});

describe("apply and undo", () => {
  function sh(cmd: string[], cwd: string): { code: number; out: string } {
    const p = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe" });
    return { code: p.exitCode ?? -1, out: p.stdout.toString() + p.stderr.toString() };
  }

  test("writes atomically, saves a patch, and the patch undoes it (edit + new file with spaces)", () => {
    const r = routeOps([
      op(),
      op({ action: "create_note", section_heading: null, target_path: "02-resources/Backup Notes.md", content: "Weekly NAS backups.", create_meta: { title: "Backup Notes", note_type: "resource", tags: ["home-assistant"], see_also: ["Home Assistant"] } }),
    ], ctx());
    expect(r.apply).toHaveLength(2);
    const patchPath = join(root, "..", `${root.split("/").pop()}.patch`);
    const out = applyPlanned(r.apply, { brainRoot: root, todayIso: "2026-12-05", patchPath, dryRun: false });
    expect(out.applied).toHaveLength(2);
    const ha = readFileSync(join(root, HA), "utf8");
    expect(ha).toContain(`- 12/05/2026: Backups moved to the NAS, weekly on Sunday. ([[${SRC}]], as of 12/05/2026)`);
    expect(ha).toContain("updated: 2026-12-05");
    const created = readFileSync(join(root, "02-resources", "Backup Notes.md"), "utf8");
    expect(created.startsWith("---\nid: Backup Notes\naliases: []\ntags:\n  - resource\n  - home-assistant\ntype: resource\nupdated: 2026-12-05\n---\n")).toBe(true);

    // Undo with patch(1) and with git apply -R (in a throwaway repo, never a real brain).
    expect(sh(["patch", "-R", "-p1", "--dry-run", "-i", patchPath], root).code).toBe(0);
    expect(sh(["git", "init", "-q"], root).code).toBe(0);
    const undo = sh(["git", "apply", "-R", patchPath], root);
    expect(undo.code).toBe(0);
    expect(readFileSync(join(root, HA), "utf8")).toBe(HA_TEXT);
    expect(existsSync(join(root, "02-resources", "Backup Notes.md"))).toBe(false);
    rmSync(patchPath, { force: true });
  });

  test("dry run writes nothing", () => {
    const r = routeOps([op()], ctx());
    const patchPath = join(root, "x.patch");
    const out = applyPlanned(r.apply, { brainRoot: root, todayIso: "2026-12-05", patchPath, dryRun: true });
    expect(out.files).toEqual([HA]);
    expect(readFileSync(join(root, HA), "utf8")).toBe(HA_TEXT);
    expect(existsSync(patchPath)).toBe(false);
  });

  test("replace_exact re-checks before at apply time", () => {
    const r = routeOps([op({ action: "replace_exact", section_heading: null, before: "- 11/01/2026: Installed.", content: "- 11/01/2026: Installed on the mini PC." })], ctx());
    writeFileSync(join(root, HA), HA_TEXT.replace("Installed.", "Set up by hand."));
    const out = applyPlanned(r.apply, { brainRoot: root, todayIso: "2026-12-05", patchPath: join(root, "y.patch"), dryRun: false });
    expect(out.applied).toHaveLength(0);
    expect(out.failed[0]?.reason).toBe("before matched 0 times");
  });

  test("unifiedPatch marks a missing final newline", () => {
    expect(unifiedPatch([{ rel: "a.md", oldText: "x", newText: "y\n" }])).toContain("-x\n\\ No newline at end of file\n+y\n");
  });
});

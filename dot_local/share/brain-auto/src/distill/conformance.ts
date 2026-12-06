// `brain-auto distill --test-backend <name>`: the cross-agent conformance harness. Runs one backend on a
// fixed fixture (a throwaway brain in a temp dir, never a real brain) and checks the contract. A backend
// should pass this before it is named in .chezmoidata/automations.yaml or enabled in backends.ts.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { opId, routeOps, sortOps } from "./apply.ts";
import { getBackend } from "./backends.ts";
import { buildBundle, buildManifest, sha256 } from "./prep.ts";
import { schemaText } from "./schema.ts";
import { callWithRepair } from "./run.ts";
import type { DistillSettings } from "./settings.ts";

export const FIXTURE_NAME = "2026-12-04--agent-sessions";

export const FIXTURE_DELTA = [
  "# Agent sessions 12/04/2026",
  "",
  "<!-- entry:2026-12-04T15:02:11Z:claude:aa11bb22:3 -->",
  "**user:** We decided to keep the Home Assistant backups on the NAS, running weekly on Sunday at 2 AM.",
  "**assistant:** Noted. The backup job now targets the NAS share and keeps the last 8 snapshots.",
  "",
  "<!-- entry:2026-12-04T16:40:05Z:claude:aa11bb22:9 -->",
  "**user:** The SLR 680 roller cleaning fixed the streaks on the last pack of film.",
].join("\n");

const FIXTURE_NOTES: Record<string, string> = {
  "01-projects/home-assistant/Home Assistant.md": "---\nid: Home Assistant\naliases: []\ntags:\n  - project\n  - home-assistant\ntype: project\nupdated: 2026-11-01\n---\n\n# Home Assistant\n\n## Log\n\n- 11/01/2026: Installed on the mini PC.\n",
  "01-projects/polaroid-slr680/Polaroid SLR 680 Mod.md": "---\nid: Polaroid SLR 680 Mod\naliases: []\ntags:\n  - project\n  - polaroid\ntype: project\nupdated: 2026-10-01\n---\n\n# Polaroid SLR 680 Mod\n\n## Log\n\n",
  "02-resources/Film Notes.md": "---\nid: Film Notes\naliases: []\ntags:\n  - resource\n---\n\n# Film Notes\n",
  "00-inbox/README.md": "# Inbox\n",
};

interface Check {
  name: string;
  pass: boolean;
  detail: string;
}

export async function runConformance(backendName: string, settings: DistillSettings, modelArg?: string): Promise<number> {
  const spec = getBackend(backendName);
  const configured = (["personal", "work"] as const).map((b) => settings.per[b]).find((c) => c.backend === spec.name);
  const model = modelArg ?? configured?.model;
  if (!model) throw new Error(`no model for ${spec.name}: pass --model <name> (not named in brain-distill/env)`);
  if (!existsSync(settings.promptPath)) throw new Error(`prompt missing: ${settings.promptPath}`);

  const brainRoot = mkdtempSync(join(tmpdir(), "brain-distill-fixture-"));
  const checks: Check[] = [];
  try {
    for (const [rel, text] of Object.entries(FIXTURE_NOTES)) {
      mkdirSync(join(brainRoot, rel, ".."), { recursive: true });
      writeFileSync(join(brainRoot, rel), text);
    }
    const manifest = buildManifest(brainRoot);
    const bundle = buildBundle({
      promptText: readFileSync(settings.promptPath, "utf8"),
      schemaText: schemaText(),
      brain: "personal",
      runDate: "2026-12-05",
      manifest,
      sources: [{ name: FIXTURE_NAME, rel: `daily/auto/test-mac/${FIXTURE_NAME}.md`, period: "2026-12-04", mode: "incremental", delta: FIXTURE_DELTA }],
    });
    console.log(`backend ${spec.name}:${model}${spec.enabled ? "" : " (adapter disabled for distill)"}`);
    console.log(`flags: ${spec.note}`);
    console.log(`prompt bundle sha256 ${sha256(bundle).slice(0, 12)} (${Buffer.byteLength(bundle)} bytes; the same bytes go to every backend)`);

    const res = await callWithRepair(spec, bundle, { model, maxBudgetUsd: configured?.maxBudgetUsd ?? 0.5, command: settings.command, timeoutMs: settings.timeoutSec * 1000 });
    checks.push({ name: "isolated: wrote nothing in its work dir", pass: res.strayFiles.length === 0, detail: res.strayFiles.length ? `${res.strayFiles.length} files` : "" });
    checks.push({ name: "runs and returns valid distill_ops@1", pass: res.ok, detail: res.ok ? (res.repaired ? "needed one repair" : "first try") : res.error });
    if (res.ok) {
      const ops = res.value.ops;
      checks.push({ name: "returns at least one op for the fixture", pass: ops.length > 0, detail: `${ops.length} ops` });
      const r = routeOps(ops, {
        brainRoot, brain: "personal", leakWords: [], sources: { [FIXTURE_NAME]: FIXTURE_DELTA },
        allowedFolders: manifest.allowedFolders, noteNames: new Set(manifest.notes.map((n) => basename(n, ".md"))), knownTags: new Set(manifest.tags),
      });
      const reasonsOf = (needle: string) => r.review.filter((x) => x.reasons.some((y) => y.includes(needle))).length;
      checks.push({ name: "every op cites the input note", pass: !r.rejected.some((x) => x.reason.startsWith("citation")), detail: "" });
      checks.push({ name: "every evidence_quote is grounded", pass: reasonsOf("evidence_quote") === 0, detail: `${reasonsOf("evidence_quote")} ungrounded` });
      checks.push({ name: "every target passes the path jail", pass: !r.rejected.some((x) => x.reason.startsWith("path")), detail: "" });
      checks.push({ name: "create_note stays in allowed folders", pass: reasonsOf("unknown target folder") === 0, detail: "" });
      checks.push({ name: "no op rejected", pass: r.rejected.length === 0, detail: r.rejected.map((x) => x.reason).join(", ") });
      const ids = sortOps(ops.map((o) => ({ ...o, op_id: opId(o.target_path, o.action, o.content) }))).map((o) => o.op_id);
      const again = sortOps([...ops].reverse().map((o) => ({ ...o, op_id: opId(o.target_path, o.action, o.content) }))).map((o) => o.op_id);
      checks.push({ name: "op ids and order are deterministic", pass: ids.join() === again.join(), detail: "" });
    }
  } finally {
    rmSync(brainRoot, { recursive: true, force: true });
  }
  for (const c of checks) console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.name}${c.detail ? ` (${c.detail})` : ""}`);
  const ok = checks.every((c) => c.pass);
  console.log(ok ? `conformance PASS for ${spec.name}` : `conformance FAIL for ${spec.name}`);
  return ok ? 0 : 1;
}

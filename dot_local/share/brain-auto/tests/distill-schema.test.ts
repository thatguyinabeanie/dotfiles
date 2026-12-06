import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseDistillOps, schemaText, validateAgainstSchema } from "../src/distill/schema.ts";

const good = {
  schema: "distill_ops@1",
  summary: "One log line.",
  ops: [
    {
      target_path: "01-projects/home-assistant/Home Assistant.md",
      action: "append_section",
      section_heading: "## Log",
      before: null,
      content: "- 12/05/2026: x",
      create_meta: null,
      source_wikilink: "[[2026-12-05--agent-sessions]]",
      evidence_quote: "exact short phrase",
      as_of: "12/05/2026",
      sensitivity: "routine",
      sensitivity_reason: "",
    },
  ],
};

describe("schema file", () => {
  test("dot_config/brain-distill/distill_ops.schema.json equals the embedded schema byte for byte", () => {
    // tests/ -> brain-auto -> share -> dot_local -> repo root
    const file = join(import.meta.dir, "..", "..", "..", "..", "dot_config", "brain-distill", "distill_ops.schema.json");
    expect(readFileSync(file, "utf8")).toBe(schemaText());
  });
});

describe("validation", () => {
  test("accepts the contract example", () => {
    expect(validateAgainstSchema(good)).toEqual([]);
  });
  test("rejects missing, extra, and mistyped fields", () => {
    const bad = structuredClone(good) as Record<string, unknown> & { ops: Record<string, unknown>[] };
    delete bad.ops[0]!.as_of;
    bad.ops[0]!.extra = 1;
    bad.ops[0]!.action = "delete_note";
    const errs = validateAgainstSchema(bad);
    expect(errs.some((e) => e.includes("as_of: required"))).toBe(true);
    expect(errs.some((e) => e.includes("extra: unexpected"))).toBe(true);
    expect(errs.some((e) => e.includes("action: must be one of"))).toBe(true);
  });
});

describe("stdout extraction", () => {
  const raw = JSON.stringify(good);
  test.each([
    ["plain JSON", raw],
    ["markdown fence", `Here you go:\n\`\`\`json\n${raw}\n\`\`\`\n`],
    ["claude envelope (result string)", JSON.stringify({ type: "result", result: raw })],
    ["claude envelope (structured_output)", JSON.stringify({ type: "result", result: "", structured_output: good })],
    ["gemini envelope with fenced response", JSON.stringify({ response: `\`\`\`json\n${raw}\n\`\`\`` })],
    ["prose around the object", `Sure. ${raw} Done.`],
  ])("%s", (_name, out) => {
    const r = parseDistillOps(out);
    expect(r.ok).toBe(true);
  });
  test("garbage fails with an error string for the repair prompt", () => {
    const r = parseDistillOps("I could not do that.");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("distill_ops@1");
  });
  test("a wrong schema value fails validation instead of extraction", () => {
    const r = parseDistillOps(JSON.stringify({ ...good, schema: "distill_ops@2" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("$.schema");
  });
});

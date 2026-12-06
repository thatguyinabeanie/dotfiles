// distill_ops@1: the only output shape the AI may return (Two-Stage Brain Automation Plan, Contract 4).
// The schema lives here so every backend gets the same bytes. dot_config/brain-distill/distill_ops.schema.json
// is the human-readable copy; tests/distill-schema.test.ts fails if the two ever differ.
// The validator below interprets this schema (a small JSON Schema subset), so there is one source of truth.

export const SCHEMA_ID = "distill_ops@1";

export const ACTIONS = ["create_note", "append_section", "replace_exact"] as const;
export const NOTE_TYPES = ["design", "note", "project", "resource", "runbook"] as const;

export type Action = (typeof ACTIONS)[number];

export interface CreateMeta {
  title: string;
  note_type: string;
  tags: string[];
  see_also: string[];
}

export interface DistillOp {
  target_path: string;
  action: Action;
  section_heading: string | null;
  before: string | null;
  content: string;
  create_meta: CreateMeta | null;
  source_wikilink: string;
  evidence_quote: string;
  as_of: string;
  sensitivity: "routine" | "sensitive";
  sensitivity_reason: string;
}

export interface DistillOps {
  schema: typeof SCHEMA_ID;
  summary: string;
  ops: DistillOp[];
}

// Every property is required and nullable fields use a type list, so the same schema also works with
// strict structured-output modes (codex --output-schema) that refuse optional properties.
export const DISTILL_OPS_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "distill_ops@1",
  type: "object",
  additionalProperties: false,
  required: ["schema", "summary", "ops"],
  properties: {
    schema: { type: "string", enum: ["distill_ops@1"] },
    summary: { type: "string", maxLength: 1000 },
    ops: {
      type: "array",
      maxItems: 50,
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "target_path", "action", "section_heading", "before", "content", "create_meta",
          "source_wikilink", "evidence_quote", "as_of", "sensitivity", "sensitivity_reason",
        ],
        properties: {
          target_path: { type: "string", minLength: 4, maxLength: 300 },
          action: { type: "string", enum: ["create_note", "append_section", "replace_exact"] },
          section_heading: { type: ["string", "null"], maxLength: 200 },
          before: { type: ["string", "null"], maxLength: 4000 },
          content: { type: "string", minLength: 1, maxLength: 6000 },
          create_meta: {
            type: ["object", "null"],
            additionalProperties: false,
            required: ["title", "note_type", "tags", "see_also"],
            properties: {
              title: { type: "string", minLength: 1, maxLength: 120 },
              note_type: { type: "string", enum: ["design", "note", "project", "resource", "runbook"] },
              tags: { type: "array", maxItems: 8, items: { type: "string", minLength: 1, maxLength: 40 } },
              see_also: { type: "array", maxItems: 8, items: { type: "string", minLength: 1, maxLength: 120 } },
            },
          },
          source_wikilink: { type: "string", pattern: "^\\[\\[[^\\[\\]|#]+\\]\\]$" },
          evidence_quote: { type: "string", minLength: 1, maxLength: 300 },
          as_of: { type: "string", pattern: "^\\d{2}/\\d{2}/\\d{4}$" },
          sensitivity: { type: "string", enum: ["routine", "sensitive"] },
          sensitivity_reason: { type: "string", maxLength: 300 },
        },
      },
    },
  },
} as const;

/** Canonical schema text (2-space JSON plus newline). The config file must equal this byte for byte. */
export function schemaText(): string {
  return JSON.stringify(DISTILL_OPS_SCHEMA, null, 2) + "\n";
}

// ---- validator (JSON Schema subset: type, enum, required, properties, additionalProperties, items,
// minLength, maxLength, minItems, maxItems, pattern) -------------------------------------------------

type Json = unknown;
type Node = Record<string, unknown>;

function typeOf(v: Json): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (Number.isInteger(v)) return "integer";
  return typeof v;
}

function typeMatches(v: Json, want: string): boolean {
  const t = typeOf(v);
  return t === want || (want === "number" && t === "integer");
}

function check(v: Json, s: Node, path: string, errs: string[]): void {
  if (errs.length >= 20) return;
  if (s.type !== undefined) {
    const types = Array.isArray(s.type) ? (s.type as string[]) : [s.type as string];
    if (!types.some((t) => typeMatches(v, t))) {
      errs.push(`${path}: expected ${types.join(" or ")}, got ${typeOf(v)}`);
      return;
    }
  }
  if (Array.isArray(s.enum) && !(s.enum as Json[]).includes(v)) {
    errs.push(`${path}: must be one of ${(s.enum as Json[]).map((e) => JSON.stringify(e)).join(", ")}`);
  }
  if (typeof v === "string") {
    if (typeof s.minLength === "number" && v.length < s.minLength) errs.push(`${path}: shorter than ${s.minLength}`);
    if (typeof s.maxLength === "number" && v.length > s.maxLength) errs.push(`${path}: longer than ${s.maxLength}`);
    if (typeof s.pattern === "string" && !new RegExp(s.pattern, "u").test(v)) errs.push(`${path}: does not match ${s.pattern}`);
  }
  if (Array.isArray(v)) {
    if (typeof s.minItems === "number" && v.length < s.minItems) errs.push(`${path}: fewer than ${s.minItems} items`);
    if (typeof s.maxItems === "number" && v.length > s.maxItems) errs.push(`${path}: more than ${s.maxItems} items`);
    if (s.items && typeof s.items === "object") v.forEach((item, i) => check(item, s.items as Node, `${path}[${i}]`, errs));
  }
  if (typeOf(v) === "object") {
    const obj = v as Record<string, Json>;
    const props = (s.properties ?? {}) as Record<string, Node>;
    for (const key of (s.required as string[] | undefined) ?? []) {
      if (!Object.hasOwn(obj, key)) errs.push(`${path}.${key}: required`);
    }
    for (const [key, val] of Object.entries(obj)) {
      if (Object.hasOwn(props, key)) check(val, props[key] as Node, `${path}.${key}`, errs);
      else if (s.additionalProperties === false) errs.push(`${path}.${key}: unexpected property`);
    }
  }
}

/** Returns schema errors (empty = valid). Paths start at `$`. */
export function validateAgainstSchema(value: Json, schema: Node = DISTILL_OPS_SCHEMA as unknown as Node): string[] {
  const errs: string[] = [];
  check(value, schema, "$", errs);
  return errs;
}

// ---- stdout extraction -----------------------------------------------------------------------------

function tryParse(s: string): Json | undefined {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

function isOpsShaped(v: Json): boolean {
  if (typeOf(v) !== "object") return false;
  const obj = v as Record<string, Json>;
  // An object with an ops array counts too, so a wrong "schema" value gets a precise validation error.
  return obj.schema === SCHEMA_ID || Array.isArray(obj.ops);
}

// Envelope fields CLIs wrap the reply in: claude --output-format json (structured_output, result),
// gemini -o json (response), and generic ones. Checked in this fixed order.
const ENVELOPE_KEYS = ["structured_output", "result", "response", "output", "text", "content", "message"];

function fromValue(v: Json, depth: number): Json | undefined {
  if (depth > 4 || v === undefined) return undefined;
  if (isOpsShaped(v)) return v;
  if (typeof v === "string") return fromText(v, depth + 1);
  if (typeOf(v) === "object") {
    const obj = v as Record<string, Json>;
    for (const k of ENVELOPE_KEYS) {
      if (Object.hasOwn(obj, k)) {
        const got = fromValue(obj[k], depth + 1);
        if (got !== undefined) return got;
      }
    }
  }
  return undefined;
}

function fromText(text: string, depth: number): Json | undefined {
  const t = text.trim();
  if (!t) return undefined;
  const direct = tryParse(t);
  if (direct !== undefined) {
    const got = fromValue(direct, depth);
    if (got !== undefined) return got;
  }
  // Markdown fences: ```json ... ``` (first fenced block that parses wins).
  for (const m of t.matchAll(/```[a-zA-Z]*\s*\n([\s\S]*?)\n\s*```/g)) {
    const inner = tryParse((m[1] ?? "").trim());
    const got = inner === undefined ? undefined : fromValue(inner, depth + 1);
    if (got !== undefined) return got;
  }
  // Prose around a single object: first "{" to last "}".
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a >= 0 && b > a) {
    const inner = tryParse(t.slice(a, b + 1));
    if (inner !== undefined) return fromValue(inner, depth + 1);
  }
  return undefined;
}

/** Finds the distill_ops object in raw CLI stdout (plain JSON, a CLI envelope, or fenced markdown). */
export function extractOps(stdout: string): Json | undefined {
  return fromText(stdout, 0);
}

export type ParseResult = { ok: true; value: DistillOps } | { ok: false; error: string };

/** Extract + validate. The error string is what the single repair retry sends back. */
export function parseDistillOps(stdout: string): ParseResult {
  const v = extractOps(stdout);
  if (v === undefined) return { ok: false, error: `no JSON object with "schema": "${SCHEMA_ID}" found in the reply` };
  const errs = validateAgainstSchema(v);
  if (errs.length) return { ok: false, error: errs.slice(0, 10).join("\n") };
  return { ok: true, value: v as DistillOps };
}

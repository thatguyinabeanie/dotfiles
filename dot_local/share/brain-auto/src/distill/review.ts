// Review queue: ops the router held back. The JSON payload lives in the local state dir
// (pending/<date>--review.json); the brain gets a checkbox note (_reports/distill/<date>--review.md).
// Checking a box and running `brain-auto distill --apply <that note>` applies exactly the checked ops.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeAtomic } from "../lib/collector.ts";
import type { PlannedOp } from "./apply.ts";
import type { BrainName } from "./settings.ts";
import { readJson, usDate, writeJson } from "./settings.ts";

export type ItemStatus = "pending" | "applied" | "failed";

export interface PendingItem {
  brain: BrainName;
  op_id: string;
  status: ItemStatus;
  reasons: string[];
  run_id: string;
  op: PlannedOp;
  /** YYYY-MM-DD when applied or failed. */
  resolved_on: string | null;
  /** Failure reason label (no content). */
  result: string;
}

export interface PendingFile {
  date: string;
  items: PendingItem[];
}

export function pendingPath(pendingDir: string, date: string): string {
  return join(pendingDir, `${date}--review.json`);
}

export function reviewNoteRel(date: string): string {
  return `_reports/distill/${date}--review.md`;
}

export function loadPending(pendingDir: string, date: string): PendingFile {
  return readJson<PendingFile>(pendingPath(pendingDir, date), { date, items: [] });
}

export function savePending(pendingDir: string, file: PendingFile): void {
  file.items.sort((a, b) => (a.brain + a.op_id < b.brain + b.op_id ? -1 : a.brain + a.op_id > b.brain + b.op_id ? 1 : 0));
  writeJson(pendingPath(pendingDir, file.date), file);
}

/** Adds new items; an op_id already queued for the same brain keeps its existing status. */
export function mergePending(file: PendingFile, items: PendingItem[]): number {
  let added = 0;
  for (const it of items) {
    if (file.items.some((x) => x.brain === it.brain && x.op_id === it.op_id)) continue;
    file.items.push(it);
    added++;
  }
  return added;
}

const CHECK_LINE = /^- \[([ xX])\] `op:([0-9a-f]{8})`/;

/** op_ids whose box is checked in a review note. */
export function checkedOpIds(markdown: string): Set<string> {
  const out = new Set<string>();
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const m = CHECK_LINE.exec(line);
    if (m && m[1] !== " ") out.add(m[2] as string);
  }
  return out;
}

const PREVIEW = 600;

function quoteBlock(label: string, text: string): string[] {
  const t = text.length > PREVIEW ? `${text.slice(0, PREVIEW)} …(truncated)` : text;
  return [`  - ${label}:`, ...t.replace(/\r\n/g, "\n").split("\n").map((l) => `    > ${l}`)];
}

/** Renders the brain's review note for one brain and date. Keeps boxes the user already checked. */
export function renderReviewNote(file: PendingFile, brain: BrainName, checked: Set<string>): string {
  const items = file.items.filter((i) => i.brain === brain);
  const pending = items.filter((i) => i.status === "pending");
  const done = items.filter((i) => i.status !== "pending");
  const lines = [
    "---",
    `id: ${file.date}--review`,
    "aliases: []",
    "tags:",
    "  - report",
    "  - distill-review",
    "type: report",
    `updated: ${file.date}`,
    "---",
    "",
    `# Distill review ${usDate(file.date)}`,
    "",
    "Written by `brain-auto distill`. These changes were held back for a person to check.",
    `Check the box of each change to keep, then run \`brain-auto distill --apply "<path to this note>"\`.`,
    "Unchecked items stay here and are never applied.",
    "",
    "## Waiting for review",
    "",
  ];
  if (!pending.length) lines.push("Nothing waiting.", "");
  for (const it of pending) {
    const op = it.op;
    const box = checked.has(it.op_id) ? "x" : " ";
    lines.push(`- [${box}] \`op:${it.op_id}\` ${op.action} → \`${op.target_path}\``);
    lines.push(`  - Why held: ${it.reasons.join("; ")}`);
    if (op.original_target_path) lines.push(`  - Asked for: \`${op.original_target_path}\``);
    if (op.section_heading) lines.push(`  - Section: ${op.section_heading}`);
    lines.push(`  - Source: ${op.source_wikilink}, as of ${op.as_of}`);
    if (op.sensitivity_reason) lines.push(`  - AI note: ${op.sensitivity_reason}`);
    if (op.before) lines.push(...quoteBlock("Replaces", op.before));
    lines.push(...quoteBlock(op.action === "create_note" ? `New note "${op.create_meta?.title ?? ""}"` : "Content", op.content));
    lines.push("");
  }
  lines.push("## Done", "");
  if (!done.length) lines.push("Nothing yet.", "");
  for (const it of done) {
    const when = it.resolved_on ? usDate(it.resolved_on) : "";
    lines.push(`- \`op:${it.op_id}\` ${it.op.action} → \`${it.op.target_path}\`: ${it.status} ${when}${it.result ? ` (${it.result})` : ""}`.trimEnd());
  }
  return lines.join("\n").trimEnd() + "\n";
}

/** Rewrites the brain's review note, keeping checks the user made but has not applied yet. */
export function writeReviewNote(brainRoot: string, file: PendingFile, brain: BrainName): string {
  const abs = join(brainRoot, ...reviewNoteRel(file.date).split("/"));
  const checked = existsSync(abs) ? checkedOpIds(readFileSync(abs, "utf8")) : new Set<string>();
  writeAtomic(abs, renderReviewNote(file, brain, checked));
  return abs;
}

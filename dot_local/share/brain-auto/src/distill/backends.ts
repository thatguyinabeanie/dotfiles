// The single swappable AI seam. Every adapter runs from a new empty temp dir, gets the same prompt bundle,
// and must answer with distill_ops@1 JSON on stdout. Flags were checked with `<cli> --help` on home-mac,
// 12/05/2026 (claude 2.1.337). Nothing here gives a backend write tools; brain-auto does every write.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { schemaText } from "./schema.ts";

export interface BackendRunOptions {
  model: string;
  maxBudgetUsd: number;
  /** Executable for the `command` backend. */
  command?: string;
  timeoutMs: number;
}

interface Invocation {
  argv: string[];
  /** Text piped to stdin, or null to close stdin immediately. */
  stdin: string | null;
  /** Read the reply from this file instead of stdout (codex -o). */
  replyFile?: string;
}

interface BuildContext {
  prompt: string;
  model: string;
  maxBudgetUsd: number;
  workDir: string;
  /** Private file outside workDir for a reply the CLI writes itself (codex -o). */
  replyPath: string;
  schemaPath: string;
  schemaInline: string;
  command: string;
}

export interface BackendSpec {
  name: string;
  /** false: `distill` refuses it until `distill --test-backend <name>` passes and this is flipped. */
  enabled: boolean;
  note: string;
  build(c: BuildContext): Invocation;
}

/** Prompts passed as an argument (agy, pi) must stay under ARG_MAX (1 MiB on macOS) with room to spare. */
export const MAX_ARG_PROMPT_BYTES = 512 * 1024;

export const BACKENDS: Record<string, BackendSpec> = {
  claude: {
    name: "claude",
    enabled: true,
    // No --max-turns: it is not in `claude --help` (2.1.337). --tools "" leaves no tools, so one turn is all
    // it can do. Not --bare: that ignores OAuth logins. Limitation: ~/.claude/CLAUDE.md still loads.
    note: "prompt on stdin; --tools \"\" --disable-slash-commands --strict-mcp-config --no-session-persistence --json-schema",
    build: (c) => ({
      argv: [
        "claude", "-p", "--model", c.model, "--tools", "", "--disable-slash-commands", "--strict-mcp-config",
        "--no-session-persistence", "--output-format", "json", "--json-schema", c.schemaInline,
        "--max-budget-usd", String(c.maxBudgetUsd),
      ],
      stdin: c.prompt,
    }),
  },
  agy: {
    name: "agy",
    enabled: true,
    // agy --help documents no stdin prompt, so the bundle is the -p argument (or the positional prompt if
    // -p is a plain switch: both parse the same way when -p comes last). Confirm on the first live run.
    note: "prompt as the last argument; --mode plan --disable-slash-commands --json-schema <file>",
    build: (c) => ({
      argv: [
        "agy", "--model", c.model, "--effort", "low", "--mode", "plan", "--disable-slash-commands",
        "--output-format", "json", "--json-schema", c.schemaPath, "-p", c.prompt,
      ],
      stdin: null,
    }),
  },
  gemini: {
    name: "gemini",
    enabled: true,
    // gemini --help: "-p ... Appended to input on stdin (if any)". Plan mode is read-only.
    note: "prompt on stdin with -p \"\"; --approval-mode plan",
    build: (c) => ({ argv: ["gemini", "-m", c.model, "--approval-mode", "plan", "-p", ""], stdin: c.prompt }),
  },
  pi: {
    name: "pi",
    enabled: true,
    // Text mode, not --mode json: json mode streams events whose shape is not documented in --help.
    // The reply is validated the same way either way.
    note: "prompt as the last argument; --no-tools --no-session --no-context-files --no-skills --no-extensions --no-prompt-templates",
    build: (c) => ({
      argv: [
        "pi", "-p", "--model", c.model, "--no-tools", "--no-session", "--no-context-files", "--no-skills",
        "--no-extensions", "--no-prompt-templates", "--thinking", "minimal", c.prompt,
      ],
      stdin: null,
    }),
  },
  codex: {
    name: "codex",
    // TODO(enable codex): `codex exec --help` (12/05/2026) lists `-s, --sandbox read-only`, `--skip-git-repo-check`,
    // `--ephemeral`, `--ignore-user-config`, `--output-schema <FILE>` and `-o <FILE>`, so the read-only flag
    // exists. It stays disabled until `brain-auto distill --test-backend codex` passes on a live run; then set
    // enabled: true. Note codex has no no-tools switch: read-only sandbox is the strongest limit it offers.
    enabled: false,
    note: "prompt on stdin (-); --sandbox read-only --ephemeral --ignore-user-config --output-schema; reply from -o file",
    build: (c) => ({
      argv: [
        "codex", "exec", "-m", c.model, "--sandbox", "read-only", "--skip-git-repo-check", "--ephemeral",
        "--ignore-user-config", "--color", "never", "--output-schema", c.schemaPath, "-o", c.replyPath, "-",
      ],
      stdin: c.prompt,
      replyFile: c.replyPath,
    }),
  },
  command: {
    name: "command",
    enabled: true,
    // Custom adapter: DISTILL_COMMAND names an executable that reads the bundle on stdin and prints
    // distill_ops@1 JSON. Used by tests and scratch runs with a fake backend; no AI CLI involved.
    note: "DISTILL_COMMAND executable; prompt on stdin; env DISTILL_MODEL and DISTILL_SCHEMA_PATH",
    build: (c) => {
      if (!c.command) throw new Error("backend \"command\" needs DISTILL_COMMAND (path to an executable)");
      return { argv: [c.command], stdin: c.prompt };
    },
  },
};

export function getBackend(name: string): BackendSpec {
  const b = Object.hasOwn(BACKENDS, name) ? BACKENDS[name] : undefined;
  if (!b) throw new Error(`unknown backend "${name}" (known: ${Object.keys(BACKENDS).join(", ")})`);
  return b;
}

export interface BackendResult {
  ok: boolean;
  stdout: string;
  /** Short failure description for logs. Never includes stdout or stderr text. */
  error: string;
  exitCode: number | null;
  timedOut: boolean;
  /** Files the backend left in its work dir (should be none: it must not write). */
  strayFiles: string[];
}

const MAX_STDOUT = 4 * 1024 * 1024;

/** Runs one backend once in a fresh empty temp dir, then removes the dir. */
export async function runBackend(spec: BackendSpec, prompt: string, o: BackendRunOptions): Promise<BackendResult> {
  const parent = mkdtempSync(join(tmpdir(), "brain-distill-"));
  const workDir = join(parent, "work");
  const schemaPath = join(parent, "distill_ops.schema.json");
  try {
    // mkdtemp gives an empty dir; the schema sits beside it, not in it, so the backend's cwd stays empty.
    mkdirSync(workDir);
    writeFileSync(schemaPath, schemaText(), "utf8");
    const inv = spec.build({
      prompt,
      model: o.model,
      maxBudgetUsd: o.maxBudgetUsd,
      workDir,
      replyPath: join(parent, "reply.txt"),
      schemaPath,
      schemaInline: JSON.stringify(JSON.parse(schemaText())),
      command: o.command ?? "",
    });
    if (inv.stdin === null && Buffer.byteLength(prompt) > MAX_ARG_PROMPT_BYTES) {
      return fail(`prompt is ${Buffer.byteLength(prompt)} bytes, over the ${MAX_ARG_PROMPT_BYTES}-byte argument cap for ${spec.name}`);
    }
    const env: Record<string, string | undefined> = { ...process.env, DISTILL_MODEL: o.model, DISTILL_SCHEMA_PATH: schemaPath };
    delete env.CLAUDECODE; // a nested claude -p refuses to start inside a Claude Code session otherwise
    let proc;
    try {
      proc = Bun.spawn(inv.argv, {
        cwd: workDir,
        env,
        stdin: inv.stdin === null ? "ignore" : new Blob([inv.stdin]),
        stdout: "pipe",
        stderr: "pipe",
      });
    } catch (err) {
      return fail(`could not start ${inv.argv[0]}: ${err instanceof Error ? err.message : String(err)}`);
    }
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill("SIGKILL");
    }, o.timeoutMs);
    const [stdout] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    const code = await proc.exited;
    clearTimeout(timer);
    const strayFiles = readdirSync(workDir);
    if (timedOut) return { ...fail(`timed out after ${Math.round(o.timeoutMs / 1000)}s`), timedOut: true, strayFiles };
    if (code !== 0) return { ...fail(`exit code ${code}`), exitCode: code, strayFiles };
    let reply = stdout;
    if (inv.replyFile) {
      try {
        reply = readFileSync(inv.replyFile, "utf8");
      } catch {
        return { ...fail("reply file missing"), exitCode: code, strayFiles };
      }
    }
    if (reply.length > MAX_STDOUT) return { ...fail(`reply larger than ${MAX_STDOUT} bytes`), exitCode: code, strayFiles };
    return { ok: true, stdout: reply, error: "", exitCode: code, timedOut: false, strayFiles };
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
}

function fail(error: string): BackendResult {
  return { ok: false, stdout: "", error, exitCode: null, timedOut: false, strayFiles: [] };
}

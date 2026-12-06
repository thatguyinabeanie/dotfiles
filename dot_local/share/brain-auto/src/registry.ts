// Subcommand registry. Later modules (collectors, distill, prune) plug in with registerCommand()
// from the marked block in cli.ts, so this file never needs editing to add a command.

export type CommandHandler = (args: string[]) => Promise<number | void> | number | void;

const commands = new Map<string, { handler: CommandHandler; summary: string }>();

export function registerCommand(name: string, summary: string, handler: CommandHandler): void {
  commands.set(name, { handler, summary });
}

export function listCommands(): { name: string; summary: string }[] {
  return [...commands.entries()].map(([name, c]) => ({ name, summary: c.summary }));
}

export function helpText(): string {
  const lines = ["brain-auto: two-stage brain automation", "", "Usage: brain-auto <command> [args]", "", "Commands:"];
  for (const c of listCommands()) lines.push(`  ${c.name.padEnd(10)} ${c.summary}`);
  lines.push("", "Run `brain-auto <command> --help` for command help.");
  return lines.join("\n");
}

/** Returns the process exit code. */
export async function runCli(argv: string[]): Promise<number> {
  const [name, ...rest] = argv;
  if (!name || name === "--help" || name === "-h" || name === "help") {
    console.log(helpText());
    return 0;
  }
  const cmd = commands.get(name);
  if (!cmd) {
    console.error(`brain-auto: unknown command "${name}"\n\n${helpText()}`);
    return 2;
  }
  try {
    const code = await cmd.handler(rest);
    return typeof code === "number" ? code : 0;
  } catch (err) {
    console.error(`brain-auto ${name}: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

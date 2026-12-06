import { describe, expect, test } from "bun:test";
import { parseKeyValueConf } from "../src/lib/config.ts";
import { helpText, listCommands, registerCommand, runCli } from "../src/registry.ts";

describe("registry", () => {
  test("runs a registered command with its args and returns its exit code", async () => {
    let seen: string[] = [];
    registerCommand("t-echo", "test command", (args) => {
      seen = args;
      return 7;
    });
    expect(await runCli(["t-echo", "habits", "--x"])).toBe(7);
    expect(seen).toEqual(["habits", "--x"]);
    expect(listCommands().some((c) => c.name === "t-echo")).toBe(true);
    expect(helpText()).toContain("t-echo");
  });
  test("unknown command exits 2, handler errors exit 1", async () => {
    expect(await runCli(["nope"])).toBe(2);
    registerCommand("t-boom", "test", () => {
      throw new Error("boom");
    });
    expect(await runCli(["t-boom"])).toBe(1);
  });
});

describe("parseKeyValueConf", () => {
  test("handles comments, quotes, ~ and $HOME", () => {
    const out = parseKeyValueConf("# c\nMACHINE_ID=home-mac\nWORK_BRAIN_DIR=\"~/w\"\nB='$HOME/b'\nbad line\n", "/h");
    expect(out).toEqual({ MACHINE_ID: "home-mac", WORK_BRAIN_DIR: "/h/w", B: "/h/b" });
  });
  test("drops keys outside the allow list", () => {
    expect(parseKeyValueConf("A=1\nB=2", "/h", ["A"])).toEqual({ A: "1" });
  });
});

import { describe, expect, test } from "bun:test";
import { leakCheck, redactText, redactWithCount } from "../src/lib/redact.ts";

// Fake tokens are assembled at runtime so no literal looks like a real secret to scanners.
const fake = (prefix: string, n: number, ch = "a") => prefix + ch.repeat(n);

describe("redactText", () => {
  test("redacts provider tokens", () => {
    for (const t of [
      "AKIA" + "A".repeat(16),
      fake("sk-", 24),
      fake("sk-ant-", 24),
      fake("ghp_", 24),
      fake("github_pat_", 24),
      fake("xoxb-", 12, "1"),
      "eyJ" + "a".repeat(12) + ".payload.sig",
    ]) {
      expect(redactText(`use ${t} now`)).toBe("use [REDACTED] now");
    }
  });

  test("redacts key=value secrets but keeps the key", () => {
    expect(redactText("password: hunter2")).toBe("password: [REDACTED]");
    expect(redactText("API_KEY=abc123")).toBe("API_KEY=[REDACTED]");
  });

  test("redacts private key blocks, including unterminated ones", () => {
    const pem = "-----BEGIN RSA PRIVATE KEY-----\nabc\ndef\n-----END RSA PRIVATE KEY-----";
    expect(redactText(`x\n${pem}\ny`)).toBe("x\n[REDACTED]\ny");
    expect(redactText("-----BEGIN PRIVATE KEY-----\nabc")).toBe("[REDACTED]");
  });

  test("redacts long hex and mixed-case base64 blobs", () => {
    expect(redactText("h " + "ab12".repeat(10))).toBe("h [REDACTED]");
    expect(redactText("b " + "Ab1".repeat(12))).toBe("b [REDACTED]");
  });

  test("leaves paths, plain words and short ids alone", () => {
    const keep = "see /Users/someone/source/some-project/src/index.ts and 9f3c2a1b4e8d";
    expect(redactText(keep)).toBe(keep);
    expect(redactText("a".repeat(40))).toBe("a".repeat(40));
  });

  test("counts redactions and is idempotent", () => {
    const { text, count } = redactWithCount(`${fake("sk-", 24)} and password=x`);
    expect(count).toBe(2);
    expect(redactText(text)).toBe(text);
  });
});

describe("leakCheck", () => {
  test("matches case-insensitively and returns matched words", () => {
    expect(leakCheck("About Project Zebra today", ["zebra", "other"])).toEqual(["zebra"]);
  });
  test("clean text and empty list return no hits", () => {
    expect(leakCheck("nothing here", ["zebra"])).toEqual([]);
    expect(leakCheck("zebra", [])).toEqual([]);
  });
});

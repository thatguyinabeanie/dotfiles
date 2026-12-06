// Central secret redaction. Consolidates the Perl regexes duplicated in dot_local/lib/claude-digest.sh,
// dot_local/bin/executable_self-reflect and dot_local/bin/executable_unanswered-scan (same rules, same order).
import { loadLeakWords } from "./config.ts";

export const REDACTED = "[REDACTED]";

/** Long base64-like blob: redact only when it has upper, lower and a digit, and under 3 slashes (skips paths and words). */
function isSecretBlob(t: string): boolean {
  const slashes = (t.match(/\//g) ?? []).length;
  return slashes <= 2 && /[A-Z]/.test(t) && /[a-z]/.test(t) && /[0-9]/.test(t);
}

export function redactWithCount(input: string): { text: string; count: number } {
  let n = 0;
  const r = () => {
    n++;
    return REDACTED;
  };
  let s = input;
  s = s.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|(?![\s\S]))/g, r);
  s = s.replace(/\bAKIA[0-9A-Z]{16}\b/g, r);
  s = s.replace(/\bsk-(?:ant-)?[A-Za-z0-9_-]{16,}/g, r);
  s = s.replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g, r);
  s = s.replace(/\bgithub_pat_[A-Za-z0-9_]{20,}/g, r);
  s = s.replace(/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, r);
  s = s.replace(/\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)*/g, r);
  s = s.replace(/\b((?:password|passwd|pwd|token|secret|api[_-]?key|apikey)\s*[=:]\s*)(?!\[REDACTED\])[^\s"',;]+/gi, (_m, p1: string) => p1 + r());
  s = s.replace(/\b[A-Fa-f0-9]{32,}\b/g, r);
  s = s.replace(/(?<![A-Za-z0-9+/=_\-.~])([A-Za-z0-9+/_-]{32,}={0,2})(?![A-Za-z0-9+/=_-])/g, (m) => (isSecretBlob(m) ? r() : m));
  return { text: s, count: n };
}

export function redactText(s: string): string {
  return redactWithCount(s).text;
}

/**
 * Leak-word scan. Words come from LEAK_WORDS in brains.conf (case-insensitive substring match),
 * or from the optional second argument. Returns the matched words (empty array = clean).
 * Never write the returned words into a note or log: report only the count.
 */
export function leakCheck(s: string, leakWords: string[] = loadLeakWords()): string[] {
  const hay = s.toLowerCase();
  return leakWords.filter((w) => w && hay.includes(w.toLowerCase()));
}

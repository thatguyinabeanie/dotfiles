"""Rules for work cards in the personal vault (macOS, Python standard library only, no AI).

Used by brain-gate (pre-commit, checks the staged blobs) and brain-health (checks the working tree), so
the rules live in one place. Source of the rules: the One Brain Migration Plan, sections 1.2 (card
template and rules) and 3.3 (enforcement), as of 12/05/2026.

Everything under <vault>/work/ must be a card, one of the named hub files, or nothing:
  - work/<company>/...  is the only allowed shape. A file directly in work/ is refused.
  - Only .md files are allowed (a .DS_Store file is ignored).
  - A hub file (HUBS, directly in work/<company>/) skips the card fields but still gets the
    detail-term check and the code-fence check.
  - A card needs frontmatter with type: work-card, company equal to its folder, a field, a source_url
    (with a scheme), collected, collected_by, as_of (dates as YYYY-MM-DD) and sensitivity: surface.
  - Word caps: Gist plus links at most CAP_MAIN words, the "My part" block at most CAP_MINE more.
  - No fenced code blocks (code is detail).
  - No hit on a detail term. The terms are the space-separated LEAK_WORDS from the local brains config,
    matched as whole words, any case. A machine without that config skips only this check.
    Names of coworkers and clients are allowed by decision (12/05/2026), so the term list is the
    config's explicit words only, never built from the work brain's file names.
"""
import os
import re

CAP_MAIN = 120
CAP_MINE = 80
# Plan 1.1 names these three hub files. Plan 3.3 says "4 to 5" per company, so this list may need to
# grow (unverified gap).
HUBS = frozenset({"Work Home.md", "Work Projects.md", "Work Hubs.md"})
REQUIRED = ("company", "field", "source_url", "collected", "collected_by", "as_of")
DATE_KEYS = ("collected", "as_of")
IGNORED_NAMES = frozenset({".DS_Store"})
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_FENCE = re.compile(r"(?m)^[ \t]*(```|~~~)")
_MINE = re.compile(r"(?m)^##[ \t]+My part\b.*$")
_H2 = re.compile(r"(?m)^##[ \t]")


def detail_terms(conf):
    """Terms from the local config (conf is brains_conf.load()). Empty when the config has none."""
    return [t for t in (conf.get("LEAK_WORDS") or "").split() if t]


def parse(text):
    """Returns (frontmatter {key: str}, body). Frontmatter is None when the note has none.
    Top-level keys only; a key with a list value is stored as the empty string."""
    if not text.startswith("---\n"):
        return None, text
    end = text.find("\n---", 4)
    if end < 0:
        return None, text
    fm = {}
    for line in text[4:end].splitlines():
        m = re.match(r"^([A-Za-z_][\w-]*):[ \t]*(.*)$", line)
        if m:
            val = m.group(2).split(" #", 1)[0].strip()  # drop a trailing "  # comment"
            if len(val) >= 2 and val[0] == val[-1] and val[0] in "'\"":
                val = val[1:-1]
            fm[m.group(1)] = val
    nl = text.find("\n", end + 1)
    return fm, (text[nl + 1:] if nl >= 0 else "")


def word_counts(body):
    """(words in Gist plus links, words in the My part block). The My part block runs from its
    '## My part' heading to the next '## ' heading."""
    m = _MINE.search(body)
    if not m:
        return len(body.split()), 0
    nxt = _H2.search(body, m.end())
    mine = body[m.start(): nxt.start() if nxt else len(body)]
    rest = body[:m.start()] + (body[nxt.start():] if nxt else "")
    return len(rest.split()), len(mine.split())


def detail_hits(text, terms):
    return [t for t in terms if re.search(r"(?<![\w])" + re.escape(t) + r"(?![\w])", text, re.I)]


def check_file(rel, text, terms):
    """Problems for one file at vault-relative POSIX path rel (must start with 'work/'). [] means ok."""
    parts = rel.split("/")
    name = parts[-1]
    if parts[0] != "work" or name in IGNORED_NAMES:
        return []
    if len(parts) < 3:
        return ["a file directly in work/ is not allowed, put it under work/<company>/"]
    company = parts[1]
    if not name.endswith(".md"):
        return ["only .md cards are allowed under work/ (found a non-markdown file)"]
    problems = []
    is_hub = len(parts) == 3 and name in HUBS
    fm, body = parse(text)
    if not is_hub:
        if fm is None:
            return ["no frontmatter, a card needs the fields in the card template"]
        if fm.get("type") != "work-card":
            problems.append("type must be work-card")
        if fm.get("company") != company:
            problems.append(f"company is '{fm.get('company', '')}' but the folder is work/{company}/")
        for k in REQUIRED:
            if k != "company" and not fm.get(k):
                problems.append(f"missing {k}" + (" (a card with no source is not a card)" if k == "source_url" else ""))
        if fm.get("source_url") and "://" not in fm["source_url"]:
            problems.append("source_url must be a link with a scheme (https://...)")
        for k in DATE_KEYS:
            if fm.get(k) and not _DATE.match(fm[k]):
                problems.append(f"{k} must be YYYY-MM-DD")
        if fm.get("sensitivity") != "surface":
            problems.append("sensitivity must be surface")
        main, mine = word_counts(body)
        if main > CAP_MAIN:
            problems.append(f"Gist plus links is {main} words, the cap is {CAP_MAIN}")
        if mine > CAP_MINE:
            problems.append(f"My part is {mine} words, the cap is {CAP_MINE}")
    if _FENCE.search(body):
        problems.append("fenced code block found (code is detail, keep it in the source)")
    hits = detail_hits(text, terms)
    if hits:
        problems.append(f"{len(hits)} detail term(s) matched: " + ", ".join(hits))
    return problems


def check_tree(root, terms):
    """Check every file under <root>/work/ in the working tree. Returns {relative path: [problems]}
    for files with problems. Dot-directories are skipped."""
    out = {}
    base = os.path.join(root, "work")
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith("."))
        for fn in sorted(filenames):
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, root).replace(os.sep, "/")
            if fn.endswith(".md"):
                with open(full, encoding="utf-8", errors="replace") as fh:
                    text = fh.read()
            else:
                text = ""
            problems = check_file(rel, text, terms)
            if problems:
                out[rel] = problems
    return out

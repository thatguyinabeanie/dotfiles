"""Optional local config for the brain scripts. Python standard library only.

File: $BRAINS_CONF, else ~/.config/assistant/brains.conf. It stays on this machine and is optional.
Format: KEY=VALUE lines, # comments, values may be wrapped in single or double quotes. A leading
~ or $HOME in a value is expanded. Only the keys in KEYS are accepted; a missing file or key is "".
"""
import os

KEYS = ("WORK_BRAIN_DIR", "SHARED_BRAIN_DIR", "BOOTCARD_SPRINT_FILE", "BOOTCARD_RADAR_FILE",
        "LEAK_WORDS", "LEAK_SCAN_SUBDIRS", "HISTORY_DIR", "JIRA_DEFAULT_PROJECT")


def is_work_mac():
    """True on a work Mac. WORK_ENVIRONMENT (env override, used by tests) wins, else the flag chezmoi
    stores at init. Work Macs treat the personal brain as read-only (12/09/2026): writers call this and skip."""
    import subprocess
    w = os.environ.get("WORK_ENVIRONMENT")
    if not w:
        try:
            w = subprocess.run(["/usr/bin/defaults", "read", "com.chezmoi.config", "work_environment"],
                               capture_output=True, text=True, timeout=10).stdout.strip()
        except (OSError, subprocess.SubprocessError):
            w = ""
    return w in ("true", "1")


def _expand(v):
    home = os.path.expanduser("~")
    if v == "~" or v.startswith("~/"):
        return home + v[1:]
    if v == "$HOME" or v.startswith("$HOME/"):
        return home + v[5:]
    return v


def load():
    conf = {k: "" for k in KEYS}
    path = os.environ.get("BRAINS_CONF") or os.path.expanduser("~/.config/assistant/brains.conf")
    try:
        with open(path, encoding="utf-8") as f:
            lines = f.read().splitlines()
    except OSError:
        return conf
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, val = line.partition("=")
        key, val = key.strip(), val.strip()
        if key not in conf:
            continue
        if len(val) >= 2 and val[0] == val[-1] and val[0] in "'\"":
            val = val[1:-1]
        conf[key] = _expand(val.strip())
    return conf

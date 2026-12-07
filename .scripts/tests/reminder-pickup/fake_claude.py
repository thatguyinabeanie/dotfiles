#!/usr/bin/env python3
"""Stand-in for `claude -p`. Prints a recorded real envelope (real-envelope.json) with structured_output
replaced by $FAKE_DIR/reply.json, and saves each prompt as $FAKE_DIR/prompt-<n>.txt so tests can count calls."""
import json
import os
import sys
from pathlib import Path

d = Path(os.environ["FAKE_DIR"])
n = len(list(d.glob("prompt-*.txt"))) + 1
(d / ("prompt-%d.txt" % n)).write_text(sys.stdin.read())
if os.environ.get("FAKE_CLAUDE_EXIT"):
    sys.exit(int(os.environ["FAKE_CLAUDE_EXIT"]))
env = json.load(open(Path(__file__).with_name("real-envelope.json")))
reply = (d / "reply.json").read_text()
try:
    env["structured_output"] = json.loads(reply)
except ValueError:
    env["structured_output"] = None
env["result"] = reply
print(json.dumps(env))

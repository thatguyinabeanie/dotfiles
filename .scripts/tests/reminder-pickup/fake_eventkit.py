#!/usr/bin/env python3
"""Stand-in for reminder-pickup-eventkit backed by a JSON file ($FAKE_STORE), same commands and exit codes.

$FAKE_ADD_FAIL_AFTER=N makes every add after the Nth exit 4, to simulate a crash mid-run.
"""
import json
import os
import sys

path = os.environ["FAKE_STORE"]
store = json.load(open(path))
cmd = sys.argv[1] if len(sys.argv) > 1 else ""

if cmd == "read":
    print(json.dumps({"default_list_id": store["default_list_id"], "lists": store["lists"],
                      "reminders": [r for r in store["reminders"] if not r.get("completed")]}))
elif cmd == "add":
    w = json.load(sys.stdin)
    fail_after = os.environ.get("FAKE_ADD_FAIL_AFTER")
    if fail_after is not None and store.get("adds", 0) >= int(fail_after):
        sys.stderr.write("simulated crash\n")
        sys.exit(4)
    if not w["notes"].startswith("Added by your assistant"):
        sys.exit(2)
    if w["list_id"] not in {l["id"] for l in store["lists"] if l["writable"]}:
        sys.exit(2)
    store["adds"] = store.get("adds", 0) + 1
    rid = "added-%d" % store["adds"]
    store["reminders"].append({"id": rid, "list_id": w["list_id"], "title": w["title"], "notes": w["notes"],
                               "due": w.get("due"), "created": "2026-12-07T12:00:00Z"})
    json.dump(store, open(path, "w"))
    print(json.dumps({"id": rid}))
else:
    sys.exit(2)

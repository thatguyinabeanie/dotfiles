### Label email

**You own organizing an inbox with Gmail labels only, with the user's approval before any label is created or applied.
This playbook never sends, deletes, or archives.**

1. Pick the time window (the worker used the last 30 days). List labels with the Gmail MCP `list_labels` and reuse any
   that fit.
2. Survey the window with `search_threads`, grouped by sender or topic, and propose a label scheme to the user. Ask the
   user first and wait for approval. Access is granted with confirmation required before sending, and anything
   outward-facing needs confirmation.
3. After approval, run `create_label` for the new labels.
4. Apply with `label_thread`, one narrow query per label. Page through results every time: keep requesting until there
   is no next-page token. A single unpaged pass missed 57 threads once.
5. Leave sensitive threads unlabeled and list them for the user. skip: no sensitive threads were found in the window.
6. Do not call any send, forward, reply, trash, or spam tool from this playbook.
7. Proof. Run each check and state the result. (a) Read counts back from Gmail, not from your own tally:
   `search_threads` with `label:<name>` for each label, and compare with the number you applied. (b) Check that
   unlabeled inbox threads are only the ones you meant to leave: search `in:inbox -has:userlabels` for the window. (c)
   State both numbers in the report, applied versus read back.

**Reply:** per label, the applied count versus the read-back count, the list of threads left unlabeled with the reason,
and any label whose counts differ.

Source runbook: /Users/gmendoza/.local/share/obsidian/03-areas/assistant/runbooks/Label Email.md
(as of December 5, 2026)

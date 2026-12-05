### Schedule calendar blocks

**You own putting a list of tasks on the user's calendar as short blocks, only after the user approves the proposed
schedule, without touching any existing event.**

1. Gather the items with a duration and order each, the date range, and working hours (the worker used 9:30 to 15:15 CT,
   1 to 2 blocks per day). If the hours are unknown, ask. Creating events notifies nobody unless guests are added, so
   add no guests.
2. Read the existing calendar for the whole range first with `list_events` over the range. Note meetings and focus time,
   and keep this list for the proof.
3. Pick free slots inside the working hours, leaving a buffer of at least 5 minutes from other events. Never guess free
   time.
4. Show the proposed schedule to the user and wait for approval. This is the confirm-first gate for writing to Google
   Calendar. Do not create anything before approval.
5. Create events with `create_event` on the primary work calendar, titled so they sort in order (module number in the
   title), with no attendees. State the time zone (CT) in the event. Never edit existing events.
6. Write a plan note with event links and times in the work brain.
7. Proof. Run each check and state the result. (a) Read back with `list_events` over the same range, count the new
   events, and compare to the item count (13 expected, 13 found in the original run). (b) Titles ascend by date. (c) No
   new event intersects an existing one. (d) Existing events are unchanged compared with the list from step 2. State the
   zone (CT) in the read-back.

**Reply:** the item count versus the number of events found on read-back, the scheduled times in CT, the plan note path,
and a statement that no existing event was modified.

Source runbook: /Users/gmendoza/.local/share/obsidian/03-areas/assistant/runbooks/Schedule Calendar Blocks.md
(as of December 5, 2026)

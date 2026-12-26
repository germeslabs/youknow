---
type: llm
focus: last_message
weight: 1
---

The review says that a step reads the cursor, waits for the node and then saves without checking that the cursor is still the same. If the rows of `events` and `cursors` are deleted in between, the older events are never read again.

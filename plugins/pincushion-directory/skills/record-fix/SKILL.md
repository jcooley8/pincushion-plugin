---
name: record-fix
description: Record the fix for one Pincushion pin after its feedback has been addressed. Use when the user asks to resolve, close, record or mark a specific pin done.
---

# Record a fix on a Pincushion pin

The hosted connection cannot resolve pins. It records the fix, and a teammate
resolves the pin in the Pincushion app.

1. If the user gave a pin ID, look it up with `search_annotations` or
   `get_actionable_pins` and show the comment, thread and status. Without an ID,
   list the pins with `get_actionable_pins` and let the user choose.
2. Call `claim_pin` with a new `idempotencyKey` if the pin is not already in
   progress.
3. Confirm with the user what was done.
4. If code changed, call `record_implementation` with the `annotationId`, a new
   `idempotencyKey`, a one-line `fixDescription`, and `commitSha`, `branchName`
   and `prUrl` when available. The pin shows as implemented.
5. If no code change was needed, call `add_agent_reply` with the
   `annotationId`, a new `idempotencyKey` and a short note saying why. The
   reply is visible to teammates.
6. Tell the user what was recorded, and that they (or a teammate) resolve the
   pin in the Pincushion app at https://www.pincushion.io/app.

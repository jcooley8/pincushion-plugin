---
name: pins
description: List the open Pincushion feedback pins for this project, grouped by page. Use when the user asks what feedback is open, what pins are pending, or what reviewers said.
---

# Show open Pincushion pins

1. If you do not know which project to use, call `get_project_context` first.
   Its `connection.projects` lists every project this connection covers; ask
   the user to pick one when there are several, and pass its `projectId` below.
2. Call `get_actionable_pins`. If the response starts with a Pincushion AI banner
   (lines starting with 🔔), show it first, unchanged.
3. If there are no pins, do not stop there. Say the project has no open pins
   yet, then offer to start a crit so there is feedback to work on:
   - Take the project's public page from `get_project_context` (its registered
     URLs). Show the user that exact URL and ask before starting.
   - When the user agrees, call `start_first_crit` with that URL and a new
     `idempotencyKey`. A localhost URL is refused; ask for a public one.
   - Poll `get_first_crit_status` with the returned job ID or token every
     30 seconds or so until it is done, telling the user it is running.
   - Then call `list_setup_pins` and show the new pins as below.
   If the user declines, say they can ask for a crit later or pin feedback on
   their live app from https://www.pincushion.io.
4. Group the pins by page URL. For each pin show its ID, status, author and the
   first line of the comment. Flag pins with new thread replies. Pincushion AI
   pins are ordinary pins; just note the author.
5. If the user gave a status (for example "approved" or "open"), show only those.
6. Offer to implement the approved pins or record a fix for a specific one.

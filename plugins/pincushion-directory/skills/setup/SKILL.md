---
name: setup
description: First run of Pincushion in this conversation. Checks the connected project, starts a first crit when there is no feedback yet, and shows the resulting pins. Use when the user asks to set up or try Pincushion, or right after connecting it.
---

# Set up Pincushion

The hosted connection signs in through your client's browser sign-in. There is
nothing to install and no key to paste.

1. Call `get_project_context`. Report the project name and its registered URLs.
   If `connection.projects` lists several projects, ask which one to use and
   pass its `projectId` to every later call.
2. If the connection has no project, tell the user to create one at
   https://www.pincushion.io/app, then reconnect Pincushion and ask again.
3. Call `get_actionable_pins`. If there are pins, show them as in the `pins`
   skill and stop here.
4. If there are none, offer a first crit: show the project's public URL and ask
   before starting. When the user agrees, call `start_first_crit` with that URL
   and a new `idempotencyKey`. A localhost URL is refused; ask for a public one.
5. Poll `get_first_crit_status` with the returned job ID or token every 30
   seconds or so until it is done, telling the user it is running.
6. Call `list_setup_pins` and show the new pins grouped by page, with each pin's
   link. Explain the next step: approve the pins you want fixed in the app (or
   ask here), then use the `implement` skill.

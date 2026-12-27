# Pincushion (hosted connector bundle)

Teammates and clients pin feedback on your live app in
[Pincushion](https://www.pincushion.io). Each pin is a work packet: page URL,
CSS selector, screenshot, DOM snippet, viewport and thread. This bundle connects
your agent to the hosted Pincushion MCP server at
`https://www.pincushion.io/api/mcp` and adds skills to start a first crit, read the
pins, implement the approved ones in your repository and record the commit on
each pin. The skills only use tools the hosted server offers.

This is the same URL as the Pincushion connector, so installing both gives one
set of tools. The bundle contains only Markdown and JSON files: no local server,
no package installs and no scripts.

## Sign in

Your client opens a browser sign-in (OAuth) the first time a Pincushion tool is
used. The bundle never reads or stores a credential on your machine.

## Skills

| Skill | What it does |
| --- | --- |
| `setup` | First run: checks the connected project, offers a first crit when there is no feedback yet, and shows the pins |
| `pins` | Lists the open pins, grouped by page; with none, offers to start a crit |
| `feedback-summary` | Counts by status, page and component, with a suggested order |
| `implement` | Implements approved pins one page at a time and records each commit |
| `record-fix` | Records the fix (or a note) on one pin; you resolve it in the Pincushion app |

## What the tools can do

The hosted server has 28 tools. They only act on the Pincushion projects you
chose when you signed in. 15 of them change something:

| Tool | What it changes |
| --- | --- |
| `add_agent_reply` | **Sends** a reply on a pin thread that teammates can see. On a public pin the reply can appear in public reports and widgets and may be emailed to subscribers. |
| `create_annotation` | **Creates** a new pin. A pin marked public can appear in public reports. |
| `approve_pin` | **Approves** a pin: changes its status to Ready, overwriting its status and approval fields. |
| `claim_pin` | **Changes** a pin's status to in progress. |
| `record_implementation` | **Records** a fix on a pin and changes its status to implemented, with the fix note, commit, branch and PR link. On a public pin these can appear publicly and the note may be emailed to subscribers. |
| `submit_verification_report` | **Records** an agent-reported verification verdict on a pin. A new verdict uses one AI action from your plan's monthly quota. |
| `configure_project`, `confirm_project_setup` | **Overwrite** a project's name and registered URLs (the new list replaces the old one, so URLs left out are removed). `confirm_project_setup` can also change which project is active on your plan, which can make another project read-only. |
| `start_first_crit`, `request_critique` | **Queue** a crit. Pincushion's crit worker visits a public page registered on the project and adds AI feedback pins and a report. |
| `upload_page_snapshot` | **Uploads** a page screenshot. With public visibility it **publishes** a public image URL and replaces the page's current public screenshot. Older screenshots of that page beyond the newest 20 are **deleted**. |
| `generate_critique_report` | **Creates** a report. With public access it **publishes** a link anyone can open (guests can add pins and replies by default) and may **notify** the project's owners, editors and connected Slack, Teams or Discord channels. |
| `get_critique_status`, `get_first_crit_status` | **Read** a crit job's status, and first **change** your own timed-out crit jobs in the project to failed (queued for over an hour, or stuck processing past the worker timeout). |
| `invite_teammate` | **Changes access**: creates a commenter invite link. Anyone with the link can join the project as a commenter until it expires (30 days by default). Nothing is emailed. |

The other 13 tools only read: `remote_status`, `get_setup_instructions`,
`sign_in`, `propose_project_setup`, `get_project_context`, `get_annotations`,
`search_annotations`, `get_feedback_summary`, `get_actionable_pins`,
`list_setup_pins`, `get_implementation_packets`, `get_pin_verification` and
`get_review_workspace`. `sign_in` only reports that the hosted OAuth connection
is already signed in; it does not sign in or return a key.

There is no tool that takes payments or changes billing, plans or
subscriptions. No tool deletes pins, replies, projects or members, and no tool
gives anyone more than commenter access.

## Data handling

The skills read your repository and git history locally, through your agent.
Pin data is sent to Pincushion only after you sign in. Retention follows
https://www.pincushion.io/privacy.

## Support

josh@pincushion.io. The local-server plugin for Claude Code, Codex and Cursor
lives at `plugins/pincushion` in the same repository.

## Icon

`assets/icon.png` is the standard Pincushion icon (the same 128×128 file the
local plugin ships). The plugin manifest has no icon field; the directory
submission takes the icon as an upload, so this file is the one to attach.

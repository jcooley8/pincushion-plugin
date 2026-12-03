# Pincushion (hosted connector bundle)

Teammates and clients pin feedback on your live app in
[Pincushion](https://www.pincushion.io). Each pin is a work packet: page URL,
CSS selector, screenshot, DOM snippet, viewport and thread. This bundle connects
your agent to the hosted Pincushion MCP server at
`https://www.pincushion.io/api/mcp` and adds skills to read the pins, implement
the approved ones in your repository and record the commit on each pin.

This is the same URL as the Pincushion connector, so installing both gives one
set of tools. The bundle contains only Markdown and JSON files: no local server,
no package installs and no scripts.

## Sign in

Your client opens a browser sign-in (OAuth) the first time a Pincushion tool is
used. The bundle never reads or stores a credential on your machine.

## Skills

| Skill | What it does |
| --- | --- |
| `pins` | Lists the open pins, grouped by page |
| `feedback-summary` | Counts by status, page and component, with a suggested order |
| `implement` | Implements approved pins one page at a time and records each commit |
| `resolve` | Closes a pin once its feedback is addressed |

## Data handling

The skills read your repository and git history locally, through your agent.
Pin data is sent to Pincushion only after you sign in. Retention follows
https://www.pincushion.io/privacy.

## Support

josh@pincushion.io. The local-server plugin for Claude Code, Codex and Cursor
lives at `plugins/pincushion` in the same repository.

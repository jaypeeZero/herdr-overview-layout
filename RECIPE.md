# Overview layout

A Herdr desktop layout for working story by story: each space is one story with its Claude Code and Devin agents, their helpers, the repos they touch, and a running log of what they did. An Overview of every space, sorted into lanes by status, is the only way between spaces. Everything you read sits near the middle of a wide screen: panels open at the sides.

![Overview layout](preview.png)

## Install

Needs the Herdr app (0.1.16 or later; started once, so its home exists), `git`, `jq`, `curl`, `tar`, `rsync`, and `herdr-app` on `PATH`. ⌘G also needs `lazygit`; pull request tracking needs `gh`, logged in.

```sh
git clone <this repo> ~/code/herdr-overview-layout
~/code/herdr-overview-layout/install.sh
herdr-app do layout.switch --name overview-layout
```

`install.sh` fetches the upstream mods at the commits and release `upstream.lock.json` pins, applies `patches/`, checks every mod with `herdr-app check` before it changes anything, then installs. Run it again to update; it changes nothing when nothing changed. `./install.sh --help` lists its options. It never edits Claude Code's or Devin's settings: it prints what they lack, and `hooks/claude-settings.hooks.json` holds the entries to merge.

## What you see

Left to right:

- **Sidebar** (268 px, a 76 px rail when collapsed): the shown space's name; **Agents** (each lead agent's program, status, what it is doing, folder and branch, its helpers nested under it); **Repos** (every repo or worktree the space's agents work in: branch, ahead/behind, changed and staged counts; the one edited last marked with a dot); **Progress** (the space's log, newest first, with a box to add a line).
- **Left panel** (hidden until asked, 640 px): Files, Wingman, and Progress when Settings puts it there.
- **Terminals**: the selected tab's panes. With no spaces at all, the Overview fills this area instead.
- **Right panel** (hidden until asked, 560 px): Markdown, the space's Markdown files.
- **Tab bar** across the top: a sidebar button (only while the sidebar is hidden), Overview, the space's tabs, `+`, then Files, Wingman, (Progress), Git, Walkthrough, Markdown, Postgres, and a gear.

The **Overview** (⌘⇧O) is a dialog of cards, one per space, in five lanes: Needs you, Working, Waiting on others, Done, Idle. A card shows its letter key, color, name, how long it has been working, its pull request (what it waits on, else its latest review), its newest Progress line, and its agents. A pen renames the space in place, a bin closes it after a confirm on the card, and **New space** (bottom right) names and starts one.

## How it behaves

- Agent status: working shows a spinner and how long; blocked ("needs you") outlines the agent's row and puts the space in the Needs you lane; done and idle are dots.
- Overview: click a card or press its letter to go to that space; click an agent row to go to that agent; arrows move along and across lanes; Enter opens; Esc closes. Lanes are columns or rows (Settings).
- Sidebar: click a lead agent to go to it; click a helper to peek at it, which is where a helper waiting on you is answered. Click a repo to open the Git popup on it.
- Progress: agents write lines with `space-log "<line>"`; a session-start hook tells Claude Code and Devin that the command exists and when to use it. Your own lines are typed into the box; × removes a line. The newest line shows on the Overview card.
- Wingman: every file an agent edits, one at a time, with its diff, from Claude Code and Devin. It records in the background while its panel is closed. A rejection's note reaches the agent on its next prompt.
- Git popup (⌘⇧G, Git, or a repo click): gitview's file list and diff in a 0.9 × 0.9 dialog, on the repo the space's agents edited last (an agent started in a parent folder that works in a worktree gets the worktree). S stages or unstages the hunk under the cursor. Esc closes it.
- ⌘G: lazygit beside the focused pane, in that same repo.
- Pull requests: every 90 s, `gh pr view <branch>` on each space's current repo. A space that is done or idle while its PR waits on a requested review or on running checks moves to Waiting on others. When a review lands or checks finish: a toast (click: go to that space), a Progress line from "GitHub", and, if Settings turns it on, a message to the space's lead agent once it is idle (`hc send --if idle`). A review that landed while Herdr was closed is announced once on the next start. Clicking the card's PR line opens the PR.
- Markdown (⌘⇧M): the right panel; its list follows the shown space.
- Settings (the gear): lanes as columns or rows; hide empty lanes; the progress line on cards; Progress in the sidebar or behind a panel button; telling the agent when a review lands (off by default); the Repos section; Wingman recording in the background; the tour. Settings live in shared state, not the layout file, so an update can't reset them.
- Tour: opens once on the first start (until `data/overview-layout/toured` exists), and again from Settings. It dims everything but one area per step and opens the panels it talks about.

## Built from

Layout tree (`layouts/overview-layout.json`):

```
root (row)
├─ sidebar (column, 268 px)        brand: workspace-chrome · space-agents: overview {role: agents}
│                                  space-repos: space-repos · space-progress: space-log {role: sidebar}
│                                  sidebar-footer: workspace-chrome {footer}
└─ work (column)
   ├─ tabs: my-tabs (42 px)
   ├─ work-body (row, padding 8, gap 8)
   │  ├─ panel (640 px, hidden) → panel-body stack: files (better-files), wingman, progress (space-log)
   │  ├─ views (stack): main (the active tab's panes), home (overview {role: home})
   │  └─ panel-right (560 px, hidden) → markdown (markdown-panel {panel: panel-right})
   ├─ status: workspace-status (28 px)
   └─ 0 px background blocks: overview {role: background}, space-repos {role: background},
      space-log {role: background}, dock-badge, wingman {background: true}
```

Mods in this repo: `overview` (cards, lanes, the home view, the agents section, the background that shows `home` while there are no spaces, applies the settings to the layout, and opens the tour), `overview-settings`, `overview-tour` (its own small layout solver, `geometry.js`, since Herdr gives mods no node geometry), `overview-git` and `overview-lazygit` (2×2 frameless launchers), `space-log` (with `bin/space-log`), `space-repos`, `my-tabs` (Herdr's `tabs` mod, changed), and `dock-badge` (blocked-agent count on the Dock icon).

Upstream mods (`upstream.lock.json`): `wingman` (jbped/herdr-mods), gitview's `gitview`, `gitview-diff`, `gitview-ask`, `gitview-agents`, `gitview-keys` (ChmaraX/herdr-gitview v0.6.0 release, with its prebuilt `herdr-gitview` binary), `markdown-panel` (jlopezlira/herdr-kanso), `better-files` (munza/herdr-mods), `walkthrough` (dmazlum/herdr-walkthrough), `pg` (iankressin/herdr-postgres-notebook). Herdr's own `workspace-chrome`, `pane`, and `workspace-status` come with the app.

Shared state keys: `overview-layout.settings`, `space-repos.byspace`, `space-repos.prs`, `space-log.latest`, `gitview.popup`. Files: `data/space-log/`, `data/wingman/recent.json`, `data/overview-layout/toured`.

## The patches

Each patch is small and does one job. If a pinned upstream moves and a patch no longer applies, redo the change by hand from this list against the new version, then write the patch again with `tools/make-patch.sh`.

**`patches/wingman.patch`** (wingman: review agents' edits)
- Devin CLI support. Devin reads hooks from `~/.claude/settings.json` but names its tools in lower case (`edit`, `write`, `notebook_edit`) and sends no `originalFile`. The hook (`hooks/wingman-hook.sh`) accepts the lower-case names and gains a `pre` mode, run from a PreToolUse hook, that copies the file before the edit under `data/wingman/originals/<terminal>/`; the journal (`journal.js`) takes that copy as the baseline. `credit.js` credits an edit to the one working Claude Code or Devin agent when the hook could not say who made it.
- A background copy. A Wingman block with `props.background: true` records edits and drafts the review without drawing anything, so the review is ready while the Wingman panel is closed (`main.js`, `background.js`).
- The repo each space edited last. The journal writes `data/wingman/recent.json`, `{space id: repo root}`, as edits land. `space-repos` reads it to pick the repo the Git popup and lazygit open.
- An edit to a file git ignores (an agent's notes, a cache) is still reviewed, but doesn't add its repo to the space's repos (`spaces.json`) or make it the space's last-edited repo: every space's agents write such files into the same repos, which would otherwise show in every space.
- README bullets for the above. Tests: `credit.test.js`, `background.test.js`, `hooks/wingman-hook.test.sh`.

**`patches/gitview.patch`** (gitview's file list)
- `placement.js`: the list placement for a dialog (`props.popup`) knows its dialog (`overlay`).
- `modes.js`: in that dialog, Esc in the file list closes it. Herdr sends a layout dialog's Esc to its blocks instead of closing it.

**`patches/gitview-diff.patch`** (gitview's diff)
- Hunk staging: `hunks.js` parses a diff into hunks and builds a one-hunk patch, applied with `git apply --cached` (or `--reverse` to unstage); `main.js` binds S to stage or unstage the hunk under the cursor; `diffview.js` draws a "stage hunk" / "unstage hunk" button on each hunk's first changed line. Test: `hunks.test.js`.
- The popup: `placement.js` places a diff that is a dialog block, not a pane of the tab; Esc with nothing selected closes the dialog.

**`patches/markdown-panel.patch`** (Markdown)
- `main.js`: as a layout panel (`props.panel`, the node's id) instead of an overlay, closing hides that panel, and the file list follows the shown space.

## Watch out

- Write a new mod's `mod.json` before its `main.js`: Herdr docks a mod it first sees without one into the shown layout.
- A mod can't import from another mod's folder, so shared logic is a role of one mod (`overview`'s agents section) or shared state (`space-repos.byspace`).
- Herdr keeps clicks (sizes, hidden, the active stack child) in `layouts/.state/`, and they beat the layout file. A setting that must survive an update lives in shared state.
- ⌘B hides the whole sidebar, its toggle included; the tab bar's sidebar button brings it back.
- gitview's own installer deletes a mod named `gitview-popup` (older gitview shipped one), hence `overview-git`. Don't run gitview's installer over this layout: it also rewires the layout's Changes slot and keys.
- `herdr-app check` loads a mod under a time budget; wingman's `prism.js` can run out of it on a busy machine and pass the next time, so `install.sh` tries three times.
- Herdr gives mods no node geometry; the tour reproduces the layout's px and weight arithmetic, and its tab-bar highlights are estimates from `my-tabs`' button sizes.

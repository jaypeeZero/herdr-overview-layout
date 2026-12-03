# Overview layout

A Herdr desktop layout for working story by story: each space is one story with its Claude Code and Devin agents, their helpers, the repos they touch, and a running log of what they did. An Overview of every space, sorted into lanes by status, is the only way between spaces. Everything you read sits near the middle of a wide screen: panels open at the sides.

## Install

Needs the Herdr app (0.1.16 or later; started once, so its home exists), `git`, `jq`, `curl`, `tar`, `rsync`, and `herdr-app` on `PATH`. ⌘G also needs `lazygit`; pull request tracking needs `gh`, logged in.

Before anything runs, tell the person:

- **What reaches the network:** the install fetches the pinned upstreams and gitview's v0.6.0 release (cached in `.cache/`); once installed, the layout runs `gh pr view` every 90 s on each space's current repo.
- **What programs run:** `git`, `gh`, `stat`, `hc send` (only when the review-lands setting is on), `lazygit`, gitview's `herdr-gitview` binary, and your shell (a click on a repo).
- **What is read or written outside the mods' folders:** the repos the space's agents work in, `data/` in the Herdr home (the progress log, the wingman journal, the toured flag, this layout's manifest), `keys.json`, the layout file, and the `space-log` link in the bin dir.
- **Hooks run on every Claude Code and Devin edit, prompt, and session start inside Herdr** once they are merged (step 2 below).
- **Writing `keys.json` stops Herdr adding new default shortcuts** to an edited keys file; the install prints a note when it first writes to one that existed.

Then:

1. `git clone https://github.com/jaypeeZero/herdr-overview-layout ~/code/herdr-overview-layout` and run `~/code/herdr-overview-layout/install.sh`. It records what it places in `data/overview-layout/manifest.json`, with a fingerprint of each mod's files. A rerun updates every mod that holds a version this layout shipped (the one it recorded, or, with this repo's git history, any earlier commit's own mod or upstream mod as that commit's `upstream.lock.json` and patch staged it), with no backup. A taken name stops it before it checks or changes anything: a mod with edits made after this layout placed it, or one this layout never shipped. On that stop, tell the person which mod; pass `--replace <name>` only when they agree to have theirs moved into the backup folder. With no `keys.json` in the home, the keys are not bound until Herdr has started once and the install is rerun. A `keys.json` that is not a JSON object is left as it is, with a note. A `layout:overview-layout` keys section the person already has is kept, like a layout file of that name. `./install.sh --help` lists the options.
2. Merge the hooks from `hooks/claude-settings.hooks.json`, asking first: into `~/.claude/settings.json`, or into the `hooks` key of `~/.config/devin/config.json` for a person who uses only Devin. The install's output names each entry still missing.
3. Add the allow rules the output names (`Bash(space-log *)` for Claude Code, `Exec(space-log)` for Devin), asking first.
   Optional: ask whether the person wants their agents' custom helpers started as `hc run` terminals, so they show under the agent. If yes, merge `hooks/agent-dispatch.hooks.json` the same way. The install never asks for it.
4. Act on the notes: the bin dir on `PATH`, `lazygit`, `gh` logged in.
5. `herdr-app do layout.switch --name overview-layout`.

## Remove

`./install.sh --uninstall` lists what it will remove and asks before it removes anything; tell the person that list, and that an edit they made to one of this layout's mods is lost, then run it with `--yes` once they agree. It removes the placed mods, the layout, the `layout:overview-layout` keys section, the `space-log` link and `data/overview-layout/`. It restores what `--replace` or `--update-layout` moved aside, except edits to mods this layout placed and backups holding a version of its own mods, which stay in the backup folder, and prints the backup folder's path (the other `data/` folders stay). It removes `data/` too when the install created that folder and it is empty. `keys.json` keeps the rest of its content, in `jq`'s formatting; uninstall never deletes it. Then remove the hook entries and allow rules it lists from the agents' settings, asking first.

## What you see

Left to right:

- **Sidebar** (268 px, a 76 px rail when collapsed): **Board** (cards the space's lead agents keep current: a plan with each step's status, questions waiting on you, values you will need later; each card in the terminal's font, with who wrote it last and when); **Repos** (every repo or worktree the space's agents and helpers edited, or the ones they worked in until they edit one: branch, ahead/behind, changed and staged counts; the PR on its branch with one status word (Merged, Closed, Changes requested, Approved, Has comments, Waiting review, Open; a draft reads Draft, or Draft · Changes requested / Draft · Has comments), a click opening it; the one edited last marked with a dot); **Progress** (the space's log, newest first, with a box to add a line).
- **Left panel** (hidden until asked, 640 px): Files, Wingman, Agents (the shown space's name; each lead agent's program, status, what it is doing, folder and branch, its helpers nested under it), and Progress when Settings puts it there.
- **Terminals**: the selected tab's panes. With no spaces at all, the Overview fills this area instead.
- **Right panel** (hidden until asked, 560 px): Markdown, the space's Markdown files.
- Both side panels are remembered per space: switching spaces shows that space's left panel tool, and its Markdown panel open or closed, at its width, with the file it had open (closed in a space that never opened them).
- **Tab bar** across the top: a sidebar button (only while the sidebar is hidden), Overview, the space's tabs, `+`, then Files, Wingman, Agents, (Progress), Git, Walkthrough, Markdown, Postgres, and a gear.

The **Overview** (⌘⇧O) is a dialog of cards, one per space, in five lanes: Needs you, Working, Waiting on others, Done, Idle. A card shows its letter key, color, name, how long it has been working, its pull request (what it waits on, else its latest review), its newest Progress line, and its agents. A lane's cards (rows), or the lanes themselves (columns), wrap onto a new line when they are wider than the dialog, and the lanes area scrolls up and down. A pen renames the space in place, a bin closes it after a confirm on the card, and **New space** (bottom right) names and starts one. With SSH machines added (`hc machine ls`), chips beside the name box pick the machine the space starts on: the shown space's machine at first, this computer when that one can't be reached.

## How it behaves

- Agent status: working shows a spinner and how long; blocked ("needs you") outlines the agent's row and puts the space in the Needs you lane; done and idle are dots.
- Overview: click a card or press its letter to go to that space; click an agent row to go to that agent; arrows move along and across lanes; Enter opens; Esc closes. Lanes are columns or rows (Settings).
- Agents panel: click a lead agent to go to it; click a helper to peek at it, which is where a helper waiting on you is answered. Sidebar: click a repo to open a shell on the right in that repo.
- Progress: agents write lines with `space-log "<line>"`; a session-start hook tells Claude Code and Devin that the command exists and when to use it. Your own lines are typed into the box; × removes a line. The newest line shows on the Overview card.
- Board: a lead agent rewrites a card whole with `space-log board set <key>` (the text on stdin, at most 25 lines), removes one with `space-log board clear <key>`, and reads them with `space-log board show`. The command waits up to 5 s for the background's answer and exits 1 with the reason on a refusal: a helper (an agent another agent of the space started), a card that changed or was cleared since this agent last read or wrote it, a card over 25 lines, or an empty one. The session-start hook tells agents about the Board; a prompt hook reminds each lead agent of its space's cards, with their ages, while there are any. × clears a card.
- Wingman: every file an agent edits, one at a time, with its diff, from Claude Code and Devin. It records in the background while its panel is closed. A rejection's note reaches the agent on its next prompt.
- Git popup (⌘⇧G or Git): gitview's file list and diff in a 0.9 × 0.9 dialog, on the repo the space's agents edited last (an agent started in a parent folder that works in a worktree gets the worktree). S stages or unstages the hunk under the cursor. Esc closes it.
- ⌘G: lazygit beside the focused pane, in that same repo.
- Pull requests: every 90 s, `gh pr view <branch>` on each space's current repo. A space that is done or idle while its PR waits on a requested review or on running checks moves to Waiting on others. When a review lands or checks finish: a toast (click: go to that space), a Progress line from "GitHub", and, if Settings turns it on, a message to the space's lead agent once it is idle (`hc send --if idle`). A review that landed while Herdr was closed is announced once on the next start. Clicking the card's PR line opens the PR.
- Markdown (⌘⇧M): the right panel; its list and its open file follow the shown space.
- Settings (the gear): lanes as columns or rows; hide empty lanes; the progress line on cards; Progress in the sidebar or behind a panel button; telling the agent when a review lands (off by default); the Repos section; Wingman recording in the background; the tour. Settings live in shared state, not the layout file, so an update can't reset them.
- Tour: opens once on the first start (until `data/overview-layout/toured` exists), and again from Settings. It dims everything but one area per step and opens the panels it talks about.

## Built from

Layout tree (`layouts/overview-layout.json`):

```
root (row)
├─ sidebar (column, 268 px)        brand: workspace-chrome · space-board: space-log {role: board}
│                                  space-repos: space-repos · space-progress: space-log {role: sidebar}
│                                  sidebar-footer: workspace-chrome {footer}
└─ work (column)
   ├─ tabs: overview-tabs (42 px)
   ├─ work-body (row, padding 8, gap 8)
   │  ├─ panel (640 px, hidden) → panel-body stack: files (better-files), wingman, agents (overview {role: agents}), progress (space-log)
   │  ├─ views (stack): main (the active tab's panes), home (overview {role: home})
   │  └─ panel-right (560 px, hidden) → markdown (markdown-panel {panel: panel-right})
   ├─ status: workspace-status (28 px)
   └─ 0 px background blocks: overview {role: background}, space-repos {role: background},
      space-log {role: background}, dock-badge, wingman {background: true}
```

Mods in this repo: `overview` (with `bin/agent-dispatch` and `agent-dispatch.md`, the optional hooks that start agents' custom helpers with `hc run`; cards, lanes, the home view, the agents panel, the background that shows `home` while there are no spaces, applies the settings to the layout, and opens the tour), `overview-settings`, `overview-tour` (its own small layout solver, `geometry.js`, since Herdr gives mods no node geometry), `overview-git` and `overview-lazygit` (2×2 frameless launchers), `space-log` (the Progress log and the Board, with `bin/space-log`), `space-repos`, `overview-tabs` (Herdr's `tabs` mod, changed; `panel-memory.js` remembers both side panels per space), and `dock-badge` (blocked-agent count on the Dock icon).

Upstream mods (`upstream.lock.json`): `wingman` (jbped/herdr-mods), gitview's `gitview`, `gitview-diff`, `gitview-ask`, `gitview-agents`, `gitview-keys` (ChmaraX/herdr-gitview v0.6.0 release, with its prebuilt `herdr-gitview` binary), `markdown-panel` (jlopezlira/herdr-kanso), `better-files` (munza/herdr-mods), `walkthrough` (dmazlum/herdr-walkthrough), `pg` (iankressin/herdr-postgres-notebook). Herdr's own `workspace-chrome`, `pane`, and `workspace-status` come with the app.

Shared state keys: `overview-layout.settings`, `space-repos.byspace`, `space-repos.prs`, `space-repos.prsByRepo`, `space-log.latest`, `gitview.popup`. Files: `data/space-log/`, `data/wingman/recent.json`, `data/wingman/edited.json`, `data/overview-layout/toured`. Keys: the five bindings sit in the `layout:overview-layout` section of `keys.json`, so they act only while this layout shows.

## The patches

Each patch is small and does one job. If a pinned upstream moves and a patch no longer applies, redo the change by hand from this list against the new version, then write the patch again with `tools/make-patch.sh`.

**`patches/wingman.patch`** (wingman: review agents' edits)
- Devin CLI support. Devin reads hooks from `~/.claude/settings.json` but names its tools in lower case (`edit`, `write`, `notebook_edit`) and sends no `originalFile`. The hook (`hooks/wingman-hook.sh`) accepts the lower-case names and gains a `pre` mode, run from a PreToolUse hook, that copies the file before the edit under `data/wingman/originals/<terminal>/`; the journal (`journal.js`) takes that copy as the baseline. `credit.js` credits an edit to the one working Claude Code or Devin agent when the hook could not say who made it.
- A background copy. A Wingman block with `props.background: true` records edits and drafts the review without drawing anything, so the review is ready while the Wingman panel is closed (`main.js`, `background.js`).
- The repo each space edited last. The journal writes `data/wingman/recent.json`, `{space id: repo root}`, as edits land. `space-repos` reads it to pick the repo the Git popup and lazygit open.
- The space each edit belongs to. `credit.js`' `spaceOf` returns the `herdr.space` label of the terminal that edited, else of its nearest ancestor terminal that has one, so a helper's edit counts for the chat that started it. The journal also writes `data/wingman/edited.json`, `{space id: [repo roots]}`, the repos in which each space's agents and helpers edited a file git does not ignore; `space-repos` lists exactly those; while a space has no edited list, its last-edited repo (`recent.json`) stands in, then the repos the space's agents worked in (`spaces.json`, from each hook event's folder). The folder a terminal opened in counts for nothing.
- An edit to a file git ignores (an agent's notes, a cache) is still reviewed, but doesn't add its repo to the space's repos (`spaces.json`) or make it the space's last-edited repo: every space's agents write such files into the same repos, which would otherwise show in every space.
- README bullets for the above. Tests: `credit.test.js`, `background.test.js`, `hooks/wingman-hook.test.sh`.

**`patches/gitview.patch`** (gitview's file list)
- `placement.js`: the list placement for a dialog (`props.popup`) knows its dialog (`overlay`).
- `modes.js`: in that dialog, Esc in the file list closes it. Herdr sends a layout dialog's Esc to its blocks instead of closing it.

**`patches/gitview-diff.patch`** (gitview's diff)
- Hunk staging: `hunks.js` parses a diff into hunks and builds a one-hunk patch, applied with `git apply --cached` (or `--reverse` to unstage); `main.js` binds S to stage or unstage the hunk under the cursor; `diffview.js` draws a "stage hunk" / "unstage hunk" button on each hunk's first changed line. Test: `hunks.test.js`.
- The popup: `placement.js` places a diff that is a dialog block, not a pane of the tab; Esc with nothing selected closes the dialog.

**`patches/markdown-panel.patch`** (Markdown)
- `main.js`: as a layout panel (`props.panel`, the node's id) instead of an overlay, closing hides that panel, and the file list follows the shown space. Each space keeps its own open file (`space-docs.js`, saved in localStorage): switching spaces saves what you typed, puts the file away, and opens the one the new space had. Test: `space-docs.test.js`.

## Watch out

- Write a new mod's `mod.json` before its `main.js`: Herdr docks a mod it first sees without one into the shown layout.
- A mod can't import from another mod's folder, so shared logic is a role of one mod (`overview`'s agents panel) or shared state (`space-repos.byspace`).
- Herdr keeps clicks (sizes, hidden, the active stack child) in `layouts/.state/`, and they beat the layout file. A setting that must survive an update lives in shared state.
- ⌘B hides the whole sidebar, its toggle included; the tab bar's sidebar button brings it back.
- gitview's own installer deletes a mod named `gitview-popup` (older gitview shipped one), hence `overview-git`. Don't run gitview's installer over this layout: it also rewires the layout's Changes slot and keys.
- `herdr-app check` loads a mod under a time budget; wingman's `prism.js` can run out of it on a busy machine and pass the next time, so `install.sh` tries each check up to five times.
- The hook report matches the three wingman hooks by `# herdr-wingman-hook` and the two space-log hooks by their mode (`sh "$f" hook`, `sh "$f" remind`), since they share a path. The install never reports the optional agent-dispatch hooks as missing. Uninstall lists them as one entry, matched by their command's path (`overview/bin/agent-dispatch`). A person's own wingman install carries the same marker, so after `--replace wingman` the report can read their PostToolUse entry as present although its matcher lacks Devin's tool names (`edit`, `write`, `notebook_edit`).
- Herdr gives mods no node geometry; the tour reproduces the layout's px and weight arithmetic, and its tab-bar highlights are estimates from `overview-tabs`' button sizes.

## Done when

- `sh install.test.sh` prints `all passed`, and so do `sh mods/space-log/bin/space-log.test.sh` and `sh mods/overview/bin/agent-dispatch.test.sh`.
- `./install.sh` prints a `checking <mod> (n of total)` line per mod, then `done`, and `find ~/.config/herdr-app/mods -type l` prints nothing.
- A second `./install.sh` prints no `backed up`, `linked`, `replaced`, or `keys: bound` line and changes no file in the home.
- `herdr-app do layout.switch --name overview-layout` draws the tab bar with its Overview button; ⌘⇧O opens the Overview and a card shows for the space; `space-log "hello"` adds a Progress line and the card shows it; from a lead agent's terminal, `printf 'hello\n' | space-log board set hello` prints `Saved card hello` and the card shows at the top of the sidebar.
- `./install.sh --uninstall --yes` returns the home to what it held before: the person's mods, keys and layouts back, their `data/` folders kept, the backup folder's path printed, and the app shows `main` again.

# herdr-overview-layout

A Herdr desktop layout for working one story per space, with Claude Code and Devin agents: an Overview of every space in lanes by status, each space's Board (cards its lead agents keep current: the plan, questions waiting on you), repos, and progress log in the sidebar, its agents one button away, Wingman review of agents' edits, a Git popup with hunk staging, and Markdown at the side.

Tested on macOS only.

## Install

Give your coding agent this request:

```text
Add the Herdr layout from https://github.com/jaypeeZero/herdr-overview-layout: clone it, read its RECIPE.md, and follow Install.
```

Or by hand:

```sh
git clone https://github.com/jaypeeZero/herdr-overview-layout ~/code/herdr-overview-layout
~/code/herdr-overview-layout/install.sh
herdr-app do layout.switch --name overview-layout
```

`./install.sh --uninstall` removes it. It lists what it will remove and asks first.

> [!WARNING]
> **Known issue: the Wingman check sometimes fails, and the reason is not known.**
> Before it changes anything, `./install.sh` checks every mod with `herdr-app check`. The check of `wingman` fails on some tries and passes on others, on the same machine with the same files. The installer tries 5 times and prints `wingman: check try N of 5 failed` for each miss. If all 5 fail, it stops with `wingman fails herdr-app check; nothing installed` and has changed nothing: run `./install.sh` again.

## What you need

To install:

| Program | Why |
|---|---|
| Herdr app, 0.1.16 or later, started once | the layout installs into its home, `~/.config/herdr-app` (or `$HERDR_APP_HOME`) |
| `herdr-app` on `PATH` | checks every mod before anything is installed |
| `git`, `curl`, `tar` | fetch the pinned upstream mods from GitHub |
| `jq`, `rsync` | read and write the JSON files, copy the mods |
| network access to github.com | the first install downloads the upstream mods |

To use it, by feature. The layout works without any one of these; that feature does not.

| Program | Feature |
|---|---|
| Claude Code (`claude`) or Devin CLI (`devin`) | the agents the layout is built around |
| `hc` | comes with Herdr; the layout uses it to message agents |
| `git` | Repos, Wingman, the Git popup, Files, Markdown |
| `gh`, logged in (`gh auth login`) | pull request tracking: the Waiting on others lane, review alerts, each Repos row's PR status; Walkthrough's pull request view |
| `lazygit` | ⌘G |
| `claude` | Walkthrough writes its walkthroughs with `claude -p` |
| `psql` | the Postgres notebook |
| `python3` | Markdown's "From this terminal" list |

## What it touches outside the Herdr home

Everything else the layout places is inside `~/.config/herdr-app`: its mods, one layout file, one section of `keys.json`, and folders under `data/`.

The install writes:

| Where | What |
|---|---|
| `~/.local/bin/space-log` (or `--bin-dir`) | a link to the `space-log` command, which agents run to add a line to a space's Progress log and to keep its Board's cards |
| `.cache/` inside the clone | the downloaded upstream mods |

The install never edits your agents' settings. It prints what is missing, and you or your agent add it:

| Where | What |
|---|---|
| `~/.claude/settings.json`, or `~/.config/devin/config.json` if you use only Devin | 3 Wingman hooks (before an edit, after an edit, on each prompt) and 2 `space-log` hooks (on session start, and on each prompt to remind a lead agent of its space's Board), from `hooks/claude-settings.hooks.json` |
| the same files | an allow rule so agents can run `space-log` without asking: `Bash(space-log *)` for Claude Code, `Exec(space-log)` for Devin |

Once merged, the hooks run on every Claude Code and Devin edit, prompt, and session start. Outside a Herdr terminal they do nothing.

Optional: to see each agent's helpers under it in the Agents panel and on its Overview card, merge `hooks/agent-dispatch.hooks.json` too. Inside Herdr, its session-start hook tells the agent to start custom agents (the ones in `~/.claude/agents/` or `~/.config/devin/agents/`) with `hc run`, as `mods/overview/agent-dispatch.md` says. Its other hook refuses to start them in-session. Built-in agents such as `Explore` still run in-session. A skill that expects a custom agent's result back in-session gets it through `hc wait` instead. Leave this hook file out, and agents start their helpers as they normally do.

While the layout runs, its mods:

| Mod | Reads or writes outside the Herdr home |
|---|---|
| `space-repos` | reads the repos your agents work in (`git status`, `git log`); runs `gh pr view` every 90 s for each space, and `gh pr view` plus `gh api` (the PR's comments) for each of the shown space's repos; a click opens a shell in the repo; with the setting on, types a message into an agent's terminal when a review lands |
| `wingman` | reads the files agents edit; Reject writes the original lines back into the file and sends that agent a note about it |
| `gitview` (Git popup) | stages, unstages, commits, and discards changes in the repo when you ask; runs its `herdr-gitview` binary |
| `overview-lazygit` | opens `lazygit` in the repo |
| `markdown-panel` | opens and saves the Markdown files you edit in it; reads the clipboard and `~/.claude/sessions/` to list recent Markdown files |
| `better-files` | reads the repo's files; opens a file in its macOS app when you ask |
| `walkthrough` | keeps its cache in `~/.herdr/walkthrough/`; runs `claude -p` and `gh`; reads Claude Code transcripts in `~/.claude/projects/`; writes the clipboard |
| `pg` (Postgres notebook) | connects to the databases you give it with `psql`; saves a result you export to `~/Downloads/`; starts an agent terminal for its assistant |
| `dock-badge` | sets the number on Herdr's Dock icon |

[RECIPE.md](RECIPE.md) describes the layout, how it is built, what each patch to the upstream mods does, and how to remove it.

## License

Apache-2.0: see [LICENSE](LICENSE). [NOTICE](NOTICE) credits the mods this layout builds on; keep it with any copy you share. The mods `install.sh` fetches stay under their own licenses.

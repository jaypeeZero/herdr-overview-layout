# herdr-overview-layout

A Herdr desktop layout for working one story per space, with Claude Code and Devin agents: an Overview of every space in lanes by status, each space's agents, repos, and progress log in the sidebar, Wingman review of agents' edits, a Git popup with hunk staging, and Markdown at the side.

Tested on macOS only.

To install, give your coding agent this request:

```text
Add the Herdr layout from <this repo>: clone it, read its RECIPE.md, and follow Install.
```

Or by hand:

```sh
git clone <this repo> ~/code/herdr-overview-layout
~/code/herdr-overview-layout/install.sh
herdr-app do layout.switch --name overview-layout
```

[RECIPE.md](RECIPE.md) describes the layout, how it is built, what each patch to the upstream mods does, and how to remove it. [NOTICE](NOTICE) credits the mods it builds on.

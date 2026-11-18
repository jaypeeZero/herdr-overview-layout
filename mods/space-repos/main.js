// The space repos panel: every git repo or worktree the shown space's agents started in or have
// edited (git-ignored files don't count), with its branch and changed files, the one worked in most recently marked. Click one
// to open its changes in the Git popup.
//
// Roles (props.role):
//   "background" a 0 px block: reads git for the shown space (on switching to it, then every
//                8 s) and publishes shared "space-repos.byspace": {[space]: {repos, current}}.
//                `current` is the repo the space's agents edited last (Wingman's recent.json),
//                else the one with the newest tracked change (a changed file's time, else its
//                last commit's): the agent's worktree, not the folder its chat started in. The
//                Git popup and the lazygit key open that repo.
//   (none)       the sidebar panel, drawn from what the background copy published.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, agents, terminals, exec, theme, home, appHome, readTextFile, openOverlay, settings, props, shared, setShared, checking } from "herdr";
import { candidateFolders, parseStatus, repoName, changedPaths, newestTime, pickCurrent } from "./repos.js";

const REFRESH_MS = 8_000;
const NARROW_PX = 160; // the collapsed sidebar: changed counts only
const STAT_MAX = 40; // changed files whose times are read, per repo
const KEY = "space-repos.byspace";
// The Git popup, given a repo to show instead of the space's current one.
const openChanges = (root) => openOverlay({ mod: "overview-git", kind: "window", width: 2, height: 2, frame: "none", props: { root } });

async function run(cmd, args, cwd) {
  return exec(cmd, args, { cwd, timeout: 10_000 }).catch(() => null);
}

async function git(args, cwd) {
  const r = await run("git", args, cwd);
  return r?.code === 0 ? r.stdout : null;
}

/** The repo that holds `folder`: { root, gitDir }, or null outside git. */
async function repoOf(folder) {
  const out = await git(["rev-parse", "--show-toplevel", "--absolute-git-dir"], folder);
  if (!out) return null;
  const [root, gitDir] = out.trim().split("\n");
  return { root, gitDir };
}

// When the repo last changed (seconds): its newest changed file, else its last commit. A
// deleted file makes stat fail for that file only, so its output is read either way.
async function activeAt(root, status) {
  const files = changedPaths(status).slice(0, STAT_MAX);
  if (files.length) {
    const bsd = await run("stat", ["-f", "%m", "--", ...files], root);
    const out = bsd?.stdout ? bsd.stdout : (await run("stat", ["-c", "%Y", "--", ...files], root))?.stdout;
    const newest = newestTime(out);
    if (newest) return newest;
  }
  return newestTime(await git(["log", "-1", "--format=%ct"], root));
}

export default class SpaceRepos extends View {
  init(_props, cx) {
    this.background = props()?.role === "background";
    if (!this.background || checking()) return;
    this.space = null;
    this.at = 0;
    cx.timer.every(1000, (cx) => this.tick(cx));
    this.tick(cx);
  }

  async tick(cx) {
    const space = spaces().find((s) => s.active)?.id ?? null;
    if (!space || this.busy || (space === this.space && Date.now() - this.at < REFRESH_MS)) return;
    this.busy = true;
    try {
      const wm = await readTextFile(`${appHome()}/data/wingman/spaces.json`).catch(() => null);
      const recent = await readTextFile(`${appHome()}/data/wingman/recent.json`).catch(() => null);
      const folders = candidateFolders(space, agents(), terminals(), wm ? JSON.parse(wm) : {});
      const found = new Map();
      for (const f of folders) {
        const repo = await repoOf(f);
        if (repo && !found.has(repo.root)) found.set(repo.root, repo);
      }
      const repos = [];
      for (const repo of found.values()) {
        const status = await git(["status", "--porcelain=v1", "--branch"], repo.root);
        if (status === null) continue;
        repos.push({ ...repo, name: repoName(repo.root, repo.gitDir), ...parseStatus(status), activeAt: await activeAt(repo.root, status) });
      }
      const editedLast = recent ? JSON.parse(recent)[space] ?? null : null;
      setShared(KEY, { ...(shared(KEY) ?? {}), [space]: { repos, current: pickCurrent(repos, editedLast) } });
      this.space = space; this.at = Date.now();
    } finally {
      this.busy = false;
    }
  }

  render() {
    if (this.background) return div();
    const t = theme(), you = home();
    const space = spaces().find((s) => s.active)?.id ?? null;
    const { repos = [], current = null } = shared(KEY)?.[space] ?? {};
    const short = (p) => (p.startsWith(`${you}/`) ? `~${p.slice(you.length)}` : p);
    const row = (r) => v_flex().id(`sr-${r.root}`).px(10).py(6).gap(2).rounded(8).cursor_pointer()
      .when(r.root === current, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => openChanges(r.root))
      .child(h_flex().gap(6).items_center()
        .when(r.root === current, (el) => el.child(div().w(6).h(6).flex_none().rounded(3).bg(t.accent)))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(r.name))
        .child(div().flex_none().text_size(11).text_color(r.changed ? t.working : t.dim)
          .child(r.changed ? `${r.changed} changed` : "clean")))
      .child(h_flex().gap(8).text_size(11).text_color(t.muted)
        .child(div().min_w(0).truncate().child(`⎇ ${r.branch}`))
        .when(r.ahead > 0, (el) => el.child(div().flex_none().child(`↑${r.ahead}`)))
        .when(r.behind > 0, (el) => el.child(div().flex_none().child(`↓${r.behind}`)))
        .when(r.staged > 0, (el) => el.child(div().flex_none().text_color(t.done).child(`${r.staged} staged`))))
      .child(div().truncate().text_size(10.5).text_color(t.dim).child(short(r.root)));
    const root = v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .on_size_change((size, cx) => {
        const narrow = size.width / settings().zoom < NARROW_PX;
        if (narrow !== this.narrow) { this.narrow = narrow; cx.notify(); }
      });
    if (this.narrow) {
      return root.py(6).gap(4).items_center().children(repos.map((r) => div().id(`sr-${r.root}`).w(40).py(4)
        .rounded(6).flex().justify_center().cursor_pointer().hover((s) => s.bg(t.hover))
        .when(r.root === current, (el) => el.bg(t.raised))
        .tooltip(`${r.name} · ${r.branch} · ${r.changed ? `${r.changed} changed` : "clean"}`)
        .on_click(() => openChanges(r.root))
        .text_size(11).text_color(r.changed ? t.working : t.dim).child(r.changed ? String(r.changed) : "✓")));
    }
    return root
      .child(h_flex().flex_none().px(12).pt(8).pb(4).text_size(10.5).font_semibold().text_color(t.dim)
        .child(div().flex_1().child("REPOS"))
        .child(div().child(String(repos.length))))
      .child(repos.length
        ? v_flex().id("sr-list").flex_1().min_h(0).px(4).gap(2).overflow_y_scroll().children(repos.map(row))
        : div().px(12).text_size(12).text_color(t.dim).child("No repos yet: they appear once an agent works in or edits one."));
  }
}

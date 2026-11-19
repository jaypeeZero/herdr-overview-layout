// The space repos panel: every git repo or worktree the shown space's agents or helpers edited
// files in (git-ignored files don't count), else the repo it last edited in, else the ones its
// agents started in; with its branch
// and changed files, the one worked in most recently marked. Click one to open a shell on the
// right in that repo.
//
// Roles (props.role):
//   "background" a 0 px block: reads git for the shown space (on switching to it, then every
//                8 s) and publishes shared "space-repos.byspace": {[space]: {repos, current}}.
//                `current` is the repo the space's agents edited last (Wingman's recent.json),
//                else the one with the newest tracked change (a changed file's time, else its
//                last commit's): the agent's worktree, not the folder its chat started in. The
//                Git popup and the lazygit key open that repo. Every 90 s it also reads each
//                space's PR on that repo's branch (gh) into shared "space-repos.prs", and
//                announces a review landing or checks finishing.
//   (none)       the sidebar panel, drawn from what the background copy published.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import * as fs from "fs/promises";
import { spaces, agents, terminals, exec, hc, notify, theme, home, appHome, readTextFile, writeTextFile, settings, props, shared, setShared, checking, focused, run as runCommand } from "herdr";
import { folderGroups, parseStatus, repoName, changedPaths, newestTime, pickCurrent, terminalBlockFocused } from "./repos.js";
import { PR_FIELDS, prStatus, isWaiting, waitingText, prEvents, eventText, lastNews } from "./prs.js";

const REFRESH_MS = 8_000;
const NARROW_PX = 160; // the collapsed sidebar: changed counts only
const STAT_MAX = 40; // changed files whose times are read, per repo
const KEY = "space-repos.byspace";
// Each space's PR on its current repo's branch: {[space]: {status, waiting, text, last}}. The
// Overview reads it for the Waiting on others lane and the card's PR line.
const PR_KEY = "space-repos.prs";
const PR_MS = 90_000;
const SETTINGS_KEY = "overview-layout.settings";
// A click opens the person's default shell on the right, in that repo.
const openShell = (root, name) => {
  if (terminalBlockFocused(focused())) notify({ title: name, body: "Focus a pane first: a shell opens on its right.", level: "warning" });
  else runCommand("terminal.open", { folder: root, place: "right" });
};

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

/** The repos each folder is in, keyed by root. */
async function reposOf(folders) {
  const found = new Map();
  for (const f of folders) {
    const repo = await repoOf(f);
    if (repo && !found.has(repo.root)) found.set(repo.root, repo);
  }
  return found;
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
    this.nudges = new Map(); // space -> the message its agent gets once it is idle
    cx.timer.every(1000, (cx) => this.tick(cx));
    this.tick(cx);
    cx.timer.every(PR_MS, () => this.watchPrs());
    cx.timer.after(5000, () => this.watchPrs());
  }

  // Every space's PR: the branch of its current repo (the one shown since start, else the one its
  // agents edited last), through gh. No PR, no gh, or no login: that space has none. What changed
  // since the last look (kept in shared state, so a review that landed while Herdr was closed is
  // news once) is announced.
  async watchPrs() {
    if (this.prBusy) return;
    this.prBusy = true;
    try {
      const recentText = await readTextFile(`${appHome()}/data/wingman/recent.json`).catch(() => null);
      const recent = recentText ? JSON.parse(recentText) : {};
      const byspace = shared(KEY) ?? {}, before = shared(PR_KEY) ?? {}, after = {};
      for (const space of spaces()) {
        const root = byspace[space.id]?.current ?? recent[space.id] ?? null;
        const branch = root ? (await git(["branch", "--show-current"], root))?.trim() : null;
        if (!branch) continue;
        const r = await run("gh", ["pr", "view", branch, "--json", PR_FIELDS], root);
        if (r?.code !== 0) continue;
        let status;
        try { status = prStatus(JSON.parse(r.stdout)); } catch { continue; }
        const events = prEvents(before[space.id]?.status ?? null, status);
        for (const e of events) await this.announce(space, status, e);
        after[space.id] = {
          status, waiting: isWaiting(status), text: waitingText(status),
          last: events.length ? eventText(status.number, events.at(-1)) : before[space.id]?.last ?? lastNews(status),
        };
      }
      setShared(PR_KEY, after);
      await this.deliverNudges();
    } finally {
      this.prBusy = false;
    }
  }

  // A review landed or checks finished: a toast (click: go to the space), a Progress line from
  // GitHub, and, when the settings say so, a message for the space's agent.
  async announce(space, status, e) {
    const text = eventText(status.number, e);
    const bad = e.state === "CHANGES_REQUESTED" || (e.kind === "checks" && e.failed);
    notify({ title: space.name, body: text, level: bad ? "warning" : "success", action: { name: "space.select", args: { id: space.id } } });
    const inbox = `${appHome()}/data/space-log/inbox`;
    await fs.mkdir(inbox, { recursive: true }).catch(() => {});
    const id = `${Date.now()}-github-${status.number}-${Math.random().toString(36).slice(2, 6)}`;
    await writeTextFile(`${inbox}/${id}.json`, JSON.stringify({ id, at: Date.now(), space: space.id, who: "GitHub", text }), null).catch(() => {});
    if (shared(SETTINGS_KEY)?.nudgeAgent) this.nudges.set(space.id, `${text}. Read the review with: gh pr view ${status.number} --comments`);
  }

  // A message waits for its space's lead agent to be idle (hc send --if idle exits 10 otherwise),
  // so it never lands in the middle of a turn; it is tried again on the next look.
  async deliverNudges() {
    for (const [space, text] of this.nudges) {
      const parents = new Map(terminals().map((t) => [t.address, t.parent]));
      const mine = agents().filter((a) => a.space === space);
      const lead = mine.find((a) => !mine.some((b) => b.address === parents.get(a.address))) ?? mine[0];
      if (!lead) { this.nudges.delete(space); continue; }
      const r = await hc(["send", "--if", "idle", lead.address, text]).catch(() => null);
      if (r?.code === 0) this.nudges.delete(space);
    }
  }

  async tick(cx) {
    const space = spaces().find((s) => s.active)?.id ?? null;
    if (!space || this.busy || (space === this.space && Date.now() - this.at < REFRESH_MS)) return;
    this.busy = true;
    try {
      const edited = await readTextFile(`${appHome()}/data/wingman/edited.json`).catch(() => null);
      const recent = await readTextFile(`${appHome()}/data/wingman/recent.json`).catch(() => null);
      const recentMap = recent ? JSON.parse(recent) : {};
      const editedLast = recentMap[space] ?? null;
      let found = new Map();
      for (const group of folderGroups(space, agents(), terminals(), edited ? JSON.parse(edited) : {}, editedLast)) {
        found = await reposOf(group);
        if (found.size) break;
      }
      const repos = [];
      for (const repo of found.values()) {
        const status = await git(["status", "--porcelain=v1", "--branch"], repo.root);
        if (status === null) continue;
        repos.push({ ...repo, name: repoName(repo.root, repo.gitDir), ...parseStatus(status), activeAt: await activeAt(repo.root, status) });
      }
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
      .on_click(() => openShell(r.root, r.name))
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
        .on_click(() => openShell(r.root, r.name))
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

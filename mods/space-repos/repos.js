// What the space repos panel lists, from Herdr's lists and git's output. No Herdr imports,
// so node can test it.

/** Folders to look for repos in: the folders the space's agents started in (their terminals'
 *  `cwd`, as `hc ls` reports it), then the repos Wingman recorded the space's agents editing
 *  (data/wingman/spaces.json), each once, in that order. Not a pane's live folder: that follows
 *  wherever the agent last ran a command, ~/.claude included. */
export function candidateFolders(spaceId, agents, terminals, wingmanSpaces) {
  const cwds = agents.filter((a) => a.space === spaceId)
    .map((a) => terminals.find((t) => t.address === a.address)?.cwd).filter(Boolean);
  return [...new Set([...cwds, ...(wingmanSpaces[spaceId] ?? [])])];
}

/** `git status --porcelain=v1 --branch`: the branch, ahead and behind its upstream, and file counts. */
export function parseStatus(text) {
  const lines = text.split("\n").filter(Boolean);
  const head = lines[0]?.startsWith("## ") ? lines.shift().slice(3) : "";
  const branch = head.startsWith("HEAD (no branch)") ? "detached" : head.split("...")[0].split(" ")[0] || "?";
  const ahead = Number(/ahead (\d+)/.exec(head)?.[1] ?? 0);
  const behind = Number(/behind (\d+)/.exec(head)?.[1] ?? 0);
  let staged = 0, unstaged = 0, untracked = 0;
  for (const l of lines) {
    if (l.startsWith("??")) { untracked++; continue; }
    if (l[0] !== " ") staged++;
    if (l[1] !== " ") unstaged++;
  }
  return { branch, ahead, behind, staged, unstaged, untracked, changed: lines.length };
}

/** The tracked files `git status --porcelain=v1` lists as changed: a rename's new name, quotes
 *  taken off. Untracked files are left out: tools write those on their own (a CLI's caches). */
export function changedPaths(text) {
  return text.split("\n").filter((l) => l && !l.startsWith("## ") && !l.startsWith("??"))
    .map((l) => l.slice(3).split(" -> ").pop().replace(/^"(.*)"$/, "$1"));
}

/** The largest of the times (seconds) `stat` printed one per line, or null with none. */
export function newestTime(text) {
  const times = (text ?? "").split("\n").map(Number).filter((n) => n > 0);
  return times.length ? Math.max(...times) : null;
}

/** The root of the repo active most recently (`activeAt`), or null when none was. */
export function currentRepo(repos) {
  const active = repos.filter((r) => r.activeAt != null);
  if (!active.length) return null;
  return active.reduce((a, b) => (b.activeAt > a.activeAt ? b : a)).root;
}

/** The space's current repo: the one its agents edited last (`recent`, from Wingman) while the
 *  space still lists it, else the most recently active one. */
export function pickCurrent(repos, recent) {
  return recent && repos.some((r) => r.root === recent) ? recent : currentRepo(repos);
}

/** A repo's folder name; for a linked worktree, its repo's name and the worktree's folder. */
export function repoName(root, gitDir) {
  const base = (p) => p.split("/").filter(Boolean).pop() ?? p;
  const worktree = /^(.*)\/\.git\/worktrees\/[^/]+$/.exec(gitDir);
  return worktree ? `${base(worktree[1])} · ${base(root)}` : base(root);
}

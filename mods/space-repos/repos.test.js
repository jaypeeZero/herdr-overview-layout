import { test } from "node:test";
import assert from "node:assert/strict";
import { candidateFolders, folderGroups, parseStatus, repoName, changedPaths, newestTime, currentRepo, pickCurrent, terminalBlockFocused } from "./repos.js";

test("changed paths are the tracked files a status lists, a rename's new name, quotes taken off", () => {
  const status = "## main...origin/main\n M src/a.js\nR  old.js -> new.js\n M \"with space.md\"\n";
  assert.deepEqual(changedPaths(status), ["src/a.js", "new.js", "with space.md"]);
});

test("untracked files are not changes: tools write them on their own", () => {
  assert.deepEqual(changedPaths("## main\n?? policy-limits.json.signature.json\n M CLAUDE.md\n"), ["CLAUDE.md"]);
});

test("the repo the space's agents edited last is current, while the space still lists it", () => {
  const repos = [{ root: "/claude", activeAt: 900 }, { root: "/wt", activeAt: 100 }];
  assert.equal(pickCurrent(repos, "/wt"), "/wt");
});

test("without that repo among the space's repos, the most recently active one is current", () => {
  const repos = [{ root: "/claude", activeAt: 900 }, { root: "/wt", activeAt: 100 }];
  assert.equal(pickCurrent(repos, "/gone"), "/claude");
  assert.equal(pickCurrent(repos, null), "/claude");
});

test("a clean status has no changed paths", () => {
  assert.deepEqual(changedPaths("## main\n"), []);
});

test("the newest time is the largest number stat printed, or null with none", () => {
  assert.equal(newestTime("1700000000\n1700000500\n1699999999\n"), 1700000500);
  assert.equal(newestTime(""), null);
  assert.equal(newestTime(null), null);
});

test("the current repo is the one active most recently; repos with no activity are passed over", () => {
  const repos = [{ root: "/a", activeAt: 100 }, { root: "/wt", activeAt: 300 }, { root: "/b", activeAt: null }];
  assert.equal(currentRepo(repos), "/wt");
  assert.equal(currentRepo([{ root: "/b", activeAt: null }]), null);
  assert.equal(currentRepo([]), null);
});

test("a space with edited repos lists those, not the folders its agents worked in", () => {
  const edited = { s1: ["/code/api", "/code/web"], s2: ["/x"] };
  // a last-edited repo does not beat the edited list
  assert.deepEqual(candidateFolders("s1", edited, "/gone", { s1: ["/code"] }), ["/code/api", "/code/web"]);
});

test("a space with no edited list but a last-edited repo lists exactly that repo", () => {
  assert.deepEqual(candidateFolders("s1", {}, "/wt/api", { s1: ["/code"] }), ["/wt/api"]);
});

test("a space with no edited repos lists the repos its agents worked in", () => {
  const working = { s1: ["/home/me/.claude/personal-skills"], s2: ["/other"] };
  assert.deepEqual(candidateFolders("s1", {}, null, working), ["/home/me/.claude/personal-skills"]);
});

test("a space whose agent started in a repo it never worked or edited in does not list it", () => {
  // The agent's terminal opened in /wt/api, then the agent moved to personal-skills: only
  // personal-skills is the space's.
  const working = { s1: ["/home/me/.claude/personal-skills"] };
  assert.deepEqual(folderGroups("s1", {}, null, working), [["/home/me/.claude/personal-skills"]]);
});

test("the folder groups put the candidates first and the working folders last, once", () => {
  const working = { s1: ["/code"], s2: ["/other"] };
  // a space with edited repos: the edited list, then the working folders behind it
  assert.deepEqual(folderGroups("s1", { s1: ["/code/api", "/code/web"] }, null, working),
    [["/code/api", "/code/web"], ["/code"]]);
  // a space with only working folders: one group, not the same list twice
  assert.deepEqual(folderGroups("s1", {}, null, working), [["/code"]]);
  // a space with nothing: one empty group
  assert.deepEqual(folderGroups("s9", {}, null, working), [[]]);
});

test("a layout terminal block has the focus only when focused() reports a terminal with no pane", () => {
  assert.equal(terminalBlockFocused({ pane: "p1", terminal: "t1" }), false);
  assert.equal(terminalBlockFocused(null), false);
  assert.equal(terminalBlockFocused({ pane: "p1", terminal: null }), false);
  assert.equal(terminalBlockFocused({ pane: null, terminal: "t1" }), true);
});

test("a space with no working and no edited repos has no folders", () => {
  assert.deepEqual(candidateFolders("s9", {}, null, {}), []);
});

test("status reads the branch, ahead and behind, and counts staged, unstaged and untracked files", () => {
  const text = [
    "## feature/x...origin/feature/x [ahead 2, behind 1]",
    "M  staged.js",
    " M unstaged.js",
    "MM both.js",
    "?? new.js",
    "A  added.js",
  ].join("\n");
  assert.deepEqual(parseStatus(text), { branch: "feature/x", ahead: 2, behind: 1, staged: 3, unstaged: 2, untracked: 1, changed: 5 });
});

test("a clean repo on a branch with no upstream has nothing to count", () => {
  assert.deepEqual(parseStatus("## main\n"), { branch: "main", ahead: 0, behind: 0, staged: 0, unstaged: 0, untracked: 0, changed: 0 });
});

test("a detached head reads as detached", () => {
  assert.equal(parseStatus("## HEAD (no branch)\n").branch, "detached");
});

test("a repo is named by its folder, and a worktree by its repo and worktree folder", () => {
  assert.equal(repoName("/code/shop-api", "/code/shop-api/.git"), "shop-api");
  assert.equal(repoName("/wt/shop-api/fix-login", "/code/shop-api/.git/worktrees/fix-login"), "shop-api · fix-login");
});

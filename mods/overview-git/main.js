// gitview's full view as a popup: the file list beside the diff (the same two
// mods as cmd-g's tab, gitview-diff left and gitview right), in a dialog over
// the window, 0.9 x 0.9. Esc closes it.
//
// mod.open:overview-git shows the space's current repo: the one its agents changed most
// recently (space-repos publishes it), else the focused pane's. An agent started in ~/code that
// works in a worktree gets the worktree. A mod that wants another repo opens it with
//   openOverlay({ mod: "overview-git", kind: "window", width: 2, height: 2, frame: "none", props: { root } })
// where `root` is that repo's absolute path (on this machine). Not named gitview-popup:
// gitview's own installer deletes a mod of that name, which its older versions shipped.
//
// This mod is a launcher, as gitview's keys are (a 2×2 frameless window:
// no dimming, it doesn't take the keyboard): it opens the dialog that holds
// the two blocks, then closes its own overlay (a mod draws its content, not
// a layout). The command again closes an open popup; a popup with `root`
// replaces the open one. The diff pane clears "gitview.popup" when its dialog
// closes, so the command knows what's open. Draws nothing. A copy that isn't
// an overlay (a layout block) does nothing.

import { View, div } from "gpui-kit";
import { checking, closeOverlay, focused, notify, openOverlay, panes, props, setShared, shared, spaces } from "herdr";

const POPUP_KEY = "gitview.popup"; // the open popup's dialog id (gitview-diff's close() clears it)
const DIFF_WEIGHT = 71; // the file list gets 29 % of the width, as cmd-g's tab
const LIST_WEIGHT = 29;

// The machine of an app address ("vps/t3"), null for this one.
const machineOf = (address) => (String(address ?? "").includes("/") ? String(address).split("/")[0] : null);

// The repo to show: the space's current one (space-repos), else the focused pane's folder.
function focusedRepo() {
  const f = focused();
  const space = spaces().find((s) => s.active) ?? null;
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const current = space ? shared("space-repos.byspace")?.[space.id]?.current ?? null : null;
  return {
    cwd: current || pane?.cwd || f?.cwd || space?.folder || null,
    on: f?.pane === null ? machineOf(f?.terminal) : space?.machine ?? null,
    space: space?.id ?? null,
    tab: f?.tab ?? null,
  };
}

// The dialog's layout: the diff on the left, the file list on the right.
function layoutFor({ cwd, on, space, tab }) {
  return {
    id: "overview-git",
    type: "row",
    children: [
      { id: "diff", type: "block", size: { weight: DIFF_WEIGHT }, content: { mod: "gitview-diff", props: { tab, popup: true } } },
      { id: "list", type: "block", size: { weight: LIST_WEIGHT }, content: { mod: "gitview", props: { cwd, on, space, tab, popup: true } } },
    ],
  };
}

export default class GitviewPopup extends View {
  init(_props, cx) {
    const p = props();
    if (checking() || !p?.overlay) return;
    const open = shared(POPUP_KEY);
    if (open && !p?.root) {
      closeOverlay(open);
      setShared(POPUP_KEY, null);
    } else {
      const repo = p?.root ? { ...focusedRepo(), cwd: p.root, on: null } : focusedRepo();
      if (!repo.cwd || !repo.tab) notify({ title: "gitview", body: "Open a space first.", level: "warning" });
      else {
        if (open) closeOverlay(open);
        setShared(POPUP_KEY, openOverlay({ kind: "dialog", width: 0.9, height: 0.9, layout: layoutFor(repo) }));
      }
    }
    // Closing this overlay in the same tick that the list starts its first
    // status load lost that load's reply (the list stayed on "Loading"); the
    // delay lets the dialog's blocks start their loads first.
    cx.spawn(async (cx) => {
      await cx.sleep(1000);
      this.launched = true;
      closeOverlay(p.overlay);
    });
  }

  // The command pressed again within that second toggles this launcher shut
  // instead of starting a new one: the popup it opened closes with it.
  close() {
    if (this.launched) return;
    const open = shared(POPUP_KEY);
    if (open) {
      closeOverlay(open);
      setShared(POPUP_KEY, null);
    }
  }

  render() {
    return div();
  }
}

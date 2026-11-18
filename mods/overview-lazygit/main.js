// mod.open:overview-lazygit (⌘G): lazygit beside the focused pane, in the space's current repo:
// the one its agents changed most recently (space-repos publishes it), else the focused pane's
// folder. A launcher, as overview-git is: a 2×2 frameless window that starts the terminal and
// closes itself. lazygit is the person's own program (brew install lazygit), not Herdr's.

import { View, div } from "gpui-kit";
import { checking, closeOverlay, focused, notify, panes, props, run, shared, spaces } from "herdr";

function repoFolder() {
  const space = spaces().find((s) => s.active) ?? null;
  const current = space ? shared("space-repos.byspace")?.[space.id]?.current ?? null : null;
  const f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  return current || pane?.cwd || f?.cwd || space?.folder || null;
}

export default class OverviewLazygit extends View {
  init(_props, cx) {
    const overlay = props()?.overlay;
    if (checking() || !overlay) return;
    const folder = repoFolder();
    if (folder) run("terminal.open", { argv: ["lazygit"], folder, place: "right" });
    else notify({ title: "lazygit", body: "Open a space first.", level: "warning" });
    cx.spawn(async (cx) => { await cx.sleep(200); closeOverlay(overlay); });
  }

  render() {
    return div();
  }
}

// The space agents panel (props.role "agents"): the shown space's agents only, each lead with
// its hc helpers under it, what it is doing, where it works, and how long it has been at it.
// Click a lead to go to it; click a helper to peek at it.

import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, agents, terminals, panes, run, theme, home, settings } from "herdr";
import { agentRows, helperTree, shortPath, since } from "./cards.js";

const WORD = { blocked: "needs you", done: "finished", working: "working", idle: "idle" };

function glyph(t, status) {
  if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900);
  return div().w(11).flex_none().text_size(9).text_color(t[status] ?? t.dim).child(status === "idle" ? "○" : "●");
}

const NARROW_PX = 160; // the collapsed sidebar: show status and icon only

/** `view` keeps the panel's width between renders (view.narrow). */
export function renderAgentsPanel(view) {
  const t = theme(), now = Date.now(), you = home();
  const space = spaces().find((s) => s.active);
  if (!space) return div();
  const allTerminals = terminals(), allPanes = panes();
  const leads = agentRows(space.id, agents(), allTerminals);
  const tabOf = new Map(space.tabs.map((tab) => [tab.id, tab]));
  const measure = (el) => el.on_size_change((size, cx) => {
    const narrow = size.width / settings().zoom < NARROW_PX;
    if (narrow !== view.narrow) { view.narrow = narrow; cx.notify(); }
  });

  if (view.narrow) {
    return measure(v_flex().size_full().min_h(0).bg(t.chrome).py(8).gap(6).items_center()
      .children(leads.map((a) => {
        const icon = a.program?.icon;
        const tip = `${a.program?.name ?? "agent"}: ${a.action ?? WORD[a.status] ?? ""}`;
        return v_flex().id(`sa-${a.address}`).w(40).py(5).gap(3).items_center().rounded(8).cursor_pointer()
          .when(a.status === "blocked", (el) => el.border(1).border_color(t.blocked))
          .hover((s) => s.bg(t.hover)).tooltip(tip)
          .on_click(() => run("agent.focus", { terminal: a.address }))
          .when(Boolean(icon), (el) => el.child(a.program.tint ? svg(icon).size(15).text_color(t.muted) : image(icon).size(15)))
          .child(glyph(t, a.status));
      })));
  }

  const lead = (a) => {
    const pane = allPanes.find((p) => p.pane === a.pane);
    const started = a.status === "working" ? since(tabOf.get(a.tab)?.working_since, now) : null;
    const icon = a.program?.icon;
    return v_flex().id(`sa-${a.address}`).px(10).py(7).gap(3).rounded(8).cursor_pointer()
      .when(a.status === "blocked", (el) => el.bg(t.raised).border(1).border_color(t.blocked))
      .hover((s) => s.bg(t.hover))
      .on_click(() => run("agent.focus", { terminal: a.address }))
      .child(h_flex().gap(7).items_center()
        .child(glyph(t, a.status))
        .when(Boolean(icon), (el) => el.child(a.program.tint ? svg(icon).size(13).flex_none().text_color(t.muted) : image(icon).size(13).flex_none()))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(a.program?.name ?? "agent"))
        .child(div().flex_none().text_size(11).text_color(t[a.status] ?? t.dim).child(started ?? WORD[a.status] ?? "")))
      .child(div().pl(18).text_size(12).text_color(a.action ? t.foreground : t.dim).child(a.action ?? "no current action"))
      .when(Boolean(pane?.cwd), (el) => el.child(h_flex().pl(18).gap(6).text_size(11).text_color(t.muted)
        .child(div().min_w(0).truncate().child(shortPath(pane.cwd, you)))
        .when(Boolean(pane.branch), (r) => r.child(div().flex_none().text_color(t.dim).child(`⎇ ${pane.branch}`)))))
      .children(helperTree(a.address, allTerminals).map((h) => h_flex().id(`sa-h-${h.address}`).pl(10 + h.depth * 12).gap(6).items_center()
        .rounded(5).hover((s) => s.bg(t.hover))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        // A helper has no pane, so agent.focus has nothing to show: peek opens it over the tab,
        // as Herdr's own agents list does, with keep-as-tab and close.
        .on_click((_e, cx) => { cx.stop_propagation(); run("terminal.peek", { terminal: h.address }); })
        .child(div().text_size(11).text_color(t.dim).child("└"))
        .child(glyph(t, h.status))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(h.name))));
  };

  return measure(v_flex().size_full().min_h(0).bg(t.background).text_size(13))
    .child(v_flex().flex_none().px(12).pt(10).pb(6).gap(2)
      .child(div().text_size(10.5).font_semibold().text_color(t.dim).child("SPACE"))
      .child(div().truncate().text_size(14).font_semibold().text_color(t.foreground).child(space.name)))
    .child(h_flex().flex_none().px(12).pb(4).text_size(10.5).font_semibold().text_color(t.dim)
      .child(div().flex_1().child("AGENTS"))
      .child(div().child(String(leads.length))))
    .child(leads.length
      ? v_flex().id("sa-list").flex_1().min_h(0).px(4).gap(2).overflow_y_scroll().children(leads.map(lead))
      : div().px(12).text_size(12).text_color(t.dim).child("No agents in this space yet."));
}

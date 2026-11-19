// The Overview layout's settings (the gear in the tab bar), all in shared
// "overview-layout.settings". The overview mod's background copy shows or hides the layout
// nodes they govern (the repos panel, the sidebar's Progress, the background Wingman); this
// dialog also does it at once, so a click shows its effect without waiting for that.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { closeOverlay, layout, props, run, setShared, shared, theme } from "herdr";

const SETTINGS_KEY = "overview-layout.settings";
const DEFAULTS = { lanes: "columns", hideEmpty: false, progress: true, progressIn: "sidebar", repos: true, wingman: true, nudgeAgent: false };

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export default class OverviewSettings extends View {
  set(key, value, cx) {
    setShared(SETTINGS_KEY, { ...DEFAULTS, ...shared(SETTINGS_KEY), [key]: value });
    cx.notify();
  }

  render() {
    const t = theme();
    const cfg = { ...DEFAULTS, ...shared(SETTINGS_KEY) };
    const stop = (_e, cx) => cx.stop_propagation();

    const section = (title) => div().pt(6).text_size(10.5).font_semibold().text_color(t.dim).child(title.toUpperCase());
    const row = (id, label, hint, control) => h_flex().id(id).gap(12).items_center().py(6)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(13).text_color(t.foreground).child(label))
        .when(Boolean(hint), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(hint))))
      .child(control);
    const toggle = (id, on, act) => h_flex().id(id).w(36).h(20).flex_none().rounded(10).p(2).cursor_pointer()
      .bg(on ? t.accent : t.raised).border(1).border_color(on ? t.accent : t.border)
      .when(on, (el) => el.justify_end())
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => act(!on, cx))
      .child(div().size(14).rounded(7).bg(on ? t.background : t.dim));
    const choice = (id, options, value, act) => h_flex().id(id).flex_none().rounded(7).p(2).gap(2).bg(t.raised).border(1).border_color(t.border)
      .children(options.map(([v, label]) => div().id(`${id}-${v}`).h(24).px(10).flex().items_center().rounded(5).text_size(12).cursor_pointer()
        .bg(v === value ? t.selected : t.raised).text_color(v === value ? t.foreground : t.muted)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => act(v, cx))
        .child(label)));
    // A setting that shows or hides a layout node.
    const nodeToggle = (id, key, node) => toggle(id, cfg[key], (on, cx) => { this.set(key, on, cx); run(on ? "layout.show" : "layout.hide", { id: node }); });

    return v_flex().id("overview-settings").size_full().min_h(0).p(20).gap(4).bg(t.popover).text_size(13).overflow_y_scroll()
      .child(h_flex().items_center().pb(6)
        .child(div().flex_1().text_size(16).font_semibold().text_color(t.foreground).child("Settings"))
        .child(div().id("set-close").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => closeOverlay(props().overlay)).child("Esc")))
      .child(section("Overview"))
      .child(row("set-lanes", "Lanes", "Each status as a column side by side, or as a row stacked down.",
        choice("set-lanes-choice", [["columns", "Columns"], ["rows", "Rows"]], cfg.lanes, (v, cx) => this.set("lanes", v, cx))))
      .child(row("set-empty", "Hide empty lanes", "A lane with no spaces takes no room.",
        toggle("set-empty-toggle", cfg.hideEmpty, (on, cx) => this.set("hideEmpty", on, cx))))
      .child(row("set-progress", "Latest progress on cards", "Each card shows its space's newest Progress line.",
        toggle("set-progress-toggle", cfg.progress, (on, cx) => this.set("progress", on, cx))))
      .child(section("Progress"))
      .child(row("set-progress-in", "Where Progress shows", "A sidebar section under Repos, or the left panel behind a Progress button.",
        choice("set-progress-in-choice", [["sidebar", "Sidebar"], ["panel", "Panel button"]], cfg.progressIn, (v, cx) => {
          this.set("progressIn", v, cx);
          run(v === "sidebar" ? "layout.show" : "layout.hide", { id: "space-progress" });
          // The left panel showing Progress has no button left to close it with.
          if (v === "sidebar" && findNode(layout(), "panel-body")?.active === "progress") run("layout.hide", { id: "panel" });
        })))
      .child(section("Pull requests"))
      .child(row("set-nudge", "Tell the agent when a review lands", "Once the space's agent is idle, it gets the review's first line and how to read it. A toast and a Progress line come either way.",
        toggle("set-nudge-toggle", cfg.nudgeAgent, (on, cx) => this.set("nudgeAgent", on, cx))))
      .child(section("Sidebar"))
      .child(row("set-repos", "Repos panel", "The repos this space's agents and helpers edited, or the ones they started in until they edit one.",
        nodeToggle("set-repos-toggle", "repos", "space-repos")))
      .child(section("Background"))
      .child(row("set-wingman", "Wingman records edits", "Off: agents' edits are not collected for review while the Wingman panel is closed.",
        nodeToggle("set-wingman-toggle", "wingman", "wingman-background")))
      .child(section("Help"))
      .child(row("set-tour", "Tour of this layout", "Points at each part of the window and says what it does.",
        div().id("set-tour-open").h(26).px(12).flex().items_center().rounded(6).text_size(12.5).cursor_pointer()
          .bg(t.raised).border(1).border_color(t.border).text_color(t.foreground).hover((s) => s.border_color(t.accent))
          .on_click(() => { closeOverlay(props().overlay); run("mod.open", { name: "overview-tour" }); })
          .child("Show the tour")));
  }
}

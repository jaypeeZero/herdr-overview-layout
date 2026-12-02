// The Overview layout's tour: a window over the whole app that dims everything but one area,
// says what it is, and opens what that step talks about (the left panel's Progress, Wingman).
// → or Enter: next · ←: back · Esc: leave. Leaving or finishing writes data/overview-layout/
// toured (the overview mod's background copy opens the tour while that file is missing);
// Settings opens it again.
// The panel goes back to how it was when the tour ends.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, closeOverlay, layout, props, run, settings, shared, theme, writeTextFile } from "herdr";
import { placeNodes } from "./geometry.js";

const TOURED_FILE = () => `${appHome()}/data/overview-layout/toured`;
const settingsOf = () => ({ progressIn: "sidebar", ...shared("overview-layout.settings") });
const CARD_W = 380;
const PAD = 6; // room around a highlighted area

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

// Parts of the tab bar (overview-tabs): its Overview button at the left, its panel and tool
// buttons at the right, the gear at the far right. Measured from that mod's sizes.
const tabsPart = {
  overview: (r) => ({ x: r.x + 6, y: r.y + 5, width: 100, height: r.height - 10 }),
  tools: (r) => ({ x: r.x + r.width - 640, y: r.y + 5, width: 600, height: r.height - 10 }),
  gear: (r) => ({ x: r.x + r.width - 42, y: r.y + 5, width: 36, height: r.height - 10 }),
};

const STEPS = [
  {
    title: "Welcome to the Overview layout",
    body: "A space is one story: its agents (Claude Code, Devin), their helpers, terminals, and progress. This tour points at each part of the window. → or Enter goes on, ← goes back, Esc leaves.",
  },
  {
    title: "Overview",
    body: "⌘⇧O, or this button. Every space as a card in lanes: Needs you, Working, Done, Idle. It is where you switch spaces (click a card or press its letter), start one (New space), rename one (the pen), or close one (the bin).",
    target: (at) => at.tabs && tabsPart.overview(at.tabs),
  },
  {
    title: "Board",
    body: "Cards the space's lead agents keep current with space-log board: a plan with each step's status, questions waiting on you, values you will need later. An agent rewrites a card whole, so it never grows into a log. × clears a card.",
    target: (at) => at["space-board"],
  },
  {
    title: "This space's agents",
    body: "The Agents button opens them in the left panel. Each lead agent shows what it is doing, where, and for how long, with its helpers nested under it. Click a lead to go to it. Click a helper to peek at it: that is where you answer a helper that is waiting on you.",
    panel: "agents",
    right: false,
    target: (at) => at.panel,
  },
  {
    title: "Repos",
    body: "The repos this space's agents and helpers edited, or the ones they started in until they edit one: branch, ahead and behind, changed and staged files. Click one to open a shell there.",
    target: (at) => at["space-repos"],
  },
  {
    title: "Progress",
    body: "The space's log. Agents add a line with space-log when they plan, finish, get blocked, or hand off; type your own in its box. The newest line shows on the space's Overview card. Settings puts it here in the sidebar or behind a Progress button.",
    // In the sidebar, or in the left panel when the settings say so.
    panel: (cfg) => (cfg.progressIn === "panel" ? "progress" : undefined),
    target: (at, cfg) => (cfg.progressIn === "panel" ? at.panel : at["space-progress"]),
  },
  {
    title: "Panels and tools",
    body: "Files and Wingman open the left panel; Markdown opens one on the right. Git, Walkthrough, and Postgres open their own views.",
    target: (at) => at.tabs && tabsPart.tools(at.tabs),
  },
  {
    title: "Wingman",
    body: "Every file an agent edits, one at a time, with its diff. Accept it, or reject it with a note: the agent gets the note on its next prompt. It keeps recording in the background while this panel is closed.",
    panel: "wingman",
    right: false,
    target: (at) => at.panel,
  },
  {
    title: "Markdown",
    body: "The space's Markdown files, to read or edit beside the terminals: plans, briefs, notes. ⌘⇧M or Markdown in the tab bar shows or hides it.",
    panel: null,
    right: true,
    target: (at) => at["panel-right"],
  },
  {
    title: "Terminals",
    body: "The selected tab's terminals. Panels sit at either side, so on a wide screen the text you read stays nearer the middle.",
    panel: null,
    right: false,
    target: (at) => at.main,
  },
  {
    title: "Git popup",
    body: "⌘⇧G, or Git in the tab bar: the focused repo's changes, file list beside the diff. S stages or unstages the hunk under the cursor. Esc closes it.",
    target: (at) => at.tabs && tabsPart.tools(at.tabs),
  },
  {
    title: "Settings",
    body: "The gear: lanes as columns or rows, empty lanes hidden or shown, the progress line on cards, Progress in the sidebar or behind a button, the repos panel, Wingman in the background, and this tour again.",
    target: (at) => at.tabs && tabsPart.gear(at.tabs),
  },
];

export default class Tour extends View {
  init(_props, cx) {
    this.step = 0;
    this.size = null;
    const panel = findNode(layout(), "panel");
    this.panelWas = {
      hidden: panel?.hidden ?? true,
      active: findNode(layout(), "panel-body")?.active ?? null,
      rightHidden: findNode(layout(), "panel-right")?.hidden ?? true,
    };
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(300, () => this.handle.focus());
  }

  // Opens what a step talks about. `panel`: the left panel's child to show, null to close it,
  // absent to leave it (a function of the settings, for Progress). `right`: the right panel.
  show(index, cx) {
    this.step = index;
    const step = STEPS[index];
    const panel = typeof step.panel === "function" ? step.panel(settingsOf()) : step.panel;
    if (panel) {
      run("layout.select", { stack: "panel-body", child: panel });
      run("layout.show", { id: "panel" });
    } else if (panel === null) {
      run("layout.hide", { id: "panel" });
    }
    if (step.right !== undefined) run(step.right ? "layout.show" : "layout.hide", { id: "panel-right" });
    cx.notify();
  }

  finish() {
    run(this.panelWas.rightHidden ? "layout.hide" : "layout.show", { id: "panel-right" });
    // The marker that keeps the overview mod from opening the tour again (null: a new file;
    // a marker already there rejects, which is fine).
    writeTextFile(TOURED_FILE(), `${new Date().toISOString()}\n`, null).catch(() => {});
    if (this.panelWas.active) run("layout.select", { stack: "panel-body", child: this.panelWas.active });
    run(this.panelWas.hidden ? "layout.hide" : "layout.show", { id: "panel" });
    closeOverlay(props().overlay);
  }

  render() {
    const t = theme();
    const zoom = settings().zoom ?? 1;
    const W = this.size?.width ?? 0, H = this.size?.height ?? 0;
    const step = STEPS[this.step];
    const at = W ? placeNodes(layout(), { width: W, height: H }) : {};
    const r = step.target?.(at, settingsOf()) ?? null;
    const hole = r && { x: r.x - PAD, y: r.y - PAD, width: r.width + 2 * PAD, height: r.height + 2 * PAD };
    const shade = "#000000b3";
    const mask = (x, y, w, h) => div().absolute().left(x).top(y).w(Math.max(0, w)).h(Math.max(0, h)).bg(shade);
    const masks = hole
      ? [mask(0, 0, W, hole.y), mask(0, hole.y + hole.height, W, H - hole.y - hole.height),
        mask(0, hole.y, hole.x, hole.height), mask(hole.x + hole.width, hole.y, W - hole.x - hole.width, hole.height)]
      : [mask(0, 0, W, H)];

    // The card beside the area: right of it, else left, else below; centered with no area.
    const cardH = 210;
    let cx0 = (W - CARD_W) / 2, cy0 = (H - cardH) / 2;
    if (hole) {
      if (hole.x + hole.width + 16 + CARD_W <= W) { cx0 = hole.x + hole.width + 16; cy0 = hole.y; }
      else if (hole.x - 16 - CARD_W >= 0) { cx0 = hole.x - 16 - CARD_W; cy0 = hole.y; }
      else { cx0 = Math.min(Math.max(8, hole.x), W - CARD_W - 8); cy0 = hole.y + hole.height + 16; }
      cy0 = Math.min(Math.max(8, cy0), H - cardH - 8);
    }
    const last = this.step === STEPS.length - 1;
    const button = (id, label, primary, act) => div().id(id).h(28).px(12).flex().items_center().rounded(6).text_size(12.5)
      .bg(primary ? t.accent : t.raised).text_color(primary ? t.background : t.foreground).cursor_pointer()
      .border(1).border_color(primary ? t.accent : t.border)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); act(cx); })
      .child(label);

    return div().id("tour").track_focus(this.handle).size_full().relative()
      .on_size_change((size, cx) => {
        const next = { width: size.width / zoom, height: size.height / zoom };
        if (next.width !== this.size?.width || next.height !== this.size?.height) { this.size = next; cx.notify(); }
      })
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.finish();
        if (k === "right" || k === "enter") return last ? this.finish() : this.show(this.step + 1, cx);
        if (k === "left" && this.step > 0) return this.show(this.step - 1, cx);
      })
      .children(masks)
      .when(Boolean(hole), (el) => el.child(div().absolute().left(hole.x).top(hole.y).w(hole.width).h(hole.height)
        .rounded(8).border(2).border_color(t.accent)))
      .child(v_flex().id("tour-card").absolute().left(cx0).top(cy0).w(CARD_W).p(16).gap(10).rounded(10)
        .bg(t.popover).border(1).border_color(t.border)
        .child(h_flex().items_center().gap(8)
          .child(div().flex_1().text_size(14).font_semibold().text_color(t.foreground).child(step.title))
          .child(div().text_size(11.5).text_color(t.dim).child(`${this.step + 1} / ${STEPS.length}`)))
        .child(div().text_size(12.5).text_color(t.muted).child(step.body))
        .child(h_flex().gap(8).items_center()
          .child(button("tour-skip", "Leave the tour", false, () => this.finish()))
          .child(div().flex_1())
          .when(this.step > 0, (el) => el.child(button("tour-back", "Back", false, (cx) => this.show(this.step - 1, cx))))
          .child(button("tour-next", last ? "Done" : "Next", true, (cx) => (last ? this.finish() : this.show(this.step + 1, cx))))));
  }
}

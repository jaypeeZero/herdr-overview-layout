// The Overview: every space as a card, in lanes by status (needs you, working, done, idle),
// columns or rows as the layout's settings say. Press a card's letter, or click it, to go into
// that space; click an agent row to go straight to that agent. Arrows move, Enter opens, Esc
// closes. The pen on a card renames that space in place, the bin closes it (after a confirm on
// the card); "+ New space" names and starts one, on the machine picked beside the name box
// when there are SSH machines.
//
// Roles (props.role), one mod so one copy of cards.js serves them all:
//   (none)      the Overview dialog (mod.open:overview)
//   "home"      the same view filling the work area while there are no spaces
//   "agents"    the sidebar's space agents panel
//   "background" a 0 px block: shows "home" while there are no spaces, the terminals once
//               there is one; shows or hides the nodes the settings govern; opens the tour
//               on the first start

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, agents, terminals, machines, run, theme, props, closeOverlay, shared, layout, checking, appHome, readTextFile } from "herdr";
import { agentRows, jumpKeys, since, lanesOf, moveIn, placeAt, machineChoices, pickMachine } from "./cards.js";
import { renderAgentsPanel } from "./agents-panel.js";

// The layout's settings (the overview-settings mod writes them), with their defaults.
const SETTINGS_KEY = "overview-layout.settings";
const TOURED_FILE = () => `${appHome()}/data/overview-layout/toured`;
const settingsOf = () => ({ lanes: "columns", hideEmpty: false, progress: true, progressIn: "sidebar", repos: true, wingman: true, ...shared(SETTINGS_KEY) });

// Layout nodes the settings show or hide. The background role applies them, so they live in
// shared settings rather than in the layout file (which an install may replace).
const SHOWN_BY = {
  "space-repos": (cfg) => cfg.repos,
  "wingman-background": (cfg) => cfg.wingman,
  "space-progress": (cfg) => cfg.progressIn === "sidebar",
};

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

// The background role's check: the work area shows "home" exactly while there are no spaces,
// and the nodes the settings govern are shown or hidden as they say.
function syncLayout() {
  const tree = layout();
  const views = findNode(tree, "views");
  const want = spaces().length ? "main" : "home";
  if (views && views.active !== want) run("layout.select", { stack: "views", child: want });
  const cfg = settingsOf();
  for (const [id, shownBy] of Object.entries(SHOWN_BY)) {
    const node = findNode(tree, id);
    if (node && Boolean(node.hidden) === shownBy(cfg)) run(shownBy(cfg) ? "layout.show" : "layout.hide", { id });
  }
}

const CARD_W = 300;
const GAP = 12;
const PAD = 24;
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// Same colors as the sidebar: shared "space.colors" holds a theme color name or #rrggbb per space.
function spaceColor(t, space) {
  const c = shared("space.colors")?.[space.id];
  if (!c) return t.dim;
  return c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.dim);
}

export default class Overview extends View {
  init(_props, cx) {
    const role = props()?.role;
    if (role === "agents") { this.role = "agents"; return; }
    if (role === "background") {
      this.role = "background";
      if (checking()) return;
      syncLayout();
      cx.timer.every(1000, () => syncLayout());
      // The first start shows the tour once the window has settled; the tour leaves the
      // marker file when it ends (install.sh makes its folder).
      cx.spawn(async (cx) => {
        await cx.sleep(2500);
        if ((await readTextFile(TOURED_FILE())) === null) run("mod.open", { name: "overview-tour" });
      });
      return;
    }
    this.home = role === "home";
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(300, () => this.handle.focus());
    this.at = null;
    this.editing = null; // { kind: "rename", id } | { kind: "new" }: the name box is open
    this.closing = null; // the id of the space whose card asks "close it?"
    this.picked = null; // the machine picked for a new space; null: none picked yet
    this.doneAt = 0;
    this.nameInput = InputState.new({ placeholder: "Space name" });
    this.nameInput.on("submit", (_e, cx) => this.submitName(cx));
  }

  // The name box's Enter: rename the space, or start a new one under that name.
  submitName(cx) {
    const name = this.nameInput.value().trim();
    const editing = this.editing;
    this.editing = null;
    this.doneAt = Date.now();
    cx.stop_propagation();
    if (editing?.kind === "new") {
      const machine = this.newSpaceMachine();
      this.close();
      run("space.new", name ? { name, machine } : { machine });
      return;
    }
    if (editing?.kind === "rename" && name) run("space.rename", { id: editing.id, name });
    this.handle.focus();
    cx.notify();
  }

  // Where a new space starts: the picked machine, else the shown space's, else this computer.
  newSpaceMachine() {
    const shown = spaces().find((s) => s.active)?.machine ?? null;
    return pickMachine(machineChoices(machines()), this.picked, shown);
  }

  startEditing(editing, value, cx) {
    if (editing.kind === "new") this.picked = null;
    this.editing = editing;
    this.nameInput.set_value(value);
    this.nameInput.focus();
    cx.notify();
  }

  cancelEditing(cx) {
    this.editing = null;
    this.handle.focus();
    cx.notify();
  }

  // The name box, keeping its clicks from reaching the card under it.
  nameBox(t) {
    return h_flex().id("ov-name").flex_1().min_w(0).h(24).px(6).rounded(5).items_center()
      .bg(t.background).border(1).border_color(t.accent)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => cx.stop_propagation())
      .child(Input.new(this.nameInput).flex_1().h_full().text_size(13).text_color(t.foreground));
  }

  // The New space machine picker: one chip per machine, the one the space will start on lit.
  // A machine that can't take a space is dimmed and can't be picked. Nothing while this
  // computer is the only machine.
  machinePicker(t) {
    const choices = machineChoices(machines());
    if (!choices.length) return null;
    const current = this.newSpaceMachine();
    const stop = (_e, cx) => cx.stop_propagation();
    return h_flex().id("ov-machines").flex_none().gap(6).items_center()
      .children(choices.map((c, i) => {
        const on = c.machine === current;
        return div().id(`ov-machine-${i}`).h(24).px(8).flex().items_center().rounded(6).text_size(12)
          .border(1).border_color(on ? t.accent : t.border)
          .bg(on ? t.raised : t.background).text_color(on ? t.foreground : c.available ? t.muted : t.dim)
          .when(!c.available, (el) => el.opacity(0.5).tooltip(`${c.label} can't be reached: see Settings → Machines`))
          .when(c.available, (el) => el.cursor_pointer().hover((s) => s.border_color(t.accent)))
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            if (!c.available) return;
            this.picked = c.machine;
            this.nameInput.focus();
            cx.notify();
          })
          .child(c.label);
      }));
  }

  // The home view isn't an overlay: there is nothing to close.
  close() {
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
  }

  enter(space, terminal) {
    this.close();
    run("space.select", { id: space.id });
    if (terminal) run("agent.focus", { terminal });
  }

  glyph(t, status, size = 12) {
    if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(size).flex_none().text_color(t.working).spin(900);
    return div().w(size).flex_none().text_size(size - 2).text_color(t[status] ?? t.dim).child(status === "idle" ? "○" : status ? "●" : "·");
  }

  agentRow(t, space, row) {
    const icon = row.program?.icon;
    return h_flex().id(`ov-agent-${row.address}`).h(26).px(8).gap(8).items_center().rounded(6)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.enter(space, row.address); })
      .child(this.glyph(t, row.status, 11))
      .when(Boolean(icon), (el) => el.child(row.program.tint ? svg(icon).size(13).flex_none().text_color(t.muted) : image(icon).size(13).flex_none()))
      .child(div().flex_1().min_w(0).truncate().text_size(12)
        .text_color(row.action ? t.foreground : t.muted)
        .child(row.action ?? row.program?.name ?? "agent"))
      .when(row.helpers > 0, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(`+${row.helpers}`)));
  }

  card(t, space, rows, key, selected, now, cfg) {
    const working = space.tabs.map((tab) => tab.working_since).filter((x) => x != null);
    const longest = space.status === "working" && working.length ? since(Math.min(...working), now) : null;
    const progress = cfg.progress ? shared("space-log.latest")?.[space.id] ?? null : null; // written by the space-log mod
    return v_flex().id(`ov-card-${space.id}`).w(CARD_W).flex_none().p(12).gap(8).rounded(10)
      .bg(t.raised).border(1).border_color(selected ? t.accent : t.border)
      .cursor_pointer().hover((s) => s.border_color(t.accent))
      .on_click(() => this.enter(space))
      .child(h_flex().gap(8).items_center()
        .child(div().w(18).h(18).flex_none().rounded(4).border(1).border_color(t.border)
          .flex().items_center().justify_center().text_size(10.5).text_color(t.dim).child(key ?? ""))
        .child(div().w(4).h(16).flex_none().rounded(2).bg(spaceColor(t, space)))
        .child(this.editing?.kind === "rename" && this.editing.id === space.id
          ? this.nameBox(t)
          : div().flex_1().min_w(0).truncate().text_size(13.5).font_semibold().text_color(t.foreground).child(space.name))
        .child(div().id(`ov-rename-${space.id}`).size(20).flex_none().flex().items_center().justify_center().rounded(5)
          .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Rename this space")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.startEditing({ kind: "rename", id: space.id }, space.name, cx); })
          .child(svg("mods/workspace-chrome/square-pen.svg").size(12)))
        .child(div().id(`ov-close-${space.id}`).size(20).flex_none().flex().items_center().justify_center().rounded(5)
          .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.blocked))
          .tooltip("Close this space")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.closing = space.id; cx.notify(); })
          .child(svg("mods/overview/trash.svg").size(12)))
        .when(space.active, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("here")))
        .when(Boolean(longest), (el) => el.child(div().flex_none().text_size(11).text_color(t.working).child(longest))))
      .when(Boolean(this.prs?.[space.id]), (el) => el.child(this.prLine(t, space, this.prs[space.id])))
      .when(Boolean(progress), (el) => el.child(h_flex().px(8).gap(6).items_start().text_size(11.5)
        .child(div().flex_none().text_color(t.dim).child("▸"))
        .child(div().flex_1().min_w(0).text_color(t.muted).child(progress.text))
        .child(div().flex_none().text_color(t.dim).child(progress.who ?? ""))))
      .when(this.closing === space.id, (el) => el.child(this.closeConfirm(t, space)))
      .child(rows.length
        ? v_flex().gap(1).children(rows.map((row) => this.agentRow(t, space, row)))
        : div().px(8).text_size(12).text_color(t.dim).child("no agents"));
  }

  // The card's PR line: what it waits on, else its last news. A click opens the PR.
  prLine(t, space, pr) {
    const text = pr.text ? `PR #${pr.status.number} · ${pr.text}` : pr.last ?? `PR #${pr.status.number}`;
    return h_flex().id(`ov-pr-${space.id}`).px(8).py(2).gap(6).items_start().rounded(5).text_size(11.5).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); if (pr.status.url) cx.open_url(pr.status.url); })
      .child(svg("mods/workspace-chrome/git-compare.svg").size(12).flex_none().text_color(pr.waiting ? t.accent : t.dim))
      .child(div().flex_1().min_w(0).text_color(pr.waiting ? t.foreground : t.muted).child(text));
  }

  // The card's "close it?" strip: Close ends the space's terminals, its agents included.
  closeConfirm(t, space) {
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, bg, color, act) => div().id(id).h(24).px(10).flex().items_center().rounded(6)
      .bg(bg).text_color(color).text_size(12).cursor_pointer().hover((s) => s.opacity(0.85))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); act(cx); })
      .child(label);
    return v_flex().id(`ov-confirm-${space.id}`).p(8).gap(8).rounded(8).bg(t.background).border(1).border_color(t.blocked)
      .on_mouse_down("left", stop).on_click(stop)
      .child(div().text_size(12).text_color(t.foreground).child("Close this space and end its terminals and agents?"))
      .child(h_flex().gap(8).justify_end()
        .child(button(`ov-cancel-${space.id}`, "Cancel", t.raised, t.foreground, (cx) => { this.closing = null; cx.notify(); }))
        .child(button(`ov-confirm-close-${space.id}`, "Close space", t.blocked, t.background, (cx) => {
          this.closing = null;
          run("space.close", { id: space.id, confirmed: true });
          cx.notify();
        })));
  }

  // One lane: its title and count, then its cards (a column of them, or a row that wraps), at
  // their full size: the lanes area scrolls, not each lane.
  lane(t, lane, lanesIndex, flat, keys, cfg, now) {
    const color = lane.id === "idle" ? t.dim : lane.id === "waiting" ? t.accent : t[lane.id];
    const header = h_flex().flex_none().gap(8).items_center().px(4)
      .child(div().w(8).h(8).rounded(4).bg(color))
      .child(div().text_size(12).font_semibold().text_color(lane.spaces.length ? t.foreground : t.dim).child(lane.title))
      .child(div().text_size(11.5).text_color(t.dim).child(String(lane.spaces.length)));
    const cards = lane.spaces.map((space, i) => this.card(t, space, agentRows(space.id, this.agentList, this.terminalList),
      keys[flat.indexOf(space)], this.at.lane === lanesIndex && this.at.index === i, now, cfg));
    const empty = div().px(4).py(6).text_size(12).text_color(t.dim).child("none");
    if (cfg.lanes === "rows") {
      return v_flex().id(`ov-lane-${lane.id}`).flex_none().gap(8)
        .child(header)
        .child(h_flex().id(`ov-lane-cards-${lane.id}`).flex_wrap().gap(GAP).items_start()
          .children(cards.length ? cards : [empty]));
    }
    return v_flex().id(`ov-lane-${lane.id}`).w(CARD_W).flex_none().gap(8)
      .child(header)
      .child(v_flex().id(`ov-lane-cards-${lane.id}`).gap(GAP)
        .children(cards.length ? cards : [empty]));
  }

  render(cx) {
    if (this.role === "agents") return renderAgentsPanel(this);
    if (this.role === "background") return div();
    const t = theme();
    const now = Date.now();
    const cfg = settingsOf();
    const prs = shared("space-repos.prs") ?? {}; // written by space-repos' background copy
    this.prs = prs;
    const lanes = lanesOf(spaces(), (id) => Boolean(prs[id]?.waiting));
    const flat = lanes.flatMap((l) => l.spaces);
    this.agentList = agents();
    this.terminalList = terminals();
    const keys = jumpKeys(flat.length);
    this.at = placeAt(lanes, this.at);
    const selected = lanes[this.at.lane]?.spaces[this.at.index] ?? null;
    const needs = lanes[0].spaces.length;
    const shown = lanes.map((l, i) => [l, i]).filter(([l]) => !(cfg.hideEmpty && !l.spaces.length));
    const picker = this.editing?.kind === "new" ? this.machinePicker(t) : null;

    return v_flex().id("overview").track_focus(this.handle).size_full().min_h(0).p(PAD).gap(16).bg(this.home ? t.background : t.popover).text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        const plain = !e.modifiers.control && !e.modifiers.platform && !e.modifiers.alt;
        // While the name box has the keys (and for the Enter that just closed it), letters are typing.
        if (this.editing) {
          if (k === "escape") { cx.stop_propagation(); this.cancelEditing(cx); }
          return;
        }
        if (Date.now() - this.doneAt < 150) return;
        if (this.closing) {
          if (k === "escape") { cx.stop_propagation(); this.closing = null; cx.notify(); }
          return;
        }
        if (k === "escape") return this.close();
        if (k === "enter" && selected) return this.enter(selected);
        if (["left", "right", "up", "down"].includes(k)) this.at = moveIn(lanes, this.at, k, cfg.lanes);
        else if (plain && /^[a-z]$/.test(k) && keys.includes(k)) return this.enter(flat[keys.indexOf(k)]);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().gap(12)
        .child(div().text_size(16).font_semibold().text_color(t.foreground).child("Overview"))
        .child(div().text_size(12).text_color(needs ? t.blocked : t.dim)
          .child(needs ? `${needs} need${needs > 1 ? "" : "s"} you` : `${flat.length} space${flat.length === 1 ? "" : "s"}`))
        .child(div().flex_1())
        .when(flat.length > 0, (el) => el.child(div().text_size(11).text_color(t.dim).child("a–z open · arrows move · Enter open")))
        .when(!this.home, (el) => el.child(div().id("ov-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc"))))
      .when(this.home && !flat.length, (el) => el.child(v_flex().flex_none().gap(4).px(4)
        .child(div().text_size(14).text_color(t.foreground).child("No spaces yet."))
        .child(div().text_size(12.5).text_color(t.muted)
          .child("A space is one story: its agents, terminals, and progress. Start one with New space, bottom right."))))
      .child((cfg.lanes === "rows"
        ? v_flex().id("ov-lanes").flex_1().min_h(0).min_w(0).gap(20).overflow_y_scroll()
        : h_flex().id("ov-lanes").flex_1().min_h(0).min_w(0).gap(20).items_start().flex_wrap().content_start().overflow_y_scroll())
        .children(shown.map(([lane, i]) => this.lane(t, lane, i, flat, keys, cfg, now))))
      .child(h_flex().flex_none().justify_end().items_center().gap(10)
        .when(Boolean(picker), (el) => el.child(picker))
        .child(this.editing?.kind === "new"
          ? h_flex().w(CARD_W).gap(8).items_center()
            .child(this.nameBox(t))
            .child(div().flex_none().text_size(11).text_color(t.dim).child("Enter create · Esc cancel"))
          : h_flex().id("ov-new-space").h(30).px(12).gap(6).items_center().rounded(7)
            .bg(t.raised).border(1).border_color(t.border).text_size(12.5).text_color(t.foreground)
            .cursor_pointer().hover((s) => s.border_color(t.accent))
            .on_click((_e, cx) => this.startEditing({ kind: "new" }, "", cx))
            .child(svg("mods/workspace-chrome/plus.svg").size(14))
            .child("New space")));
  }
}

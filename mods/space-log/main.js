// Progress: a free-form log per space. Agents add lines with the space-log command (bin/space-log),
// you add them in the panel. Roles:
// - props.role "background" (a zero-size block): files inbox lines under their space, every second,
//   and publishes each space's newest line in shared "space-log.latest" for the Overview.
//   It also answers Board requests (space-log board …) and keeps each lead agent's reminder.
// - props.role "sidebar": the same log as a sidebar section under the Board and Repos.
// - props.role "board": the shown space's Board as a sidebar section (board-panel.js).
// - otherwise: the panel, showing the shown space's log newest first, with a box to add a line.
// Files: data/space-log/inbox/<id>.json (one line each), data/space-log/spaces/<space id>.json.
// Board: board/requests/<id>.json (+ <id>.txt, a card's text), board/answers/<id>.txt then
// <id>.done, board/spaces/<space id>.json, board/remind/<terminal>.ctx (a ready JSON string).

import * as fs from "fs/promises";
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, terminals, panes, spaces, theme, props, appHome, readTextFile, writeTextFile, shared, setShared, settings } from "herdr";
import { spaceOf, merge, latestOf, whoOf, clock } from "./log.js";
import { leadSpace, emptyBoard, applyRequest, reminderOf } from "./board.js";
import { renderBoard } from "./board-panel.js";

const DATA = () => `${appHome()}/data/space-log`;
const INBOX = () => `${DATA()}/inbox`;
const STORE = (space) => `${DATA()}/spaces/${space}.json`;
const BOARD = () => `${DATA()}/board`;
const BOARD_STORE = (space) => `${BOARD()}/spaces/${space}.json`;
const NOT_LEAD = "refused: only a space's lead agent writes the Board, and this terminal is not one. "
  + "A helper reports to the agent that started it instead.";
const UNPLACED_MS = 60_000; // a line whose terminal no space knows is dropped after this
const NARROW_PX = 160; // the collapsed sidebar

async function readJson(path, fallback) {
  const text = await readTextFile(path);
  return { text, value: text ? JSON.parse(text) : fallback };
}

let seq = 0;
async function addItem(item) {
  await fs.mkdir(INBOX(), { recursive: true }).catch(() => {});
  const id = `${Date.now()}-you-${seq++}${Math.random().toString(36).slice(2, 6)}`;
  await writeTextFile(`${INBOX()}/${id}.json`, JSON.stringify({ id, at: Date.now(), ...item }), null);
}

export default class Progress extends View {
  init(_props, cx) {
    if (props()?.role === "background") {
      this.background = true;
      this.reminders = null; // terminal file name → content, as last written
      cx.timer.every(1000, (cx) => this.ingest(cx));
      cx.timer.every(1000, (cx) => this.boardTick(cx));
      return;
    }
    if (props()?.role === "board") {
      this.boardRole = true;
      this.narrow = false;
      this.board = null;
      cx.timer.every(1500, (cx) => this.loadBoard(cx));
      this.loadBoard(cx);
      return;
    }
    this.sidebar = props()?.role === "sidebar"; // under the Board and Repos, styled like them
    this.narrow = false;
    this.entries = [];
    this.input = InputState.new({ placeholder: this.sidebar ? "Add a line…" : "Add a line to this space's log…" });
    this.input.on("submit", (_e, cx) => {
      const text = this.input.value().trim(), space = this.space;
      if (!text || !space) return;
      this.input.set_value("");
      cx.spawn(async (cx) => { await addItem({ space, you: true, text }); cx.notify(); });
    });
    cx.timer.every(1500, (cx) => this.load(cx));
    this.load(cx);
  }

  async ingest(cx) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (!(await fs.exists(INBOX()))) return;
      const names = (await fs.readdir(INBOX())).filter((n) => n.endsWith(".json")).sort();
      if (!names.length) return;
      const ctx = { agents: agents(), terminals: terminals(), panes: panes(), spaces: spaces() };
      const bySpace = new Map(), filed = [];
      for (const name of names) {
        let item;
        try { item = JSON.parse(await readTextFile(`${INBOX()}/${name}`)); } catch { filed.push(name); continue; }
        const space = spaceOf(item, ctx);
        if (!space) { if (Date.now() - (item.at ?? 0) > UNPLACED_MS) filed.push(name); continue; }
        const entry = item.delete ? item : { id: item.id, at: item.at, text: item.text, who: whoOf(item, ctx), terminal: item.terminal ?? null };
        bySpace.set(space, [...(bySpace.get(space) ?? []), entry]);
        filed.push(name);
      }
      await fs.mkdir(`${DATA()}/spaces`, { recursive: true }).catch(() => {});
      const latest = { ...(shared("space-log.latest") ?? {}) };
      for (const [space, items] of bySpace) {
        const { text, value } = await readJson(STORE(space), []);
        const next = merge(value, items);
        await writeTextFile(STORE(space), JSON.stringify(next, null, 1) + "\n", text);
        const last = latestOf(next);
        latest[space] = last ? { text: last.text, who: last.who, at: last.at } : null;
      }
      for (const name of filed) await fs.unlink(`${INBOX()}/${name}`).catch(() => {});
      if (bySpace.size) setShared("space-log.latest", latest);
      cx.notify();
    } catch (e) {
      console.log(`space-log ingest: ${e.message ?? e}`);
    } finally {
      this.busy = false;
    }
  }

  // Board requests, oldest first: each is applied to its space's board and answered, then every
  // lead agent's reminder file is brought in line with its space's cards.
  async boardTick(cx) {
    if (this.boardBusy) return;
    this.boardBusy = true;
    try {
      const ctx = { agents: agents(), terminals: terminals(), panes: panes(), spaces: spaces() };
      const dir = `${BOARD()}/requests`;
      const names = (await fs.exists(dir)) ? (await fs.readdir(dir)).filter((n) => n.endsWith(".json")).sort() : [];
      for (const name of names) {
        const id = name.slice(0, -".json".length);
        let req = null;
        try { req = JSON.parse((await readTextFile(`${dir}/${name}`)) || "null"); } catch { req = null; }
        if (req?.op === "set") req.text = (await readTextFile(`${dir}/${id}.txt`)) ?? "";
        const answer = req ? await this.answerBoard(req, ctx) : { ok: false, text: "refused: the request could not be read." };
        await fs.unlink(`${dir}/${name}`).catch(() => {});
        await fs.unlink(`${dir}/${id}.txt`).catch(() => {});
        if (req?.you) continue; // from the sidebar's ×: nobody waits for an answer
        await fs.mkdir(`${BOARD()}/answers`, { recursive: true }).catch(() => {});
        await writeTextFile(`${BOARD()}/answers/${id}.txt`, `${answer.ok ? "ok" : "refused"}\n${answer.text}\n`, null);
        await writeTextFile(`${BOARD()}/answers/${id}.done`, "", null);
      }
      await this.writeReminders(ctx);
      if (names.length) cx.notify();
    } catch (e) {
      console.log(`space-log board: ${e.message ?? e}`);
      this.reminders = null; // a failed reminder write leaves the cache unsure: read the folder again
    } finally {
      this.boardBusy = false;
    }
  }

  async answerBoard(req, ctx) {
    const space = req.you ? req.space : req.op === "show" ? spaceOf(req, ctx) : leadSpace(req.terminal, ctx);
    if (!space) return { ok: false, text: req.op === "show" ? "refused: this terminal is in no space." : NOT_LEAD };
    await fs.mkdir(`${BOARD()}/spaces`, { recursive: true }).catch(() => {});
    const { text, value } = await readJson(BOARD_STORE(space), emptyBoard());
    const who = req.you ? "you" : whoOf(req, ctx);
    const spaceName = ctx.spaces.find((s) => s.id === space)?.name ?? space;
    const { board, answer } = applyRequest(value, req, { now: Date.now(), who, spaceName });
    if (board !== value) await writeTextFile(BOARD_STORE(space), JSON.stringify(board, null, 1) + "\n", text);
    return answer;
  }

  // One reminder file per lead agent whose space has cards; none for any other terminal.
  async writeReminders(ctx) {
    const dir = `${BOARD()}/remind`;
    await fs.mkdir(dir, { recursive: true }).catch(() => {});
    if (!this.reminders) {
      this.reminders = new Map();
      for (const name of (await fs.readdir(dir)).filter((n) => n.endsWith(".ctx"))) this.reminders.set(name, await readTextFile(`${dir}/${name}`));
    }
    const want = new Map(), now = Date.now();
    for (const space of ctx.spaces) {
      const leads = ctx.agents.filter((a) => a.space === space.id && leadSpace(a.address, ctx) === space.id);
      if (!leads.length) continue;
      const { value } = await readJson(BOARD_STORE(space.id), emptyBoard());
      const reminder = reminderOf(value, now);
      if (reminder) for (const a of leads) want.set(`${a.address}.ctx`, JSON.stringify(reminder));
    }
    for (const [name, content] of want) {
      if (this.reminders.get(name) === content) continue;
      await writeTextFile(`${dir}/${name}`, content, this.reminders.get(name) ?? null);
      this.reminders.set(name, content);
    }
    for (const name of [...this.reminders.keys()].filter((n) => !want.has(n))) {
      await fs.unlink(`${dir}/${name}`).catch(() => {});
      this.reminders.delete(name);
    }
  }

  async loadBoard(cx) {
    const space = spaces().find((s) => s.active)?.id ?? null;
    const text = space ? await readTextFile(BOARD_STORE(space)) : null;
    if (space === this.space && text === this.boardText) return;
    this.space = space; this.boardText = text; this.board = text ? JSON.parse(text) : null;
    cx.notify();
  }

  async clearCard(key) {
    const dir = `${BOARD()}/requests`;
    await fs.mkdir(dir, { recursive: true }).catch(() => {});
    const id = `${Date.now()}-you-${seq++}${Math.random().toString(36).slice(2, 6)}`;
    await writeTextFile(`${dir}/${id}.json`, JSON.stringify({ id, op: "clear", you: true, space: this.space, key }), null);
  }

  async load(cx) {
    const space = spaces().find((s) => s.active)?.id ?? null;
    const { text, value } = space ? await readJson(STORE(space), []) : { text: null, value: [] };
    if (space === this.space && text === this.text) return;
    this.space = space; this.text = text; this.entries = value;
    cx.notify();
  }

  // The sidebar's section: PROGRESS and a count, a small input, then the lines, newest first.
  // In the collapsed sidebar (under 160 px) it shows only the count.
  renderSidebar(t, now, rows) {
    const del = (e) => div().id(`slog-del-${e.id}`).flex_none().px(3).rounded(4).text_size(11).text_color(t.dim)
      .hover((s) => s.text_color(t.foreground).bg(t.raised))
      .on_click((_e, cx) => cx.spawn(async (cx) => { await addItem({ space: this.space, delete: e.id }); cx.notify(); }))
      .child("×");
    const root = v_flex().size_full().min_h(0).bg(t.chrome).text_size(12)
      .on_size_change((size, cx) => {
        const narrow = size.width / (settings().zoom ?? 1) < NARROW_PX;
        if (narrow !== this.narrow) { this.narrow = narrow; cx.notify(); }
      });
    if (this.narrow) {
      return root.items_center().pt(8).child(div().text_size(10.5).text_color(t.dim).child(`▸ ${this.entries.length}`));
    }
    return root
      .child(h_flex().flex_none().px(12).pt(10).pb(4).text_size(10.5).font_semibold().text_color(t.dim)
        .child(div().flex_1().child("PROGRESS"))
        .child(div().child(String(this.entries.length))))
      .child(div().flex_none().px(8).pb(6)
        .child(h_flex().h(26).px(8).items_center().rounded(6).border_1().border_color(t.border).bg(t.background)
          .child(Input.new(this.input).flex_1().h_full().text_size(12).text_color(t.foreground))))
      .child(rows.length
        ? v_flex().id("slog-list").flex_1().min_h(0).px(4).overflow_y_scroll().children(rows.map((e) => h_flex().id(`slog-${e.id}`)
          .px(8).py(4).gap(6).items_start().rounded(6).hover((s) => s.bg(t.hover))
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(div().text_size(12).text_color(t.foreground).child(e.text))
            .child(div().text_size(10.5).text_color(t.dim).child(`${clock(e.at, now)} · ${e.who ?? ""}`)))
          .child(del(e))))
        : div().px(12).text_size(11.5).text_color(t.dim).child("Nothing logged yet."));
  }

  render() {
    if (this.background) return div();
    if (this.boardRole) return renderBoard(this);
    const t = theme(), now = Date.now();
    const space = spaces().find((s) => s.id === this.space);
    const rows = [...this.entries].reverse();
    if (this.sidebar) return this.renderSidebar(t, now, rows);
    const row = (e) => h_flex().id(`log-${e.id}`).px(12).py(6).gap(10).items_start()
      .border_b(1).border_color(t.border).hover((s) => s.bg(t.hover))
      .child(div().w(46).flex_none().text_size(11).text_color(t.dim).child(clock(e.at, now)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(12.5).text_color(t.foreground).child(e.text))
        .child(div().text_size(11).text_color(t.muted).child(e.who ?? "")))
      .child(div().id(`log-del-${e.id}`).flex_none().px(4).rounded(4).text_size(12).text_color(t.dim)
        .hover((s) => s.text_color(t.foreground).bg(t.raised))
        .on_click((_e, cx) => cx.spawn(async (cx) => { await addItem({ space: this.space, delete: e.id }); cx.notify(); }))
        .child("×"));
    return v_flex().size_full().min_h(0).bg(t.background).text_size(13)
      .child(h_flex().h(40).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().text_color(t.foreground).child("Progress"))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(space?.name ?? ""))
        .child(div().text_size(11).text_color(t.dim).child(`${this.entries.length} line${this.entries.length === 1 ? "" : "s"}`)))
      .child(div().flex_none().p(10).border_b(1).border_color(t.border)
        .child(h_flex().h(32).px(10).items_center().rounded(7).border_1().border_color(t.border).bg(t.raised)
          .child(Input.new(this.input).flex_1().h_full().text_size(12.5).text_color(t.foreground))))
      .child(rows.length
        ? v_flex().id("log-list").flex_1().min_h(0).overflow_y_scroll().children(rows.map(row))
        : div().p(14).text_size(12).text_color(t.dim).child("Nothing logged yet. Agents add lines with space-log \"…\"; you can add one above."));
  }
}

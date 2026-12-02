// The Board's sidebar section (props.role "board"): the shown space's cards, oldest first, each
// with its key, who last wrote it and when, and a × that clears it. Card text is drawn in the
// terminal's font, one row per line, so the agents' columns and tree glyphs line up.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, settings } from "herdr";
import { liveCards } from "./board.js";
import { clock } from "./log.js";

const NARROW_PX = 160; // the collapsed sidebar: show the count only

/** `view` keeps the shown space's board (view.board), its width (view.narrow), and clears a card
 *  with view.clearCard(key). */
export function renderBoard(view) {
  const t = theme(), now = Date.now(), font = settings().font_family;
  const cards = view.board ? liveCards(view.board) : [];
  const root = v_flex().size_full().min_h(0).bg(t.chrome).text_size(12)
    .on_size_change((size, cx) => {
      const narrow = size.width / (settings().zoom ?? 1) < NARROW_PX;
      if (narrow !== view.narrow) { view.narrow = narrow; cx.notify(); }
    });
  if (view.narrow) {
    return root.items_center().pt(8).child(div().text_size(10.5).text_color(t.dim).child(`▦ ${cards.length}`));
  }
  const card = ([key, c]) => v_flex().id(`board-${key}`).mx(4).px(8).py(6).gap(4).rounded(6)
    .border_1().border_color(t.border).bg(t.background)
    .child(h_flex().gap(6).items_center()
      .child(div().flex_none().text_size(11.5).font_semibold().text_color(t.foreground).child(key))
      .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(`${clock(c.at, now)} · ${c.who ?? ""}`))
      .child(div().id(`board-del-${key}`).flex_none().px(3).rounded(4).text_size(11).text_color(t.dim)
        .hover((s) => s.text_color(t.foreground).bg(t.raised))
        .on_click((_e, cx) => cx.spawn(async (cx) => { await view.clearCard(key); cx.notify(); }))
        .child("×")))
    .child(v_flex().text_size(11).text_color(t.foreground).when(Boolean(font), (el) => el.font_family(font))
      .children(c.text.split("\n").map((line) => div().child(line || " "))));
  return root
    .child(h_flex().flex_none().px(12).pt(10).pb(6).text_size(10.5).font_semibold().text_color(t.dim)
      .child(div().flex_1().child("BOARD"))
      .child(div().child(String(cards.length))))
    .child(cards.length
      ? v_flex().id("board-list").flex_1().min_h(0).gap(6).pb(8).overflow_y_scroll().children(cards.map(card))
      : div().px(12).text_size(11.5).text_color(t.dim).child("No cards yet. Lead agents pin plans and open questions here."));
}

// A space's board: a few cards the space's lead agents keep current, each rewritten whole.
// The background role applies requests from the space-log command (space-log board …)
// and from the sidebar's × button. No Herdr imports, so node can test it.

export const CARD_LINES = 25;

/** The space a terminal leads: the space of the agent it runs, unless an agent of that same
 *  space started it (then it is a helper). null when it is not a lead. */
export function leadSpace(terminal, { agents, terminals }) {
  const agent = agents.find((a) => a.address === terminal);
  if (!agent) return null;
  const parent = terminals.find((t) => t.address === terminal)?.parent;
  const startedByPeer = agents.some((a) => a.address === parent && a.space === agent.space);
  return startedByPeer ? null : agent.space;
}

/** A board with no cards. `rev` counts changes; each card keeps the rev of its last change,
 *  and `seen` keeps, per terminal, the rev of each card as that terminal last read or wrote it. */
export function emptyBoard() {
  return { rev: 0, cards: {}, seen: {} };
}

/** The cards that show, oldest first. A cleared card stays as a marker with text null. */
export function liveCards(board) {
  return Object.entries(board.cards)
    .filter(([, card]) => card.text !== null)
    .sort(([, a], [, b]) => a.created - b.created);
}

/** "just now", "5 min ago", "2 h ago", "3 d ago". */
export function ago(at, now) {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return `${Math.floor(min / (24 * 60))} d ago`;
}

function tidy(text) {
  return text.replace(/\s+$/, "");
}

function seenBy(board, terminal, entries) {
  return { ...board.seen, [terminal]: { ...(board.seen[terminal] ?? {}), ...Object.fromEntries(entries) } };
}

/** A card changed since `terminal` last read or wrote it: a message, or null when it may write. */
function staleness(board, terminal, key, now) {
  const card = board.cards[key];
  if (!card || board.seen[terminal]?.[key] === card.rev) return null;
  const what = card.text === null ? "was cleared" : "changed";
  return `refused: card ${key} ${what} since you last read it (by ${card.who}, ${ago(card.at, now)}). `
    + "Run space-log board show, then write it again.";
}

function showText(board, now, spaceName) {
  const cards = liveCards(board);
  if (!cards.length) return `The board for space "${spaceName}" is empty.`;
  const head = `Board for space "${spaceName}": ${cards.length} card${cards.length === 1 ? "" : "s"}`;
  return [head, ...cards.map(([key, c]) => `\n[${key}] by ${c.who}, ${ago(c.at, now)}\n${c.text}`)].join("\n");
}

/** What a lead agent is reminded of on each prompt while its space has cards; null with none. */
export function reminderOf(board, now) {
  const cards = liveCards(board);
  if (!cards.length) return null;
  const list = cards.map(([key, c]) => `${key} (changed ${ago(c.at, now)} by ${c.who})`).join(", ");
  return `This space's Board, which the user reads in the sidebar, has: ${list}. `
    + "If a card no longer matches the work, rewrite it whole with space-log board set <key> (card text on stdin), "
    + "or remove it with space-log board clear <key>. space-log board show prints the cards.";
}

/** Applies one request to a board. Requests: { op: "show" | "set" | "clear", terminal, key, text },
 *  and { op: "clear", you: true, key } from the person, which no staleness stops.
 *  Returns the next board and the answer for the command: { ok, text }. */
export function applyRequest(board, req, { now, who, spaceName = "" }) {
  const refuse = (text) => ({ board, answer: { ok: false, text } });
  if (req.op === "show") {
    const entries = Object.entries(board.cards).map(([key, c]) => [key, c.rev]);
    return { board: { ...board, seen: seenBy(board, req.terminal, entries) }, answer: { ok: true, text: showText(board, now, spaceName) } };
  }
  const key = req.key;
  if (!req.you) {
    const stale = staleness(board, req.terminal, key, now);
    if (stale) return refuse(stale);
  }
  const rev = board.rev + 1;
  const old = board.cards[key];
  if (req.op === "clear") {
    if (!old || old.text === null) return { board, answer: { ok: true, text: `There is no card ${key}.` } };
    const cards = { ...board.cards, [key]: { ...old, text: null, rev, who, at: now } };
    const seen = req.you ? board.seen : seenBy(board, req.terminal, [[key, rev]]);
    return { board: { rev, cards, seen }, answer: { ok: true, text: `Cleared card ${key}.` } };
  }
  const text = tidy(req.text ?? "");
  if (!text) return refuse(`refused: the card is empty. To remove card ${key}, run space-log board clear ${key}.`);
  const lines = text.split("\n").length;
  if (lines > CARD_LINES) {
    return refuse(`refused: card ${key} has ${lines} lines; the limit is ${CARD_LINES}. `
      + "Collapse finished steps and drop what the user no longer needs.");
  }
  const created = old && old.text !== null ? old.created : rev;
  const cards = { ...board.cards, [key]: { text, rev, created, who, at: now } };
  return {
    board: { rev, cards, seen: seenBy(board, req.terminal, [[key, rev]]) },
    answer: { ok: true, text: `Saved card ${key} (${lines} line${lines === 1 ? "" : "s"}). The user sees it at the top of the sidebar.` },
  };
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { leadSpace, emptyBoard, applyRequest, liveCards, reminderOf, CARD_LINES } from "./board.js";

const agents = [{ address: "t1", space: "s1" }, { address: "t2", space: "s1" }, { address: "t1a", space: "s1" }];
const terminals = [{ address: "t1", parent: null }, { address: "t2", parent: null }, { address: "t1a", parent: "t1" }, { address: "t9", parent: null }];
const ctx = { agents, terminals };
const NOW = 1_700_000_000_000;

const set = (board, terminal, key, text, at = NOW) => applyRequest(board, { op: "set", terminal, key, text }, { now: at, who: terminal });
const show = (board, terminal) => applyRequest(board, { op: "show", terminal }, { now: NOW, who: terminal, spaceName: "story" });

test("a lead agent's space is its own space", () => {
  assert.equal(leadSpace("t1", ctx), "s1");
});

test("a helper started by a lead of the same space is not a lead", () => {
  assert.equal(leadSpace("t1a", ctx), null);
});

test("a terminal that runs no agent is not a lead", () => {
  assert.equal(leadSpace("t9", ctx), null);
});

test("a lead writes a new card, and its text is kept line for line", () => {
  const text = "prism-release 0.5.0 → prd\n  ✅ 1-3  inputs\n  ⬜ 8-9  check release";
  const { board, answer } = set(emptyBoard(), "t1", "release", text);
  assert.equal(answer.ok, true);
  assert.equal(board.cards.release.text, text);
  assert.equal(board.cards.release.who, "t1");
});

test("a lead rewrites its own card without reading the board first", () => {
  const first = set(emptyBoard(), "t1", "release", "one").board;
  const { board, answer } = set(first, "t1", "release", "two");
  assert.equal(answer.ok, true);
  assert.equal(board.cards.release.text, "two");
});

test("a write to a card another lead changed since this lead read it is refused", () => {
  const read = show(set(emptyBoard(), "t1", "release", "one").board, "t2").board;
  const changed = set(read, "t1", "release", "two").board;
  const { board, answer } = set(changed, "t2", "release", "three");
  assert.equal(answer.ok, false);
  assert.match(answer.text, /changed since you last read it/);
  assert.equal(board.cards.release.text, "two");
});

test("a write to a card this lead has never read is refused", () => {
  const theirs = set(emptyBoard(), "t1", "release", "one").board;
  const { answer } = set(theirs, "t2", "release", "mine");
  assert.equal(answer.ok, false);
});

test("after reading the board, a lead may rewrite another lead's card", () => {
  const read = show(set(emptyBoard(), "t1", "release", "one").board, "t2").board;
  const { board, answer } = set(read, "t2", "release", "two");
  assert.equal(answer.ok, true);
  assert.equal(board.cards.release.who, "t2");
});

test("a card longer than the line cap is refused with its count and the cap", () => {
  const text = Array.from({ length: CARD_LINES + 1 }, (_, i) => `line ${i}`).join("\n");
  const { board, answer } = set(emptyBoard(), "t1", "release", text);
  assert.equal(answer.ok, false);
  assert.match(answer.text, new RegExp(`${CARD_LINES + 1} lines; the limit is ${CARD_LINES}`));
  assert.equal(board.cards.release, undefined);
});

test("trailing blank lines do not count toward the cap and are not kept", () => {
  const text = Array.from({ length: CARD_LINES }, (_, i) => `line ${i}`).join("\n") + "\n\n\n";
  const { board, answer } = set(emptyBoard(), "t1", "release", text);
  assert.equal(answer.ok, true);
  assert.equal(board.cards.release.text.split("\n").length, CARD_LINES);
});

test("an empty card is refused", () => {
  const { answer } = set(emptyBoard(), "t1", "release", " \n\n");
  assert.equal(answer.ok, false);
  assert.match(answer.text, /space-log board clear release/);
});

test("show lists each card with its key, writer, and age, oldest card first", () => {
  const a = set(emptyBoard(), "t1", "release", "steps", NOW - 12 * 60_000).board;
  const b = set(a, "t2", "questions", "1. which branch?").board;
  const { answer } = show(b, "t1");
  assert.equal(answer.text, 'Board for space "story": 2 cards\n\n[release] by t1, 12 min ago\nsteps\n\n[questions] by t2, just now\n1. which branch?');
});

test("show on an empty board says so", () => {
  assert.equal(show(emptyBoard(), "t1").answer.text, 'The board for space "story" is empty.');
});

test("a cleared card no longer shows", () => {
  const a = set(emptyBoard(), "t1", "release", "steps").board;
  const { board, answer } = applyRequest(a, { op: "clear", terminal: "t1", key: "release" }, { now: NOW, who: "t1" });
  assert.equal(answer.ok, true);
  assert.deepEqual(liveCards(board), []);
});

test("a card you clear cannot be written back by a lead that read it before", () => {
  const read = show(set(emptyBoard(), "t1", "release", "steps").board, "t1").board;
  const cleared = applyRequest(read, { op: "clear", you: true, key: "release" }, { now: NOW, who: "you" }).board;
  const { answer } = set(cleared, "t1", "release", "steps again");
  assert.equal(answer.ok, false);
  assert.match(answer.text, /was cleared since you last read it \(by you/);
});

test("after reading the board again, a lead may write a card you cleared", () => {
  const cleared = applyRequest(set(emptyBoard(), "t1", "release", "steps").board, { op: "clear", you: true, key: "release" }, { now: NOW, who: "you" }).board;
  const { answer } = set(show(cleared, "t1").board, "t1", "release", "new steps");
  assert.equal(answer.ok, true);
});

test("the reminder names each card with its age and writer, and tells how to rewrite one", () => {
  const a = set(emptyBoard(), "t1", "release", "steps", NOW - 2 * 3_600_000).board;
  const text = reminderOf(a, NOW);
  assert.match(text, /release \(changed 2 h ago by t1\)/);
  assert.match(text, /space-log board set <key>/);
});

test("a board with no cards needs no reminder", () => {
  assert.equal(reminderOf(emptyBoard(), NOW), null);
});

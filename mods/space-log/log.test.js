import { test } from "node:test";
import assert from "node:assert/strict";
import { spaceOf, merge, latestOf, whoOf, clock } from "./log.js";

const spaces = [
  { id: "s1", tabs: [{ id: "tb1" }] },
  { id: "s2", tabs: [{ id: "tb2" }] },
];

test("a line from an agent belongs to that agent's space", () => {
  const agents = [{ address: "t1", space: "s1" }];
  assert.equal(spaceOf({ terminal: "t1" }, { agents, terminals: [], panes: [], spaces }), "s1");
});

test("a line from a helper the agent started belongs to the agent's space", () => {
  const agents = [{ address: "t1", space: "s2" }];
  const terminals = [{ address: "t1", parent: null }, { address: "t1a", parent: "t1" }, { address: "t1b", parent: "t1a" }];
  assert.equal(spaceOf({ terminal: "t1b" }, { agents, terminals, panes: [], spaces }), "s2");
});

test("a line from a plain terminal belongs to the space of the tab its pane is in", () => {
  const panes = [{ terminal: "t5", tab: "tb2" }];
  assert.equal(spaceOf({ terminal: "t5" }, { agents: [], terminals: [{ address: "t5" }], panes, spaces }), "s2");
});

test("a line you add names its space, and a terminal nobody knows has none", () => {
  assert.equal(spaceOf({ space: "s1" }, { agents: [], terminals: [], panes: [], spaces }), "s1");
  assert.equal(spaceOf({ terminal: "t404" }, { agents: [], terminals: [], panes: [], spaces }), null);
});

test("merge adds new lines in time order and ignores a line it already has", () => {
  const a = { id: "1", at: 100, text: "planned" };
  const b = { id: "2", at: 300, text: "implemented" };
  const c = { id: "3", at: 200, text: "reviewed" };
  assert.deepEqual(merge([a, b], [c, a]).map((e) => e.id), ["1", "3", "2"]);
});

test("merge removes a line a delete names", () => {
  const a = { id: "1", at: 100, text: "planned" };
  const b = { id: "2", at: 200, text: "oops" };
  assert.deepEqual(merge([a, b], [{ id: "9", at: 300, delete: "2" }]).map((e) => e.id), ["1"]);
});

test("the latest line is the newest one, or null for an empty log", () => {
  assert.equal(latestOf([{ id: "1", at: 100, text: "a" }, { id: "2", at: 200, text: "b" }]).text, "b");
  assert.equal(latestOf([]), null);
});

test("who wrote a line: you, the helper's name, or the agent's program", () => {
  assert.equal(whoOf({ you: true }, { agents: [], terminals: [] }), "you");
  assert.equal(whoOf({ terminal: "t1a" }, { agents: [], terminals: [{ address: "t1a", name: "implementer" }] }), "implementer");
  assert.equal(whoOf({ terminal: "t1" }, { agents: [{ address: "t1", program: { name: "Devin" } }], terminals: [{ address: "t1" }] }), "Devin");
  assert.equal(whoOf({ terminal: "t9" }, { agents: [], terminals: [] }), "t9");
});

test("a line a mod writes for an outside source names that source", () => {
  assert.equal(whoOf({ who: "GitHub", space: "s1" }, { agents: [], terminals: [] }), "GitHub");
});

test("clock shows the time for today's lines and the date for older ones", () => {
  const now = new Date(2026, 10, 17, 15, 0).getTime();
  assert.equal(clock(new Date(2026, 10, 17, 9, 5).getTime(), now), "09:05");
  assert.equal(clock(new Date(2026, 10, 15, 9, 5).getTime(), now), "Nov 15");
});

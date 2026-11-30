import { test } from "node:test";
import assert from "node:assert/strict";
import { orderSpaces, actionOf, agentRows, jumpKeys, since, helperTree, shortPath, lanesOf, moveIn, placeAt, machineChoices, pickMachine } from "./cards.js";

const space = (id, index, status) => ({ id, index, name: id, status, tabs: [] });

test("spaces that need you come first, then finished, working, idle, and quiet ones", () => {
  const ordered = orderSpaces([
    space("quiet", 1, null),
    space("idle", 2, "idle"),
    space("working", 3, "working"),
    space("done", 4, "done"),
    space("blocked", 5, "blocked"),
  ]);
  assert.deepEqual(ordered.map((s) => s.id), ["blocked", "done", "working", "idle", "quiet"]);
});

test("spaces with the same status keep their sidebar order", () => {
  const ordered = orderSpaces([space("b", 2, "working"), space("a", 1, "working"), space("c", 3, "working")]);
  assert.deepEqual(ordered.map((s) => s.id), ["a", "b", "c"]);
});

const claude = { key: "claude", name: "Claude Code", agent: true };

test("an agent's action is its title without the status glyph", () => {
  assert.equal(actionOf({ title: "✳ Wiring the form", program: claude, address: "t1" }), "Wiring the form");
});

test("a title that only names the program, the terminal, or a folder is no action", () => {
  assert.equal(actionOf({ title: "✳ Claude Code", program: claude, address: "t1" }), null);
  assert.equal(actionOf({ title: "claude", program: claude, address: "t1" }), null);
  assert.equal(actionOf({ title: "t1", program: claude, address: "t1" }), null);
  assert.equal(actionOf({ title: "~/code/shop-api", program: claude, address: "t1" }), null);
  assert.equal(actionOf({ title: "", program: claude, address: "t1" }), null);
});

test("agent rows list a space's lead agents with their live helpers counted under them", () => {
  const agents = [
    { address: "t1", space: "s1", tab: "tb1", status: "working", title: "✳ Lead work", program: claude },
    { address: "t2", space: "s1", tab: "tb1", status: "working", title: "✳ Reviewing", program: claude },
    { address: "t9", space: "s2", tab: "tb9", status: "idle", title: "other", program: claude },
  ];
  const terminals = [
    { address: "t1", state: "live", parent: null },
    { address: "t2", state: "live", parent: "t1" },
    { address: "t3", state: "live", parent: "t2" },
    { address: "t4", state: "exited", parent: "t1" },
  ];
  const rows = agentRows("s1", agents, terminals);
  assert.deepEqual(rows.map((r) => [r.address, r.helpers, r.action]), [["t1", 2, "Lead work"]]);
});

test("an agent whose parent is not one of the space's agents is a lead", () => {
  const agents = [{ address: "t5", space: "s1", tab: "tb1", status: "idle", title: "", program: claude }];
  const terminals = [{ address: "t5", state: "live", parent: "t99" }];
  assert.deepEqual(agentRows("s1", agents, terminals).map((r) => r.address), ["t5"]);
});

test("jump keys are a to z in card order, then none", () => {
  const keys = jumpKeys(28);
  assert.equal(keys[0], "a");
  assert.equal(keys[25], "z");
  assert.equal(keys[26], null);
  assert.equal(keys.length, 28);
});

test("since reads a start time as minutes, hours, or days ago", () => {
  const now = 10 * 24 * 3600e3;
  assert.equal(since(null, now), null);
  assert.equal(since(now - 30e3, now), "<1m");
  assert.equal(since(now - 12 * 60e3, now), "12m");
  assert.equal(since(now - 3 * 3600e3, now), "3h");
  assert.equal(since(now - 2 * 24 * 3600e3, now), "2d");
});

test("the helper tree lists live helpers depth first, each under the one that started it", () => {
  const terminals = [
    { address: "t1", state: "live", parent: null },
    { address: "t1b", state: "live", parent: "t1", name: "reviewer", status: "idle" },
    { address: "t1a", state: "live", parent: "t1", name: "implementer", status: "working" },
    { address: "t1c", state: "live", parent: "t1a", name: "tests", status: "blocked" },
    { address: "t1d", state: "exited", parent: "t1", name: "old" },
  ];
  assert.deepEqual(helperTree("t1", terminals).map((h) => [h.address, h.depth, h.name, h.status]), [
    ["t1a", 1, "implementer", "working"],
    ["t1c", 2, "tests", "blocked"],
    ["t1b", 1, "reviewer", "idle"],
  ]);
});

test("a helper with no name or status shows its address and reads as idle", () => {
  const terminals = [{ address: "t2a", state: "live", parent: "t2" }];
  assert.deepEqual(helperTree("t2", terminals)[0], { address: "t2a", depth: 1, name: "t2a", status: "idle" });
});

test("short paths start at ~ inside home", () => {
  assert.equal(shortPath("/home/zz/code/api", "/home/zz"), "~/code/api");
  assert.equal(shortPath("/home/zz", "/home/zz"), "~");
  assert.equal(shortPath("/srv/x", "/home/zz"), "/srv/x");
  assert.equal(shortPath(null, "/home/zz"), "");
});

test("lanes group spaces by status: needs you, working, waiting on others, done, then idle, each in sidebar order", () => {
  const lanes = lanesOf([space("d", 3, "done"), space("w", 1, "working"), space("b", 2, "blocked"), space("q", 4, null), space("w0", 0, "working"), space("i", 5, "idle")]);
  assert.deepEqual(lanes.map((l) => [l.id, l.title, l.spaces.map((s) => s.id)]), [
    ["blocked", "Needs you", ["b"]],
    ["working", "Working", ["w0", "w"]],
    ["waiting", "Waiting on others", []],
    ["done", "Done", ["d"]],
    ["idle", "Idle", ["q", "i"]],
  ]);
});

test("a done or idle space whose PR waits on someone is waiting on others", () => {
  const waiting = new Set(["d", "i"]);
  const lanes = lanesOf([space("d", 0, "done"), space("i", 1, "idle"), space("q", 2, null)], (id) => waiting.has(id));
  assert.deepEqual(lanes.find((l) => l.id === "waiting").spaces.map((s) => s.id), ["d", "i"]);
  assert.deepEqual(lanes.find((l) => l.id === "idle").spaces.map((s) => s.id), ["q"]);
});

test("a space that needs you or is working stays in that lane while its PR waits", () => {
  const lanes = lanesOf([space("b", 0, "blocked"), space("w", 1, "working")], () => true);
  assert.deepEqual(lanes.find((l) => l.id === "waiting").spaces, []);
  assert.deepEqual(lanes.find((l) => l.id === "blocked").spaces.map((s) => s.id), ["b"]);
});

test("with no spaces every lane is still there, empty", () => {
  assert.deepEqual(lanesOf([]).map((l) => l.spaces.length), [0, 0, 0, 0, 0]);
});

const lanes3 = [{ spaces: ["a", "b", "c"] }, { spaces: [] }, { spaces: ["d"] }, { spaces: ["e", "f"] }];

test("in column lanes, up and down move within a lane and stop at its ends", () => {
  assert.deepEqual(moveIn(lanes3, { lane: 0, index: 0 }, "down", "columns"), { lane: 0, index: 1 });
  assert.deepEqual(moveIn(lanes3, { lane: 0, index: 2 }, "down", "columns"), { lane: 0, index: 2 });
  assert.deepEqual(moveIn(lanes3, { lane: 0, index: 0 }, "up", "columns"), { lane: 0, index: 0 });
});

test("in column lanes, left and right go to the next lane with cards, keeping the row where it can", () => {
  assert.deepEqual(moveIn(lanes3, { lane: 0, index: 2 }, "right", "columns"), { lane: 2, index: 0 });
  assert.deepEqual(moveIn(lanes3, { lane: 2, index: 0 }, "right", "columns"), { lane: 3, index: 0 });
  assert.deepEqual(moveIn(lanes3, { lane: 3, index: 1 }, "left", "columns"), { lane: 2, index: 0 });
  assert.deepEqual(moveIn(lanes3, { lane: 3, index: 1 }, "right", "columns"), { lane: 3, index: 1 });
});

test("in row lanes the arrows swap: left and right move within a lane, up and down across", () => {
  assert.deepEqual(moveIn(lanes3, { lane: 0, index: 0 }, "right", "rows"), { lane: 0, index: 1 });
  assert.deepEqual(moveIn(lanes3, { lane: 0, index: 1 }, "down", "rows"), { lane: 2, index: 0 });
  assert.deepEqual(moveIn(lanes3, { lane: 3, index: 0 }, "up", "rows"), { lane: 2, index: 0 });
});

const placed = [{ spaces: [] }, { spaces: [{ id: "w" }, { id: "here", active: true }] }, { spaces: [] }, { spaces: [{ id: "i" }] }];

test("the Overview opens on the shown space's card", () => {
  assert.deepEqual(placeAt(placed, null), { lane: 1, index: 1 });
});

test("a selection past the end of its lane moves to that lane's last card", () => {
  assert.deepEqual(placeAt(placed, { lane: 1, index: 5 }), { lane: 1, index: 1 });
});

test("a selection in a lane that emptied moves to the first card of the first lane with cards", () => {
  assert.deepEqual(placeAt(placed, { lane: 2, index: 0 }), { lane: 1, index: 0 });
});

test("with no spaces the selection rests at the first lane", () => {
  assert.deepEqual(placeAt([{ spaces: [] }, { spaces: [] }], null), { lane: 0, index: 0 });
});

test("with only this computer there is no machine to pick", () => {
  assert.deepEqual(machineChoices([{ name: null, layout: "ready" }]), []);
});

test("machine choices list this computer first, then the others by name, and mark the unreachable ones", () => {
  const choices = machineChoices([
    { name: "vps", layout: "unavailable" },
    { name: null, layout: "ready" },
    { name: "192.168.0.162", layout: "ready" },
  ]);
  assert.deepEqual(choices, [
    { machine: "", label: "This computer", available: true },
    { machine: "192.168.0.162", label: "192.168.0.162", available: true },
    { machine: "vps", label: "vps", available: false },
  ]);
});

const choices = [
  { machine: "", label: "This computer", available: true },
  { machine: "box", label: "box", available: true },
  { machine: "vps", label: "vps", available: false },
];

test("a new space starts on the machine of the shown space until another is picked", () => {
  assert.equal(pickMachine(choices, null, "box"), "box");
  assert.equal(pickMachine(choices, null, null), "");
  assert.equal(pickMachine(choices, "", "box"), "");
});

test("a picked or shown machine that can't take a space falls back to this computer", () => {
  assert.equal(pickMachine(choices, "vps", "box"), "");
  assert.equal(pickMachine(choices, null, "vps"), "");
  assert.equal(pickMachine(choices, "gone", null), "");
});

test("with no machine to pick a new space starts on this computer", () => {
  assert.equal(pickMachine([], null, null), "");
});

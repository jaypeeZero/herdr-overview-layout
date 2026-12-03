import { test } from "node:test";
import assert from "node:assert/strict";
import { follow, markdown } from "./panel-memory.js";

const fresh = { space: undefined, pending: null, saved: {} };
const left = { at: 0 };

test("the first space shown with nothing saved keeps the panel as it is and remembers it", () => {
  const r = follow(fresh, { ...left, space: "a", now: "files" });
  assert.equal(r.apply, undefined);
  assert.deepEqual(r.memo.saved, { a: "files" });
  assert.equal(r.changed, true);
});

test("the first space shown restores what it saved before", () => {
  const r = follow({ ...fresh, saved: { a: "agents" } }, { ...left, space: "a", now: null });
  assert.equal(r.apply, "agents");
});

test("switching to a space restores that space's panel", () => {
  const memo = { space: "a", pending: null, saved: { a: "files", b: "wingman" } };
  const r = follow(memo, { ...left, space: "b", now: "files" });
  assert.equal(r.apply, "wingman");
  assert.equal(r.memo.space, "b");
});

test("switching to a space that never chose closes the panel", () => {
  const memo = { space: "a", pending: null, saved: { a: "files" } };
  const r = follow(memo, { ...left, space: "b", now: "files" });
  assert.equal(r.apply, null);
});

test("a saved choice that is no longer offered closes the panel", () => {
  const memo = { space: "a", pending: null, saved: { a: null, b: "progress" } };
  const r = follow(memo, { ...left, space: "b", now: null, restore: (s) => (s === "files" ? s : null) });
  assert.equal(r.apply, undefined);
  assert.equal(r.memo.saved.b, null);
});

test("switching to a space whose panel already matches restores nothing", () => {
  const memo = { space: "a", pending: null, saved: { a: "files", b: "files" } };
  const r = follow(memo, { ...left, space: "b", now: "files" });
  assert.equal(r.apply, undefined);
  assert.equal(r.changed, false);
});

test("while a restore is on its way, the old panel is not saved as the new space's choice", () => {
  const memo = { space: "a", pending: null, saved: { a: "files", b: "wingman" } };
  const switched = follow(memo, { space: "b", now: "files", at: 0 }).memo;
  const r = follow(switched, { space: "b", now: "files", at: 500 });
  assert.equal(r.apply, undefined);
  assert.equal(r.memo.saved.b, "wingman");
});

test("once the restore lands, nothing more is saved", () => {
  const memo = { space: "a", pending: null, saved: { a: "files", b: "wingman" } };
  const switched = follow(memo, { space: "b", now: "files", at: 0 }).memo;
  const r = follow(switched, { space: "b", now: "wingman", at: 200 });
  assert.equal(r.memo.pending, null);
  assert.equal(r.changed, false);
});

test("a restore that never lands stops blocking after a second, and what is shown is saved", () => {
  const memo = { space: "a", pending: null, saved: { a: "files", b: "wingman" } };
  const switched = follow(memo, { space: "b", now: "files", at: 0 }).memo;
  const r = follow(switched, { space: "b", now: "files", at: 1001 });
  assert.equal(r.memo.saved.b, "files");
  assert.equal(r.changed, true);
});

test("opening or closing the panel in the same space is saved for that space only", () => {
  const memo = { space: "a", pending: null, saved: { a: "files", b: "wingman" } };
  const r = follow(memo, { ...left, space: "a", now: null });
  assert.deepEqual(r.memo.saved, { a: null, b: "wingman" });
});

const md = { at: 0, ...markdown };

test("Markdown: switching spaces restores that space's open state and width", () => {
  const memo = { space: "a", pending: null, saved: { a: { open: true, px: 560 }, b: { open: false, px: 800 } } };
  const r = follow(memo, { ...md, space: "b", now: { open: true, px: 560 } });
  assert.deepEqual(r.apply, { open: false, px: 800 });
});

test("Markdown: a space that never opened it shows it closed, at the width it has now", () => {
  const memo = { space: "a", pending: null, saved: { a: { open: true, px: 700 } } };
  const r = follow(memo, { ...md, space: "b", now: { open: true, px: 700 } });
  assert.deepEqual(r.apply, { open: false, px: 700 });
});

test("Markdown: dragging it wider is saved for the space shown", () => {
  const memo = { space: "a", pending: null, saved: { a: { open: true, px: 560 } } };
  const r = follow(memo, { ...md, space: "a", now: { open: true, px: 640 } });
  assert.deepEqual(r.memo.saved.a, { open: true, px: 640 });
});

test("Markdown: a saved width that is not a number keeps the width it has now", () => {
  const memo = { space: "a", pending: null, saved: { a: { open: false, px: 560 }, b: { open: true, px: "wide" } } };
  const r = follow(memo, { ...md, space: "b", now: { open: false, px: 560 } });
  assert.deepEqual(r.apply, { open: true, px: 560 });
});

test("Markdown: a saved state that is not one is ignored, and the panel shows closed", () => {
  const memo = { space: "a", pending: null, saved: { a: { open: true, px: 560 }, b: "open" } };
  const r = follow(memo, { ...md, space: "b", now: { open: true, px: 560 } });
  assert.deepEqual(r.apply, { open: false, px: 560 });
});

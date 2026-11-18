import { test } from "node:test";
import assert from "node:assert/strict";
import { placeNodes } from "./geometry.js";

const block = (id, size) => ({ id, type: "block", ...(size ? { size } : {}) });

test("a row gives fixed children their px and splits the rest by weight", () => {
  const tree = { id: "root", type: "row", children: [block("a", { px: 100 }), block("b", { weight: 3 }), block("c", { weight: 1 })] };
  const at = placeNodes(tree, { width: 500, height: 50 });
  assert.deepEqual(at.a, { x: 0, y: 0, width: 100, height: 50 });
  assert.deepEqual(at.b, { x: 100, y: 0, width: 300, height: 50 });
  assert.deepEqual(at.c, { x: 400, y: 0, width: 100, height: 50 });
});

test("a column stacks children top to bottom; a child with no size takes weight 1", () => {
  const tree = { id: "root", type: "column", children: [block("top", { px: 40 }), block("mid"), block("bottom", { px: 20 })] };
  const at = placeNodes(tree, { width: 300, height: 200 });
  assert.deepEqual(at.top, { x: 0, y: 0, width: 300, height: 40 });
  assert.deepEqual(at.mid, { x: 0, y: 40, width: 300, height: 140 });
  assert.deepEqual(at.bottom, { x: 0, y: 180, width: 300, height: 20 });
});

test("hidden children take no room and get no place", () => {
  const tree = { id: "root", type: "row", children: [{ ...block("side", { px: 200 }), hidden: true }, block("main")] };
  const at = placeNodes(tree, { width: 800, height: 100 });
  assert.equal(at.side, undefined);
  assert.deepEqual(at.main, { x: 0, y: 0, width: 800, height: 100 });
});

test("padding insets the children and gap spaces them", () => {
  const tree = { id: "root", type: "row", padding: 8, gap: 8, children: [block("a", { px: 100 }), block("b")] };
  const at = placeNodes(tree, { width: 400, height: 100 });
  assert.deepEqual(at.a, { x: 8, y: 8, width: 100, height: 84 });
  assert.deepEqual(at.b, { x: 116, y: 8, width: 276, height: 84 });
});

test("a stack places only its active child, in its whole area", () => {
  const tree = { id: "root", type: "stack", active: "two", children: [block("one"), block("two")] };
  const at = placeNodes(tree, { width: 300, height: 100 });
  assert.equal(at.one, undefined);
  assert.deepEqual(at.two, { x: 0, y: 0, width: 300, height: 100 });
});

test("nested nodes are placed inside their parent's area", () => {
  const tree = { id: "root", type: "row", children: [
    { id: "side", type: "column", size: { px: 100 }, children: [block("brand", { px: 30 }), block("list")] },
    block("main"),
  ] };
  const at = placeNodes(tree, { width: 600, height: 300 });
  assert.deepEqual(at.list, { x: 0, y: 30, width: 100, height: 270 });
  assert.deepEqual(at.main, { x: 100, y: 0, width: 500, height: 300 });
});
